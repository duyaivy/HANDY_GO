
import { keepPreviousData, useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HttpError } from "@/shared/api/http";
import reviewsApi from "../api/reviews.api";
import { getReviewError } from "../review-utils";
import type { ModerateReviewInput, ReviewDetail, ReviewQuery } from "../types";

const reviewKey = ["admin-reviews"] as const;
const detailKey = (id: string) => [...reviewKey, "detail", id] as const;
const moderationKey = [...reviewKey, "moderate"] as const;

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
  return useQuery({
    queryKey: detailKey(id),
    queryFn: ({ signal }) => reviewsApi.detail(id, signal),
    retry: false,
  });
}

export function useReviewAnalysis() {
  return useMutation({
    mutationFn: ({ rating, comment }: { rating: number; comment: string | null }) =>
      reviewsApi.analyze(rating, comment),
  });
}

export function useReviewModeration(id: string) {
  const client = useQueryClient();
  const pending = useIsMutating({ mutationKey: moderationKey }) > 0;
  const mutation = useMutation({
    mutationKey: moderationKey,
    // Fail an offline attempt instead of queuing a moderation action until reconnect.
    networkMode: "always",
    retry: false,
    mutationFn: (input: ModerateReviewInput) => reviewsApi.moderate(id, input),
    onSuccess: async (item) => {
      await client.cancelQueries({ queryKey: detailKey(id) });
      client.setQueryData<ReviewDetail>(detailKey(id), (previous) =>
        previous ? { ...previous, ...item } : undefined,
      );
      toast.success("Kiểm duyệt đánh giá thành công.");
      void client.invalidateQueries({ queryKey: reviewKey });
    },
    onError: async (error) => {
      toast.error(getReviewError(error, "Không thể kiểm duyệt đánh giá."));
      if (error instanceof HttpError && [404, 409, 412].includes(error.status)) {
        await client.invalidateQueries({ queryKey: reviewKey });
      }
    },
  });

  const isPending = () => client.isMutating({ mutationKey: moderationKey }) > 0;

  function submit(input: ModerateReviewInput) {
    if (isPending()) return;
    return mutation.mutateAsync(input);
  }

  return { pending, isPending, submit, error: mutation.error, resetError: mutation.reset };
}
