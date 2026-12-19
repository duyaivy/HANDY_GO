import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ServiceReviewsSection } from "../components/ServiceReviewsSection";

const request = vi.fn<typeof fetch>();
const download = vi.fn();
const downloadBanner = "Tải ứng dụng HandyGo để xem chi tiết và đặt thợ";
const review = {
  id: "review", serviceId: "svc", serviceName: "Dọn nhà", rating: 5,
  worker: { id: "private-id", displayName: "N*** A***", isVerified: true, phone: "private-phone" },
  reviewer: { displayName: "Khách hàng ẩn danh" },
  attitudeRating: "good", qualityRating: "neutral", speedRating: null,
  comment: null, media: [], isEdited: false, editedAt: null, createdAt: "2026-12-18T08:30:00Z",
};
const stats = {
  averageRating: 4.5, ratingCount: 20, commentCount: 11, mediaCount: 0,
  ratingDistribution: { 1: 0, 2: 0, 3: 0, 4: 10, 5: 10 },
};
const result = {
  statusCode: 200, message: "OK", stats, data: [review],
  pagination: { page: 1, limit: 10, total: 20, totalPages: 2 },
};
function show() {
  const client = new QueryClient();
  const section = (id: string) => (
    <QueryClientProvider client={client}>
      <ServiceReviewsSection key={id} serviceId={id} onOpenDownload={download} />
    </QueryClientProvider>
  );
  const view = render(section("svc"));
  return () => view.rerender(section("other"));
}
beforeEach(() => {
  request.mockReset();
  download.mockClear();
  vi.stubGlobal("fetch", request);
  vi.stubEnv("NEXT_PUBLIC_API_ENDPOINT", "https://example.test/api/v1");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("uses one guest request and renders only public labels and supplied feedback", async () => {
  request.mockResolvedValueOnce(Response.json({ ...result, data: [review, {
    ...review, id: "second", worker: { ...review.worker, displayName: "T***", isVerified: false },
    comment: "Rất hài lòng", isEdited: true,
  }] }));
  show();
  expect(await screen.findByText("N*** A***")).toBeVisible();
  expect(screen.getByText("T***")).toBeVisible();
  expect(screen.getAllByText("18/12/2026")).toHaveLength(2);
  expect(screen.getByText("Rất hài lòng")).toBeVisible();
  expect(screen.getAllByText(/Đã chỉnh sửa/)).toHaveLength(1);
  expect(document.body.textContent).not.toMatch(/private-|Tốc độ|Hình ảnh/);
  expect(request).toHaveBeenCalledTimes(1);
  const [url, options] = request.mock.calls[0];
  expect(String(url)).toBe("https://example.test/api/v1/public/services/svc/reviews?limit=10&page=1&sortBy=newest");
  expect(new Headers(options?.headers).has("Authorization")).toBe(false);
  expect(screen.queryByText("Xem chi tiết trên ứng dụng")).not.toBeInTheDocument();
  expect(screen.getByText(downloadBanner)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Tải ứng dụng" }));
  expect(download).toHaveBeenCalledTimes(1);
});

it("combines filters, resets pages, hides old rows and resets on service change", async () => {
  request.mockImplementation(async () => Response.json(result));
  const navigate = show();
  await screen.findByText("N*** A***");
  fireEvent.click(screen.getByText("Sau"));
  await screen.findByText("N*** A***");
  expect(screen.getByRole("combobox")).toHaveFocus();
  expect(String(request.mock.calls[1][0])).toContain("page=2");
  fireEvent.click(screen.getByText("5 sao (10)"));
  expect(screen.queryByText("N*** A***")).toBeNull();
  await screen.findByText("N*** A***");
  fireEvent.click(screen.getByText("Có bình luận (11)"));
  await screen.findByText("N*** A***");
  request.mockResolvedValueOnce(Response.json({ ...result, data: [],
    pagination: { ...result.pagination, total: 0, totalPages: 0 } }));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "lowest_rating" } });
  await screen.findByText("Không có đánh giá phù hợp");
  expect(screen.getByText(downloadBanner)).toBeVisible();
  expect(String(request.mock.calls.at(-1)?.[0])).toContain("hasComment=true&limit=10&page=1&rating=5&sortBy=lowest_rating");
  expect(screen.getByText("5 sao (10)")).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByText("Sau")).toBeNull();
  fireEvent.click(screen.getByText("Đặt lại bộ lọc"));
  await screen.findByText("N*** A***");
  expect(String(request.mock.calls.at(-1)?.[0])).toContain("/svc/reviews?limit=10&page=1&sortBy=newest");
  fireEvent.click(screen.getByText("4 sao (10)"));
  await screen.findByText("N*** A***");
  navigate();
  expect(screen.queryByText("5 sao (10)")).toBeNull();
  await screen.findByText("N*** A***");
  expect(String(request.mock.calls.at(-1)?.[0])).toContain("/other/reviews?limit=10&page=1&sortBy=newest");
});

it("offers retry for a network failure and rejects incomplete summaries", async () => {
  request.mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(Response.json({ ...result, stats: {} }))
    .mockResolvedValueOnce(Response.json(result));
  show();
  fireEvent.click(await screen.findByText("Thử lại"));
  fireEvent.click(await screen.findByText("Thử lại"));
  await screen.findByText("N*** A***");
  expect(request).toHaveBeenCalledTimes(3);
});

it("recovers when the last page disappears", async () => {
  request.mockResolvedValueOnce(Response.json(result))
    .mockResolvedValueOnce(Response.json({ ...result, data: [], pagination: { page: 2, limit: 10, total: 1, totalPages: 1 } }))
    .mockResolvedValueOnce(Response.json({ ...result, data: [{ ...review, comment: "Tốt" }] }));
  show();
  fireEvent.click(await screen.findByText("Sau"));
  await screen.findByText("Tốt");
  expect(request).toHaveBeenCalledTimes(3);
  expect(String(request.mock.calls[2][0])).toContain("page=1");
});

it("shows loading then an empty state without a score or filters", async () => {
  request.mockResolvedValueOnce(Response.json({ ...result, stats: { ...stats, ratingCount: 0, averageRating: 0 }, data: [] }));
  show();
  expect(screen.getByRole("status")).toBeVisible();
  await screen.findByText("Chưa có đánh giá từ khách hàng");
  expect(screen.queryByText(downloadBanner)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Tải ứng dụng" })).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(document.body.textContent).not.toContain("/5");
});

it.each([[400, /Đặt lại bộ lọc/], [404, /không khả dụng/], [429, /thử lại sau/], [500, /Thử lại/]] as const)(
  "handles HTTP %i locally", async (status, message) => {
    request.mockResolvedValueOnce(Response.json({}, { status })).mockResolvedValueOnce(Response.json(result));
    show();
    const action = await screen.findByText(message);
    expect(request).toHaveBeenCalledTimes(1);
    if (status === 400 || status === 500) {
      fireEvent.click(action);
      await screen.findByText("N*** A***");
    }
  },
);
