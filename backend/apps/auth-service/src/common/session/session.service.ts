import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import crypto from 'node:crypto';
import type { Prisma } from '@prisma/auth-client';
import { AuthPrismaService } from '@app/database';
import {
  REFRESH_TOKEN_EXPIRATION_DAYS,
  Role,
  SessionRevocationService,
  TokenSignerService,
  TokenVerifierService,
  type RevokedSessionsResult,
  type SessionStatusAuthorityResponse,
} from '@app/auth';
import { AppException, ERROR_CODES } from '@app/common';
import type { UserSummaryDto } from '../dto/auth-responses.dto.js';
import { UserTrustClient } from '../rpc/user-trust.client.js';

export type AccountWithRolesAndPermissions = Prisma.AccountGetPayload<{
  include: {
    roles: {
      include: {
        role: {
          include: {
            permissionRoles: {
              include: {
                permission: true;
              };
            };
          };
        };
      };
    };
  };
}>;

export interface PreparedSession {
  token: string;
  expiresIn: number;
  plainRefreshToken: string;
  refreshTokenHash: string;
  sessionId: string;
  sessionCreatedAt: Date;
  sessionExpiresAt: Date;
  roleNames: string[];
  permissions: string[];
  user: UserSummaryDto;
}

export interface SaveSessionParams {
  sessionId: string;
  accountId: string;
  refreshTokenHash: string;
  sessionCreatedAt: Date;
  sessionExpiresAt: Date;
  clientIp?: string;
  userAgent?: string;
}

@Injectable()
export class SessionService {
  constructor(
    private readonly db: AuthPrismaService,
    public readonly tokenSigner: TokenSignerService,
    private readonly userTrustClient: UserTrustClient,
    @Optional() private readonly tokenVerifier?: TokenVerifierService,
    @Optional() private readonly sessionRevocation?: SessionRevocationService,
  ) {}

  /**
   * Authoritative DB check for general access-token session revocation (HG-100).
   * Kept separate from `inspectChatSession` so `message-service` behavior remains untouched.
   */
  async inspectAccessSession(input: {
    accountId: string;
    userId: string;
    sid: string;
  }): Promise<SessionStatusAuthorityResponse> {
    const now = new Date();
    const absoluteCutoff = new Date(
      now.getTime() - REFRESH_TOKEN_EXPIRATION_DAYS * 86_400_000,
    );
    const session = await this.db.refreshSession.findFirst({
      where: {
        id: input.sid,
        accountId: input.accountId,
        revokedAt: null,
        expiresAt: { gt: now },
        createdAt: { gt: absoluteCutoff },
        account: { userId: input.userId, status: 'active' },
      },
      select: {
        id: true,
        createdAt: true,
        expiresAt: true,
        account: {
          select: {
            userId: true,
            status: true,
          },
        },
      },
    });

    if (
      !session ||
      session.account.userId !== input.userId ||
      session.account.status !== 'active'
    ) {
      return { active: false };
    }

    const absoluteExpiresAtMs =
      session.createdAt.getTime() + REFRESH_TOKEN_EXPIRATION_DAYS * 86_400_000;
    const effectiveExpiresAtMs = Math.min(
      session.expiresAt.getTime(),
      absoluteExpiresAtMs,
    );

    if (effectiveExpiresAtMs <= now.getTime()) {
      return { active: false };
    }

    return {
      active: true,
      createdAtMs: session.createdAt.getTime(),
      expiresAtMs: effectiveExpiresAtMs,
    };
  }

  async inspectChatSession(input: {
    accountId: string;
    userId: string;
    sid: string;
  }): Promise<{ active: boolean }> {
    const now = new Date();
    const session = await this.db.refreshSession.findFirst({
      where: {
        id: input.sid,
        accountId: input.accountId,
        revokedAt: null,
        expiresAt: { gt: now },
        createdAt: {
          gt: new Date(
            now.getTime() - REFRESH_TOKEN_EXPIRATION_DAYS * 86400000,
          ),
        },
        account: { userId: input.userId, status: 'active' },
      },
      include: { account: { include: { roles: { include: { role: true } } } } },
    });
    if (
      !session ||
      session.account.userId !== input.userId ||
      session.account.status !== 'active'
    )
      return { active: false };
    await this.userTrustClient.confirmUserStatus(
      input.userId,
      session.account.roles.map(({ role }) => role.name),
      1500,
      true,
    );
    return { active: true };
  }

