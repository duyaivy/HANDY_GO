
import { useEffect, useRef } from "react";
import { useInfiniteQuery, keepPreviousData, queryOptions, useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuthUser } from "@/feature/auth/component/auth-session";
import { normalizeFilterValues } from "@/shared/api/filter-values";
import { HttpError } from "@/shared/api/http";
import serviceApiRequest from "@/feature/services/api/service.api";
import reviewsApi from "../api/reviews.api";
import { expectedModerationNote, getReviewError, moderationFields, reviewRevision } from "../review-utils";
import type { ModerateReviewInput, ReviewFilters, ReviewModerationDraft, ReviewQuery } from "../types";

const reviewKey = ["admin-reviews"] as const;
const detailKey = (id: string) => [...reviewKey, "detail", id] as const;
const moderationKey = [...reviewKey, "moderate"] as const;

export function useReviewServices() {
  return useInfiniteQuery({
    queryKey: ["services", "review-options"],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const response = await serviceApiRequest.list({ page: String(pageParam), limit: "100" });
      return response.payload.data;
    },
    getNextPageParam: ({ meta }) => meta.page < meta.totalPages ? meta.page + 1 : undefined,
    staleTime: 60_000,
    retry: false,
  });
}

export function useReviewListQuery(
  filters: ReviewFilters & Pick<ReviewQuery, "page" | "limit" | "search" | "customerUserId" | "workerUserId">,
  enabled: boolean,
) {
  const query: ReviewQuery = {
    page: filters.page,
    limit: filters.limit,
    search: filters.search,
    customerUserId: filters.customerUserId,
    workerUserId: filters.workerUserId,
    isModerated: filters.isModerated,
    sortBy: filters.sortBy,
    status: normalizeFilterValues(filters.status),
    serviceId: filters.serviceSelectAll ? undefined : normalizeFilterValues(filters.serviceId),
    rating: filters.rating?.length ? [...new Set(filters.rating)] : undefined,
  };
  return useQuery({
    queryKey: [...reviewKey, "list", query],
    queryFn: ({ signal }) => reviewsApi.list(query, signal),
    placeholderData: keepPreviousData,
    retry: false,
    enabled,
  });
}

export function useReviewStatsQuery() {
  return useQuery({
    queryKey: [...reviewKey, "stats"],
    queryFn: ({ signal }) => reviewsApi.stats(signal),
    retry: false,
  });
}

export function useReviewDetailQuery(id: string) {
  return useQuery({ ...detailOptions(id), refetchOnMount: "always" });
}

function detailOptions(id: string) {
  return queryOptions({
    queryKey: detailKey(id),
    queryFn: ({ signal }) => reviewsApi.detail(id, signal),
    retry: false,
    staleTime: 0,
  });
}

export function useReviewAnalysis() {
  return useMutation({
    mutationFn: ({ rating, comment }: { rating: number; comment: string | null }) =>
      reviewsApi.analyze(rating, comment),
  });
}

export const MODERATION_IDEMPOTENCY_TTL_MS = 23 * 60 * 60 * 1000;

type UnverifiedAttempt = {
  result: "waiting" | "unchanged" | "different" | "failed" | "expired";
  idempotencyKey: string;
  startedAt: number;
  input: ModerateReviewInput;
  draft: ReviewModerationDraft;
  baseline: ReturnType<typeof moderationFields>;
};

export function isModerationAttemptExpired(
  attempt: Pick<UnverifiedAttempt, "startedAt">,
  now = Date.now(),
): boolean {
  return now - attempt.startedAt >= MODERATION_IDEMPOTENCY_TTL_MS;
}

type Verification = UnverifiedAttempt | { result: "verified" } | null;

type ModerationVariables =
  | {
      kind: "submit";
      input: ModerateReviewInput;
      draft: ReviewModerationDraft;
      baseline: string;
      idempotencyKey: string;
    }
  | {
      kind: "retry";
      attempt: UnverifiedAttempt;
    };

const VALID_ATTEMPT_RESULTS = new Set<UnverifiedAttempt["result"]>([
  "waiting",
  "unchanged",
  "different",
  "failed",
  "expired",
]);

function createModerationIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `rev-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function getPendingStorageKey(adminId: string | undefined, reviewId: string): string | null {
  if (!adminId?.trim() || !reviewId.trim()) return null;
  return `handygo:review-moderation-pending:${adminId}:${reviewId}`;
}

function readPendingAttempt(storageKey: string | null): UnverifiedAttempt | null {
  if (!storageKey || typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const candidate = parsed as Partial<UnverifiedAttempt>;
    if (
      !candidate.result ||
      !VALID_ATTEMPT_RESULTS.has(candidate.result) ||
      typeof candidate.idempotencyKey !== "string" ||
      candidate.idempotencyKey.trim().length === 0 ||
      candidate.idempotencyKey.length > 128 ||
      typeof candidate.startedAt !== "number" ||
      !Number.isFinite(candidate.startedAt) ||
      candidate.startedAt <= 0 ||
      !candidate.input ||
      typeof candidate.input.status !== "string" ||
      !candidate.draft ||
      typeof candidate.draft.status !== "string" ||
      !candidate.baseline ||
      typeof candidate.baseline.updatedAt !== "string"
    ) {
      return null;
    }
    const attempt = candidate as UnverifiedAttempt;
    return isModerationAttemptExpired(attempt)
      ? { ...attempt, result: "expired" }
      : attempt;
  } catch {
    return null;
  }
}

function writePendingAttempt(storageKey: string | null, attempt: UnverifiedAttempt | null) {
  if (!storageKey || typeof window === "undefined") return;
  try {
    if (attempt) {
      window.sessionStorage.setItem(storageKey, JSON.stringify(attempt));
    } else {
      window.sessionStorage.removeItem(storageKey);
    }
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function useReviewModeration(id: string) {
  const client = useQueryClient();
  const { id: adminId } = useAuthUser();
  const pendingStorageKey = getPendingStorageKey(adminId, id);
  const verificationQuery = queryOptions({
    queryKey: ["admin-review-moderation-verification", adminId, id],
    queryFn: (): Verification => readPendingAttempt(pendingStorageKey),
    initialData: () => readPendingAttempt(pendingStorageKey),
    enabled: false,
    gcTime: Infinity,
  });
  const verificationKey = verificationQuery.queryKey;
  const { data: verification } = useQuery(verificationQuery);
  const pending = useIsMutating({ mutationKey: moderationKey }) > 0;

  function setVerification(next: Verification) {
    client.setQueryData(verificationKey, (): Verification => next);
    writePendingAttempt(
      pendingStorageKey,
      next && next.result !== "verified" ? next : null,
    );
  }

  async function readLatest() {
    await client.cancelQueries({ queryKey: detailKey(id), exact: true });
    return client.fetchQuery({ ...detailOptions(id), networkMode: "always" });
  }

  const checkKey = [...verificationKey, "check"];
  const reloadKey = [...verificationKey, "reload"];
  const checking = useIsMutating({ mutationKey: checkKey, exact: true }) > 0;
  const reloading = useIsMutating({ mutationKey: reloadKey, exact: true }) > 0;
  const isChecking = () => client.isMutating({ mutationKey: checkKey, exact: true }) > 0;
  const isReloading = () => client.isMutating({ mutationKey: reloadKey, exact: true }) > 0;
  const isPending = () => client.isMutating({ mutationKey: moderationKey }) > 0;
  const autoVerifiedKeyRef = useRef<string | null>(null);

  const check = useMutation({
    mutationKey: checkKey,
    networkMode: "always",
    retry: false,
    mutationFn: async (attempt: UnverifiedAttempt) => {
      try {
        const latest = moderationFields(await readLatest());
        const { baseline } = attempt;
        // A matching state already present before PATCH cannot establish an outcome.
        const fieldsChanged = latest.status !== baseline.status ||
          latest.moderatorId !== baseline.moderatorId || latest.note !== baseline.note;
        const matches = fieldsChanged && Date.parse(latest.updatedAt) > Date.parse(baseline.updatedAt) &&
          latest.status === attempt.input.status && latest.moderatorId === adminId &&
          latest.note === expectedModerationNote(attempt.input);
        if (matches) return "verified" as const;
        return fieldsChanged || latest.updatedAt !== baseline.updatedAt ? "different" as const : "unchanged" as const;
      } catch {
        return "failed" as const;
      }
    },
    onSuccess: (result, attempt) => {
      const current = client.getQueryData(verificationKey);
      if (
        !current ||
        current.result === "verified" ||
        current.idempotencyKey !== attempt.idempotencyKey
      ) {
        return;
      }
      if (result === "verified") {
        setVerification({ result });
        toast.success("Trạng thái yêu cầu đã được ghi nhận.");
        void client.invalidateQueries({ queryKey: reviewKey });
      } else if (
        result !== "different" &&
        isModerationAttemptExpired(current)
      ) {
        setVerification({ ...current, result: "expired" });
      } else {
        setVerification({ ...attempt, result });
      }
    },
  });

  const reloadExpiredMutation = useMutation({
    mutationKey: reloadKey,
    networkMode: "always",
    retry: false,
    mutationFn: async () => readLatest(),
    onSuccess: () => {
      setVerification(null);
      mutation.reset();
      void client.invalidateQueries({ queryKey: reviewKey });
    },
    onError: (error) => {
      toast.error(getReviewError(error, "Không thể tải lại trạng thái mới nhất."));
    },
  });

  function runVerify(allowWhileSettling = false) {
    const attempt = client.getQueryData(verificationKey);
    if (
      !attempt ||
      attempt.result === "verified" ||
      isChecking() ||
      isReloading() ||
      (!allowWhileSettling && isPending())
    ) {
      return;
    }
    autoVerifiedKeyRef.current = attempt.idempotencyKey;
    check.mutate(attempt);
  }

  function verify() {
    runVerify(false);
  }

  useEffect(() => {
    if (!verification || verification.result === "verified") return;

    const remaining =
      verification.startedAt + MODERATION_IDEMPOTENCY_TTL_MS - Date.now();
    if (verification.result !== "expired") {
      const timer = window.setTimeout(() => {
        const current = client.getQueryData(verificationKey);
        if (
          !current ||
          current.result === "verified" ||
          current.idempotencyKey !== verification.idempotencyKey
        ) {
          return;
        }
        setVerification({ ...current, result: "expired" });
      }, Math.max(0, remaining));
      return () => window.clearTimeout(timer);
    }
  });

  useEffect(() => {
    if (
      !verification ||
      verification.result !== "waiting" ||
      pending ||
      checking ||
      reloading ||
      isModerationAttemptExpired(verification) ||
      autoVerifiedKeyRef.current === verification.idempotencyKey
    ) {
      return;
    }
    autoVerifiedKeyRef.current = verification.idempotencyKey;
    check.mutate(verification);
  });

  const mutation = useMutation({
    mutationKey: moderationKey,
    networkMode: "always",
    retry: false,
    mutationFn: async (variables: ModerationVariables) => {
      if (variables.kind === "retry") {
        const { attempt } = variables;
        try {
          await reviewsApi.moderate(id, attempt.input, attempt.idempotencyKey);
          setVerification(null);
          return "saved" as const;
        } catch (error) {
          if (error instanceof HttpError && error.status < 500 && ![408, 499].includes(error.status)) {
            throw error;
          }
          setVerification({
            ...attempt,
            result: isModerationAttemptExpired(attempt) ? "expired" : "waiting",
          });
          return "unverified" as const;
        }
      }

      const latest = await readLatest();
      if (reviewRevision(latest) !== variables.baseline) return "changed" as const;

      setVerification({
        result: "waiting",
        idempotencyKey: variables.idempotencyKey,
        startedAt: Date.now(),
        input: variables.input,
        draft: variables.draft,
        baseline: moderationFields(latest),
      });

      try {
        await reviewsApi.moderate(id, variables.input, variables.idempotencyKey);
        setVerification(null);
        return "saved" as const;
      } catch (error) {
        if (error instanceof HttpError && error.status < 500 && ![408, 499].includes(error.status)) {
          setVerification(null);
          throw error;
        }
        return "unverified" as const;
      }
    },
    onSuccess: (result) => {
      if (result === "unverified") {
        runVerify(true);
        return;
      }
      if (result !== "saved") return;

      setVerification(null);
      toast.success("Kiểm duyệt đánh giá thành công.");
      void client.invalidateQueries({ queryKey: reviewKey });
    },
    onError: (error, variables) => {
      toast.error(getReviewError(error, "Không thể kiểm duyệt đánh giá."));
      if (error instanceof HttpError && [404, 409, 412].includes(error.status)) {
        if (variables.kind === "retry") {
          setVerification(null);
        }
        void client.invalidateQueries({ queryKey: reviewKey });
      }
    },
  });

  function submit(input: ModerateReviewInput, draft: ReviewModerationDraft, baseline: string) {
    const attempt = client.getQueryData(verificationKey);
    if (isPending() || isChecking() || isReloading() || (attempt && attempt.result !== "verified")) return;
    return mutation.mutateAsync({
      kind: "submit",
      input,
      draft,
      baseline,
      idempotencyKey: createModerationIdempotencyKey(),
    });
  }

  function retry() {
    const attempt = client.getQueryData(verificationKey);
    if (
      !attempt ||
      attempt.result === "verified" ||
      attempt.result === "different" ||
      isPending() ||
      isChecking() ||
      isReloading()
    ) {
      return;
    }
    if (attempt.result === "expired" || isModerationAttemptExpired(attempt)) {
      if (attempt.result !== "expired") {
        setVerification({ ...attempt, result: "expired" });
      }
      return;
    }
    return mutation.mutateAsync({ kind: "retry", attempt });
  }

  function acknowledgeDifferent() {
    const attempt = client.getQueryData(verificationKey);
    if (!attempt || attempt.result !== "different" || isPending() || isChecking() || isReloading()) return;
    setVerification(null);
    mutation.reset();
  }

  function refreshExpired() {
    const attempt = client.getQueryData(verificationKey);
    if (
      !attempt ||
      attempt.result === "verified" ||
      (attempt.result !== "expired" && !isModerationAttemptExpired(attempt)) ||
      isPending() ||
      isChecking() ||
      isReloading()
    ) {
      return;
    }
    return reloadExpiredMutation.mutateAsync();
  }

  return {
    pending,
    isPending,
    submit,
    retry,
    acknowledgeDifferent,
    refreshExpired,
    reloading,
    verification,
    verify,
    checking,
    error: mutation.error,
    resetError: mutation.reset,
  };
}
