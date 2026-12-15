
import { useInfiniteQuery, keepPreviousData, queryOptions, useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuthUser } from "@/feature/auth/component/auth-session";
import { HttpError } from "@/shared/api/http";
import serviceApiRequest from "@/feature/services/api/service.api";
import reviewsApi from "../api/reviews.api";
import { expectedModerationNote, getReviewError, moderationFields, reviewRevision } from "../review-utils";
import type { ModerateReviewInput, ReviewModerationDraft, ReviewQuery } from "../types";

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

export function useReviewListQuery(query: ReviewQuery, enabled: boolean) {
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

type UnverifiedAttempt = {
  result: "waiting" | "unchanged" | "different" | "failed";
  input: ModerateReviewInput;
  draft: ReviewModerationDraft;
  baseline: ReturnType<typeof moderationFields>;
};

type Verification = UnverifiedAttempt | { result: "verified" } | null;

export function useReviewModeration(id: string) {
  const client = useQueryClient();
  const { id: adminId } = useAuthUser();
  const verificationQuery = queryOptions({
    queryKey: ["admin-review-moderation-verification", adminId, id],
    queryFn: (): Verification => null,
    enabled: false,
    gcTime: Infinity,
  });
  const verificationKey = verificationQuery.queryKey;
  const { data: verification } = useQuery(verificationQuery);
  const pending = useIsMutating({ mutationKey: moderationKey }) > 0;

  async function readLatest() {
    await client.cancelQueries({ queryKey: detailKey(id), exact: true });
    return client.fetchQuery({ ...detailOptions(id), networkMode: "always" });
  }

  const checkKey = [...verificationKey, "check"];
  const checking = useIsMutating({ mutationKey: checkKey, exact: true }) > 0;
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
      if (client.getQueryData(verificationKey) !== attempt) return;
      if (result === "verified") {
        client.setQueryData(verificationKey, (): Verification => ({ result }));
        toast.success("Trạng thái yêu cầu đã được ghi nhận.");
        void client.invalidateQueries({ queryKey: reviewKey });
      } else {
        client.setQueryData(verificationKey, (): Verification => ({ ...attempt, result }));
      }
    },
  });

  function verify() {
    const attempt = client.getQueryData(verificationKey);
    if (!attempt || attempt.result === "verified" || client.isMutating({ mutationKey: checkKey, exact: true })) return;
    check.mutate(attempt);
  }

  const mutation = useMutation({
    mutationKey: moderationKey,
    networkMode: "always",
    retry: false,
    mutationFn: async ({ input, draft, baseline }: {
      input: ModerateReviewInput;
      draft: ReviewModerationDraft;
      baseline: string;
    }) => {
      const latest = await readLatest();
      if (reviewRevision(latest) !== baseline) return "changed" as const;

      try {
        await reviewsApi.moderate(id, input);
        return "saved" as const;
      } catch (error) {
        if (error instanceof HttpError && error.status < 500 && ![408, 499].includes(error.status)) throw error;
        client.setQueryData(verificationKey, (): Verification => ({
          result: "waiting", input, draft, baseline: moderationFields(latest),
        }));
        return "unverified" as const;
      }
    },
    onSuccess: (result) => {
      if (result === "unverified") {
        verify();
        return;
      }
      if (result !== "saved") return;

      client.setQueryData(verificationKey, null);
      toast.success("Kiểm duyệt đánh giá thành công.");
      void client.invalidateQueries({ queryKey: reviewKey });
    },
    onError: (error) => {
      toast.error(getReviewError(error, "Không thể kiểm duyệt đánh giá."));
      if (error instanceof HttpError && [404, 409, 412].includes(error.status)) {
        void client.invalidateQueries({ queryKey: reviewKey });
      }
    },
  });

  const isPending = () => client.isMutating({ mutationKey: moderationKey }) > 0;

  function submit(input: ModerateReviewInput, draft: ReviewModerationDraft, baseline: string) {
    const attempt = client.getQueryData(verificationKey);
    if (isPending() || (attempt && attempt.result !== "verified")) return;
    return mutation.mutateAsync({ input, draft, baseline });
  }

  return { pending, isPending, submit, verification, verify, checking, error: mutation.error, resetError: mutation.reset };
}