  extractRolesAndPermissions(account: AccountWithRolesAndPermissions): {
    roleNames: string[];
    permissions: string[];
  } {
    const roleNames = [...new Set(account.roles.map(({ role }) =>
      Object.values(Role).find((name) => name.toUpperCase() === role.code.toUpperCase()) ?? role.code,
    ))];
    const permissions = Array.from(
      new Set(
        account.roles.flatMap((r) =>
          r.role.permissionRoles.map((rp) => rp.permission.code),
        ),
      ),
    );
    return { roleNames, permissions };
  }

  /**
   * Prepares and signs JWT access token FIRST before any database state is modified.
   */
  async prepareSession(
    account: AccountWithRolesAndPermissions,
    _clientIp?: string,
    _userAgent?: string,
  ): Promise<PreparedSession> {
    const sessionId = crypto.randomUUID();
    const sessionCreatedAt = new Date();
    const plainRefreshToken = await this.tokenSigner.signRefreshToken({
      accountId: account.id,
      userId: account.userId,
      sessionId,
    });
    const refreshTokenHash = this.tokenSigner.hashToken(plainRefreshToken);
    const sessionExpiresAt = new Date(
      sessionCreatedAt.getTime() +
        REFRESH_TOKEN_EXPIRATION_DAYS * 24 * 60 * 60 * 1000,
    );

    const { roleNames, permissions } = this.extractRolesAndPermissions(account);

    // Sign access token FIRST before writing to DB
    const { token, expiresIn } = await this.tokenSigner.signAccessToken({
      accountId: account.id,
      userId: account.userId,
      sessionId,
      roles: roleNames,
      permissions,
    });

    const user: UserSummaryDto = {
      id: account.userId,
      phone: account.phone,
      email: account.email,
      roles: roleNames,
      permissions,
    };

    return {
      token,
      expiresIn,
      plainRefreshToken,
      refreshTokenHash,
      sessionId,
      sessionCreatedAt,
      sessionExpiresAt,
      roleNames,
      permissions,
      user,
    };
  }

  /**
   * Persists a prepared session to the database. Supports passing a transaction client
   * so verifyOtp can commit session creation atomically with account activation.
   */
  async saveSession(
    client: Prisma.TransactionClient | AuthPrismaService,
    params: SaveSessionParams,
  ): Promise<void> {
    await client.refreshSession.create({
      data: {
        id: params.sessionId,
        accountId: params.accountId,
        refreshTokenHash: params.refreshTokenHash,
        expiresAt: params.sessionExpiresAt,
        createdAt: params.sessionCreatedAt,
        ipAddress: params.clientIp,
        userAgent: params.userAgent,
      },
    });
  }

  /**
   * Creates a session end-to-end: signs access token first, then writes session to database.
   */
  async createSession(
    account: AccountWithRolesAndPermissions,
    clientIp?: string,
    userAgent?: string,
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    user: UserSummaryDto;
  }> {
    const prep = await this.prepareSession(account, clientIp, userAgent);

    await this.saveSession(this.db, {
      sessionId: prep.sessionId,
      accountId: account.id,
      refreshTokenHash: prep.refreshTokenHash,
      sessionCreatedAt: prep.sessionCreatedAt,
      sessionExpiresAt: prep.sessionExpiresAt,
      clientIp,
      userAgent,
    });

    return {
      accessToken: prep.token,
      refreshToken: prep.plainRefreshToken,
      expiresIn: prep.expiresIn,
      user: prep.user,
    };
  }

