import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KycRepository } from './kyc.repository.js';

describe('KycRepository listKycCases', () => {
  let dbMock: any;
  let repo: KycRepository;

  beforeEach(() => {
    dbMock = {
      kycCase: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
    };
    repo = new KycRepository(dbMock);
  });

  it('omits status filter when status is undefined', async () => {
    await repo.listKycCases(undefined, 1, 20);
    expect(dbMock.kycCase.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {},
      }),
    );
  });

  it('applies scalar filter for single positional string status', async () => {
    await repo.listKycCases('reviewing', 1, 20);
    expect(dbMock.kycCase.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'reviewing' },
      }),
    );
  });

  it('applies Prisma { in } filter for positional string[] status without treating array as options object', async () => {
    await repo.listKycCases(['submitted', 'reviewing'], 2, 10);
    expect(dbMock.kycCase.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: { in: ['submitted', 'reviewing'] } },
        skip: 10,
        take: 10,
      }),
    );
  });

  it('supports comma-separated string and options object { status: string[] }', async () => {
    await repo.listKycCases('draft,approved', 1, 20);
    expect(dbMock.kycCase.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { status: { in: ['draft', 'approved'] } },
      }),
    );

    await repo.listKycCases({
      status: ['submitted', 'rejected'],
      page: 1,
      limit: 15,
      sortBy: 'oldest',
    });
    expect(dbMock.kycCase.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { status: { in: ['submitted', 'rejected'] } },
        take: 15,
        orderBy: { createdAt: 'asc' },
      }),
    );
  });
});