  /**
   * Rotates an existing refresh token with 7-day absolute lifetime enforcement.
   */
  async rotateSession(
    refreshToken: string,
    clientIp?: string,
    userAgent?: string,
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    user: UserSummaryDto;
  }> {
    const hashed = this.tokenSigner.hashToken(refreshToken);
    const now = new Date();

    const session = await this.db.refreshSession.findFirst({
      where: {
        refreshTokenHash: hashed,
        revokedAt: null,
        expiresAt: { gt: now },
      },
    });

    if (!session) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ERROR_CODES.INVALID_REFRESH_TOKEN,
        'Refresh token không hợp lệ hoặc đã hết hạn',
      );
    }

    // Absolute 7-day session lifetime check
    const absoluteExpiresAt = new Date(
      session.createdAt.getTime() +
        REFRESH_TOKEN_EXPIRATION_DAYS * 24 * 60 * 60 * 1000,
    );
    if (absoluteExpiresAt <= now) {
      await this.db.refreshSession.update({
        where: { id: session.id },
        data: { revokedAt: now },
      });
      await this.sessionRevocation?.invalidateSession(
        session.id,
        now.getTime(),
      );
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ERROR_CODES.INVALID_REFRESH_TOKEN,
        'Phiên đăng nhập đã hết hạn 7 ngày. Vui lòng đăng nhập lại.',
      );
    }

    // Cryptographic verification: verify RS256 signature, issuer, audience, and claim tokenType = 'refresh'
    if (this.tokenVerifier && refreshToken.split('.').length === 3) {
      try {
        await this.tokenVerifier.verifyRefreshToken(refreshToken, {
          sid: session.id,
          sub: session.accountId,
        });
      } catch {
        throw new AppException(
          HttpStatus.UNAUTHORIZED,
          ERROR_CODES.INVALID_REFRESH_TOKEN,
          'Refresh token không hợp lệ hoặc đã hết hạn',
        );
      }
    }

    const account = await this.db.account.findUnique({
      where: { id: session.accountId },
      include: {
        roles: {
          include: {
            role: {
              include: {
                permissionRoles: {
                  include: {
                    permission: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!account || account.status !== 'active' || !account.emailVerifiedAt) {
      await this.sessionRevocation?.invalidateSession(
        session.id,
        now.getTime(),
      );
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ERROR_CODES.ACCOUNT_BLOCKED,
        'Tài khoản không hợp lệ hoặc đã bị khóa',
      );
    }

    // Verify user status in User & Trust
    await this.userTrustClient.confirmUserStatus(
      account.userId,
      this.extractRolesAndPermissions(account).roleNames,
    );

    // Rotate refresh token: prepare new credentials
    const newPlainRefreshToken = await this.tokenSigner.signRefreshToken({
      accountId: account.id,
      userId: account.userId,
      sessionId: session.id,
    });
    const newRefreshTokenHash =
      this.tokenSigner.hashToken(newPlainRefreshToken);
    const next7Days = new Date(
      now.getTime() + REFRESH_TOKEN_EXPIRATION_DAYS * 24 * 60 * 60 * 1000,
    );
    const newExpiresAt = new Date(
      Math.min(next7Days.getTime(), absoluteExpiresAt.getTime()),
    );

    const { roleNames, permissions } = this.extractRolesAndPermissions(account);

    // Sign new access token FIRST before modifying DB state
    const { token, expiresIn } = await this.tokenSigner.signAccessToken({
      accountId: account.id,
      userId: account.userId,
      sessionId: session.id,
      roles: roleNames,
      permissions,
    });

    // Rotate refresh token in DB only after successful signing
    const updateResult = await this.db.refreshSession.updateMany({
      where: {
        id: session.id,
        refreshTokenHash: hashed, // Must still match old hash to prevent race conditions
        revokedAt: null,
      },
      data: {
        refreshTokenHash: newRefreshTokenHash,
        expiresAt: newExpiresAt,
        ipAddress: clientIp,
        userAgent,
      },
    });

    if (updateResult.count === 0) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ERROR_CODES.INVALID_REFRESH_TOKEN,
        'Refresh token đã được sử dụng hoặc bị thu hồi',
      );
    }

    return {
      accessToken: token,
      refreshToken: newPlainRefreshToken,
      expiresIn,
      user: {
        id: account.userId,
        phone: account.phone,
        email: account.email,
        roles: roleNames,
        permissions,
      },
    };
  }

  /**
   * Revokes a session given a refresh token and immediately invalidates its cache entry.
   *
   * Consistency policy (HG-100):
   * - PostgreSQL `refreshSession` is the single source of truth for session state.
   * - A cryptographically verified refresh JWT (including one recently rotated due to
   *   concurrent refresh/logout) revokes its `(id: sid, accountId: sub)` session in PostgreSQL
   *   BEFORE any Redis revocation tombstone is written.
   * - Redis invalidation is ONLY performed when PostgreSQL confirms the session is revoked
   *   (either newly revoked by this call or already having `revokedAt !== null`), preventing
   *   split-brain states between Redis tombstones, DB refresh rotation, and `chat-session`.
   */
  async revokeSession(refreshToken?: string): Promise<void> {
    if (!refreshToken) {
      return;
    }
    const hashed = this.tokenSigner.hashToken(refreshToken);
    const now = new Date();
    const hasFindFirst = typeof this.db.refreshSession.findFirst === 'function';

    const existingByHash = hasFindFirst
      ? await this.db.refreshSession.findFirst({
          where: { refreshTokenHash: hashed },
          select: { id: true, accountId: true, revokedAt: true },
        })
      : null;

    const byHashResult = await this.db.refreshSession.updateMany({
      where: { refreshTokenHash: hashed, revokedAt: null },
      data: { revokedAt: now },
    });

    // 1. Fast path: matched by current refreshTokenHash
    if (existingByHash) {
      if (byHashResult.count > 0 || existingByHash.revokedAt != null) {
        await this.sessionRevocation?.invalidateSession(
          existingByHash.id,
          now.getTime(),
        );
        return;
      }

      // Concurrent rotation or revocation occurred between findFirst and updateMany.
      // Revoke the session by (id, accountId) in DB before touching Redis.
      const byIdResult = await this.db.refreshSession.updateMany({
        where: {
          id: existingByHash.id,
          accountId: existingByHash.accountId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      if (byIdResult.count > 0) {
        await this.sessionRevocation?.invalidateSession(
          existingByHash.id,
          now.getTime(),
        );
        return;
      }

      const alreadyRevoked = await this.db.refreshSession.findFirst({
        where: {
          id: existingByHash.id,
          accountId: existingByHash.accountId,
          revokedAt: { not: null },
        },
        select: { id: true },
      });
      if (alreadyRevoked) {
        await this.sessionRevocation?.invalidateSession(
          existingByHash.id,
          now.getTime(),
        );
      }
      return;
    }

    // 2. Hash matched and was revoked in DB, even though findFirst was not available/stubbed
    if (byHashResult.count > 0) {
      if (this.tokenVerifier && refreshToken.split('.').length === 3) {
        try {
          const verified =
            await this.tokenVerifier.verifyRefreshToken(refreshToken);
          await this.sessionRevocation?.invalidateSession(
            verified.sid,
            now.getTime(),
          );
        } catch {
          // Non-JWT legacy token already revoked in DB
        }
      }
      return;
    }

    // 3. Hash not found (e.g., refresh token was already rotated or concurrent refresh won).
    //    Verify refresh JWT cryptographically and revoke (id: sid, accountId: sub) in DB FIRST.
    if (!this.tokenVerifier || refreshToken.split('.').length !== 3) {
      return;
    }

    let verifiedSid: string;
    let verifiedAccountId: string;
    try {
      const verified =
        await this.tokenVerifier.verifyRefreshToken(refreshToken);
      verifiedSid = verified.sid;
      verifiedAccountId = verified.sub;
    } catch {
      // Keep logout idempotent when token is malformed, expired, or forged
      return;
    }

    const bySidResult = await this.db.refreshSession.updateMany({
      where: {
        id: verifiedSid,
        accountId: verifiedAccountId,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });

    if (bySidResult.count > 0) {
      await this.sessionRevocation?.invalidateSession(
        verifiedSid,
        now.getTime(),
      );
      return;
    }

    // 4. Idempotent logout: only invalidate Redis if DB confirms the session exists and is
    //    already revoked. Never write a Redis tombstone when DB has no revoked record.
    if (hasFindFirst) {
      const alreadyRevoked = await this.db.refreshSession.findFirst({
        where: {
          id: verifiedSid,
          accountId: verifiedAccountId,
          revokedAt: { not: null },
        },
        select: { id: true },
      });

      if (alreadyRevoked) {
        await this.sessionRevocation?.invalidateSession(
          verifiedSid,
          now.getTime(),
        );
      }
    }
  }

  /**
   * Revokes all active refresh sessions for an account.
   * When executed inside a Prisma transaction (`client !== this.db`), evicts active cache keys
   * safely and returns a handle so the caller writes revocation tombstones right after commit
   * via `finalizeAccountSessionsInvalidation`.
   */
  async revokeAllSessions(
    accountId: string,
    client: Prisma.TransactionClient | AuthPrismaService = this.db,
  ): Promise<RevokedSessionsResult> {
    const now = new Date();
    const activeSessions =
      typeof client.refreshSession.findMany === 'function'
        ? await client.refreshSession.findMany({
            where: { accountId, revokedAt: null },
            select: { id: true },
          })
        : [];
    const sessionIds = activeSessions.map((row) => row.id);

    await client.refreshSession.updateMany({
      where: { accountId, revokedAt: null },
      data: { revokedAt: now },
    });

    const isExternalTransaction = client !== this.db;
    if (isExternalTransaction) {
      await this.sessionRevocation?.clearActiveSessions(sessionIds);
      return {
        accountId,
        sessionIds,
        revokedAt: now,
        invalidated: false,
      };
    }

    await this.sessionRevocation?.invalidateAccountSessions(
      accountId,
      sessionIds,
      now.getTime(),
    );
    return {
      accountId,
      sessionIds,
      revokedAt: now,
      invalidated: true,
    };
  }

  /**
   * Completes post-commit Redis invalidation for sessions revoked inside a Prisma transaction.
   */
  async finalizeAccountSessionsInvalidation(
    result: RevokedSessionsResult,
  ): Promise<void> {
    if (result.invalidated) {
      return;
    }
    await this.sessionRevocation?.invalidateAccountSessions(
      result.accountId,
      result.sessionIds,
      result.revokedAt.getTime(),
    );
  }
}
