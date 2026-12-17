
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Page from "@/app/manager/reviews/page";

vi.mock("@/feature/auth/component/auth-session", () => ({
  useAuthUser: () => ({ id: "admin-1" }),
}));

const id = "00000000-0000-4000-8000-000000000001";
const detailPath = `/api/reviews/${id}`;
const imageUrl = "https://res.cloudinary.com/handy/image/upload/review.jpg";
const review = {
  id, serviceName: "Sửa điện", serviceId: "s1", orderId: "order-1", customerUserId: "customer-1", workerUserId: "worker-1",
  customer: { id: "customer-1", fullName: "Khách Hàng", avatarUrl: null },
  worker: { id: "worker-1", fullName: "Thợ Sửa", avatarUrl: null },
  rating: 5, comment: "Thợ đến trễ", sentiment: "positive", status: "published",
  attitudeRating: "good", qualityRating: "neutral", speedRating: "bad",
  isEdited: true, editedAt: "2026-08-16T07:00:00Z",
  createdAt: "2026-08-15T07:00:00Z", updatedAt: "2026-08-16T07:00:00Z",
  moderatedByUserId: null, moderator: null, moderationNote: null,
  media: [
    { id: "image-1", mediaType: "image", mediaUrl: imageUrl },
    { id: "video-1", mediaType: "video", mediaUrl: "https://res.cloudinary.com/handy/video/upload/review.mp4" },
  ],
};
const analysis = {
  textSentiment: "negative", starSentiment: "positive", score: -2, confidence: 0.8,
  matchedPositiveTerms: [], matchedNegativeTerms: ["trễ"], negatedTerms: [],
  suspiciousFlags: ["rating_text_mismatch", "possible_seeding"],
  isSuspicious: true, suggestedReasonType: "false_positive",
};
const requests = vi.fn<typeof fetch>();
let current: Omit<typeof review, "moderatedByUserId" | "moderationNote"> & {
  moderatedByUserId: string | null; moderationNote: string | null;
};
let detailError: number;
let analysisError: number;
let listError: number;
let empty: boolean;
let serviceOptionsOverride: Array<{ id: string; name: string }> | undefined;
let listRowsOverride: Array<typeof current | (Omit<typeof current, "serviceId" | "serviceName"> & { serviceId: null; serviceName: null })> | undefined;
let patchReply: Promise<Response> | undefined;
let detailReply: Promise<Response> | undefined;
let filteredReply: Promise<Response> | undefined;
let patchFailure: (() => never) | undefined;

const ok = (data: unknown) => Response.json({ statusCode: 200, data });
const error = (status: number) => Response.json({ message: "Lỗi từ Backend" }, { status });

beforeEach(() => {
  window.sessionStorage.clear();
  vi.stubEnv("NEXT_PUBLIC_API_ENDPOINT", "http://localhost/api/v1");
  current = { ...review };
  detailError = analysisError = listError = 0;
  empty = false;
  serviceOptionsOverride = undefined;
  listRowsOverride = undefined;
  patchReply = undefined;
  detailReply = filteredReply = undefined;
  patchFailure = undefined;
  requests.mockReset().mockImplementation(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/services")) return ok({
      data: serviceOptionsOverride ?? [{ id: "s1", name: "Sửa điện" }, { id: "s2", name: "Sửa nước" }],
      meta: { page: 1, totalPages: 1 },
    });
    if (url.pathname === "/api/reviews/analyze") return analysisError ? error(analysisError) : ok(analysis);
    if (url.pathname === detailPath) return detailReply ?? (detailError ? error(detailError) : ok({ ...current, workerProfile: null }));
    if (url.pathname === `${detailPath}/moderate`) {
      if (patchFailure) patchFailure();
      if (patchReply) return patchReply;
      const body = JSON.parse(String(init?.body));
      current = { ...current, status: body.status, moderatedByUserId: "admin-1", moderationNote: body.moderationNote ?? null };
      return ok(current);
    }
    if (url.pathname === "/api/auth/refresh-token") return error(503);
    if (listError) return error(listError);
    if (url.searchParams.has("status") && filteredReply) return filteredReply;
    const page = Number(url.searchParams.get("page"));
    const limit = Number(url.searchParams.get("limit"));
    const selectedServiceIds = url.searchParams.getAll("serviceId");
    const baseRows = listRowsOverride ?? [current];
    const rows = empty
      ? []
      : selectedServiceIds.length > 0
        ? baseRows.filter((item) => item.serviceId !== null && selectedServiceIds.includes(item.serviceId))
        : baseRows;
    const total = empty ? 0 : (listRowsOverride ? rows.length : 27);
    return Response.json({
      statusCode: 200,
      data: rows,
      meta: { total, page, limit, totalPages: empty ? 0 : Math.ceil(total / limit) },
    });
  });
  vi.stubGlobal("fetch", requests);
});

afterEach(() => {
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function mount(client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })) {
  return { ...render(<QueryClientProvider client={client}><Page /></QueryClientProvider>), client };
}

async function openReview(withKeyboard = false) {
  const row = await screen.findByRole("row", { name: /Khách Hàng/ });
  if (withKeyboard) {
    within(row).getByRole("button").focus();
    await userEvent.keyboard("{Enter}");
  } else fireEvent.click(row);
  const dialog = await screen.findByRole("dialog");
  return within(dialog);
}

function latestListQuery() {
  const listUrl = requests.mock.calls.map(([url]) => new URL(String(url), "http://localhost"))
    .filter((url) => url.pathname === "/api/reviews").at(-1);
  return Object.fromEntries(listUrl?.searchParams ?? []);
}

function select(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function choose(label: string, ...options: string[]) {
  const trigger = screen.getByRole("button", { name: label });
  await userEvent.click(trigger);
  for (const name of options) fireEvent.click(await screen.findByRole("checkbox", { name }));
  await userEvent.keyboard("{Escape}");
}

async function enterDraft(dialog: ReturnType<typeof within>, status = "flagged", note = "  Ghi chú đang nhập  ") {
  const select = await dialog.findByLabelText(/Đánh dấu nghi vấn/);
  await waitFor(() => expect(select).toBeEnabled());
  fireEvent.click(dialog.getByDisplayValue(status));
  fireEvent.change(dialog.getByLabelText("Phân loại lý do (tùy chọn)"), { target: { value: "spam_seeding" } });
  fireEvent.change(dialog.getByLabelText("Ghi chú kiểm duyệt"), { target: { value: note } });
  return dialog.getByRole("button", { name: "Lưu kiểm duyệt" });
}

const countPatch = () => requests.mock.calls.filter(([, options]) => options?.method === "PATCH").length;

function deferredReply() {
  let finish!: (response: Response) => void;
  const promise = new Promise<Response>((resolve) => { finish = resolve; });
  return { promise, finish };
}

describe("Quản lý đánh giá", () => {
  it.each([
    ["Xem đánh giá đã viết", "customerUserId", "customer-1"],
    ["Xem đánh giá đã nhận", "workerUserId", "worker-1"],
  ])("giữ bản nháp khi %s", async (action, key, userId) => {
    mount();
    await screen.findByText("Thợ đến trễ");
    fireEvent.click(screen.getByLabelText("Trang sau"));
    await waitFor(() => expect(screen.getByLabelText("Trang 2")).toHaveAttribute("aria-current"));
    const dialog = await openReview();
    await enterDraft(dialog);
    fireEvent.click(dialog.getByText(action));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    const historyTable = await dialog.findByRole("table");
    const expectedPartner = key === "customerUserId" ? "Thợ" : "Khách hàng";
    expect(within(historyTable).getAllByRole("columnheader").map((item) => item.textContent))
      .toEqual(["Mã đơn hàng", expectedPartner, "Dịch vụ", "Đánh giá", "Ngày đánh giá", "Trạng thái"]);
    await dialog.findByRole("row", { name: new RegExp(key === "customerUserId" ? "Thợ Sửa" : "Khách Hàng") });
    expect(latestListQuery()).toMatchObject({ [key]: userId, page: "1" });
    fireEvent.click(dialog.getByLabelText("Trang sau"));
    await waitFor(() => expect(latestListQuery().page).toBe("2"));
    await choose("Số sao", "4 sao");
    expect(latestListQuery()).toMatchObject({ [key]: userId, page: "1", rating: "4" });
    fireEvent.click(dialog.getByText("Quay lại chi tiết"));
    expect(dialog.getByLabelText("Ghi chú kiểm duyệt")).toHaveValue("  Ghi chú đang nhập  ");
    expect(dialog.getByDisplayValue("flagged")).toBeChecked();
    fireEvent.click(dialog.getByText("Đóng"));
    expect(screen.getByLabelText("Trang 2")).toHaveAttribute("aria-current");
  });

  it("changes page size from page two without losing the search or filters", async () => {
    mount();
    await screen.findByText("Thợ đến trễ");
    fireEvent.change(screen.getByRole("searchbox", { name: "Tìm kiếm" }), { target: { value: "thợ" } });
    await choose("Trạng thái", "Nghi vấn");
    await waitFor(() => expect(latestListQuery()).toMatchObject({ page: "1", limit: "10", search: "thợ", status: "flagged" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Trang sau" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
    await waitFor(() => expect(latestListQuery().page).toBe("2"));

    fireEvent.change(screen.getByRole("combobox", { name: "Số bản ghi mỗi trang" }), { target: { value: "20" } });
    await waitFor(() => expect(latestListQuery()).toMatchObject({ page: "1", limit: "20", search: "thợ", status: "flagged" }));

    fireEvent.click(screen.getByRole("button", { name: "Đặt lại bộ lọc" }));
    await waitFor(() => expect(latestListQuery()).toEqual({ page: "1", limit: "20", sortBy: "newest" }));
  });

  it("hiển thị số lượng lựa chọn, Chọn tất cả / Bỏ chọn tất cả và gửi nhiều giá trị lên API", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByText("Thợ đến trễ");
    const trigger = screen.getByRole("button", { name: "Số sao" });

    await user.click(trigger);
    await user.click(screen.getByRole("checkbox", { name: "5 sao" }));
    await waitFor(() => expect(latestListQuery().rating).toBe("5"));
    expect(trigger).toHaveTextContent("5 sao");
    await user.click(screen.getByRole("checkbox", { name: "4 sao" }));
    await waitFor(() => {
      const params = new URL(String(requests.mock.calls.at(-1)?.[0]), "http://localhost").searchParams;
      expect(params.getAll("rating")).toEqual(["5", "4"]);
    });
    expect(trigger).toHaveTextContent("2 lựa chọn");
    expect(screen.getByRole("checkbox", { name: "5 sao" })).toBeChecked();

    await user.click(screen.getByRole("button", { name: "Chọn tất cả" }));
    expect(trigger).toHaveTextContent("5 lựa chọn");
    await user.click(screen.getByRole("button", { name: "Bỏ chọn tất cả" }));
    expect(trigger).toHaveTextContent("Tất cả");

    await user.click(screen.getByRole("heading", { name: "Quản lý đánh giá" }));
    expect(screen.queryByRole("checkbox", { name: "5 sao" })).not.toBeInTheDocument();
  });

  it("hiển thị đúng bảy cột, nút sắp xếp mặc định và ô tìm kiếm trên trang danh sách", async () => {
    mount();
    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("columnheader").map((item) => item.textContent))
      .toEqual(["Khách hàng", "Thợ", "Dịch vụ", "Đánh giá", "Ngày đánh giá", "Trạng thái", "Thao tác"]);
    expect(await screen.findByText("Thợ đến trễ")).toBeVisible();
    expect(screen.getByText("Sửa điện")).toBeVisible();
    expect(screen.getByText("Thợ Sửa", { exact: false })).toBeVisible();
    expect(within(table).getByText("Chưa từng kiểm duyệt")).toBeVisible();
    expect(screen.getByRole("button", { name: "↓ Mới nhất" })).toBeVisible();
    expect(screen.getByRole("searchbox", { name: "Tìm kiếm" })).toBeVisible();
    expect(screen.getByText("Hiển thị 1–10 trong 27 đánh giá")).toBeVisible();
    expect(screen.getByLabelText("Số bản ghi mỗi trang")).toHaveValue("10");
    expect(screen.queryByRole("region", { name: "Thống kê đánh giá" })).not.toBeInTheDocument();
  });

  it("gửi bộ lọc, giá trị false, sắp xếp và trang tới Backend rồi đặt lại", async () => {
    mount();
    await screen.findByText("Thợ đến trễ");
    fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
    await waitFor(() => expect(latestListQuery().page).toBe("2"));
    await waitFor(() => expect(screen.getByLabelText("Số bản ghi mỗi trang")).toBeEnabled());
    select("Số bản ghi mỗi trang", "50");
    select("Kiểm duyệt", "false");
    await choose("Dịch vụ", "Sửa điện", "Sửa nước");
    await choose("Số sao", "5 sao", "3 sao");
    await choose("Trạng thái", "Nghi vấn", "Đã ẩn");
    fireEvent.click(screen.getByRole("button", { name: "↓ Mới nhất" }));
    fireEvent.click(await screen.findByRole("button", { name: "Sao cao nhất" }));
    const params = new URL(String(requests.mock.calls.at(-1)?.[0]), "http://localhost").searchParams;
    expect(params.getAll("serviceId")).toEqual(["s1", "s2"]);
    expect(params.getAll("status")).toEqual(["flagged", "hidden"]);
    expect(params.getAll("rating")).toEqual(["5", "3"]);
    expect(latestListQuery()).toMatchObject({ page: "1", limit: "50", isModerated: "false", sortBy: "highest_rating" });
    expect(screen.getByRole("button", { name: "↓ Sao cao nhất" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Xóa 3 sao" }));
    expect(latestListQuery().rating).toBe("5");
    fireEvent.click(screen.getByRole("button", { name: "Đặt lại bộ lọc" }));
    await waitFor(() => expect(latestListQuery()).toEqual({ page: "1", limit: "50", sortBy: "newest" }));
  });

  it("hiển thị danh sách trống và khóa phân trang khi không có kết quả", async () => {
    empty = true;
    mount();
    expect(await screen.findByText("Không tìm thấy đánh giá nào")).toBeVisible();
    expect(screen.getByText("0 đánh giá")).toBeVisible();
    expect(screen.getByRole("button", { name: "Trang sau" })).toBeDisabled();
  });

  it("khóa dòng cũ trong lúc đổi bộ lọc, rồi phục hồi tương tác khi danh sách mới đến", async () => {
    mount();
    const row = await screen.findByRole("row", { name: /Khách Hàng/ });
    const deferred = deferredReply();
    filteredReply = deferred.promise;
    await choose("Trạng thái", "Công khai");
    const button = within(row).getByRole("button");
    expect(button).toBeDisabled();
    fireEvent.click(row);
    fireEvent.keyDown(button, { key: "Enter" });
    expect(screen.queryByRole("dialog")).toBeNull();
    deferred.finish(Response.json({ data: [current], meta: { total: 1, page: 1, limit: 10, totalPages: 1 } }));
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(row);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "Đóng chi tiết" }));

    const failing = deferredReply();
    filteredReply = failing.promise;
    await choose("Trạng thái", "Nghi vấn");
    failing.finish(error(503));
    expect(await screen.findByText("Lỗi từ Backend")).toBeVisible();
    expect(screen.queryByRole("row", { name: /Khách Hàng/ })).toBeNull();
  });

  it("khóa chi tiết cache khi mở lại, kể cả fetch lỗi hoặc bị tạm dừng khi offline", async () => {
    const { client } = mount();
    const first = await openReview();
    const firstStatus = await first.findByLabelText("Đánh dấu nghi vấn");
    await waitFor(() => expect(firstStatus).toBeEnabled());
    fireEvent.click(first.getByRole("button", { name: "Đóng chi tiết" }));

    const deferred = deferredReply();
    detailReply = deferred.promise;
    const second = await openReview();
    expect(second.getByLabelText("Đánh dấu nghi vấn")).toBeDisabled();
    deferred.finish(error(503));
    expect(await second.findByRole("button", { name: "Thử lại" })).toBeEnabled();
    expect(second.getByLabelText("Đánh dấu nghi vấn")).toBeDisabled();
    fireEvent.click(second.getByRole("button", { name: "Đóng chi tiết" }));

    await act(async () => {
      client.setQueryData(["admin-reviews", "detail", id], { ...current, workerProfile: null });
      onlineManager.setOnline(false);
    });
    detailReply = undefined;
    const offline = await openReview();
    expect(offline.getByLabelText("Đánh dấu nghi vấn")).toBeDisabled();
    await act(async () => onlineManager.setOnline(true));
    await waitFor(() => expect(offline.getByLabelText("Đánh dấu nghi vấn")).toBeEnabled());
  });

  it("giữ bản nháp qua refetch và yêu cầu xem lại nếu Backend trả nội dung mới", async () => {
    const { client } = mount();
    const dialog = await openReview();
    const confirm = await enterDraft(dialog);
    await act(async () => { await client.invalidateQueries(); });
    expect(confirm).toBeEnabled();
    current = { ...current, comment: "Khách vừa sửa nhận xét", updatedAt: "2026-08-17T07:00:00Z" };
    await act(async () => { await client.invalidateQueries(); });
    expect(await dialog.findByText("Khách vừa sửa nhận xét")).toBeVisible();
    expect(confirm).toBeDisabled();
    expect(dialog.getByLabelText("Đánh dấu nghi vấn")).toBeChecked();
    expect(dialog.getByLabelText("Phân loại lý do (tùy chọn)")).toHaveValue("spam_seeding");
    expect(dialog.getByLabelText("Ghi chú kiểm duyệt")).toHaveValue("  Ghi chú đang nhập  ");
    fireEvent.click(dialog.getByRole("button", { name: "Tôi đã kiểm tra đánh giá mới" }));
    expect(confirm).toBeEnabled();
  });

  it("đọc lại trước khi ghi và chặn PATCH nếu nội dung vừa thay đổi", async () => {
    mount();
    const dialog = await openReview();
    const confirm = await enterDraft(dialog);
    current = { ...current, comment: "Vừa đổi trước khi gửi" };
    fireEvent.click(confirm);
    expect(await dialog.findByRole("button", { name: "Tôi đã kiểm tra đánh giá mới" })).toBeEnabled();
    expect(countPatch()).toBe(0);
    expect(confirm).toBeDisabled();
  });

  it("hiển thị ba tiêu chí và giá trị dự phòng cho dữ liệu cũ", async () => {
    current = { ...current, speedRating: "legacy" };
    mount();
    const dialog = await openReview();
    expect(await dialog.findByText("Thái độ phục vụ")).toBeVisible();
    expect(dialog.getByText("Tốt")).toBeVisible();
    expect(dialog.getByText("Chất lượng dịch vụ")).toBeVisible();
    expect(dialog.getByText("Bình thường")).toBeVisible();
    expect(dialog.getByText("Tốc độ thực hiện")).toBeVisible();
    expect(dialog.getByText("Chưa có đánh giá")).toBeVisible();
  });

  it("gửi từ khóa đã trim sau 300 ms và trở về trang đầu", async () => {
    mount();
    await screen.findByText("Thợ đến trễ");
    fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
    await waitFor(() => expect(latestListQuery().page).toBe("2"));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: " thợ sửa " } });
    await act(async () => vi.advanceTimersByTimeAsync(299));
    expect(latestListQuery().search).toBeUndefined();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(latestListQuery()).toMatchObject({ page: "1", search: "thợ sửa" });
  });

  it("mở chi tiết bằng bàn phím, rút gọn UUID đơn hàng để sao chép và mặc định thu gọn lịch sử kiểm duyệt", async () => {
    const fullOrderId = "550e8400-e29b-41d4-a716-446655440000";
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    current = { ...current, orderId: fullOrderId };
    mount();
    const dialog = await openReview(true);
    expect(await dialog.findByText("Thợ đến trễ")).toBeVisible();
    expect(dialog.getAllByText("Công khai").length).toBeGreaterThan(0);
    expect(dialog.getByText("550e8400…")).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: `Sao chép mã đơn hàng ${fullOrderId}` }));
    expect(writeText).toHaveBeenCalledWith(fullOrderId);
    expect(dialog.getByText("Đã chỉnh sửa")).toBeVisible();
    const details = dialog.getByText("Kiểm duyệt gần nhất").closest("details");
    expect(details).not.toHaveAttribute("open");
    expect(dialog.getByRole("img", { name: "Ảnh đính kèm 1" })).toHaveAttribute("src", imageUrl);
    expect(dialog.getByLabelText("Video đính kèm 2")).toHaveAttribute("controls");
    fireEvent.error(dialog.getByRole("img", { name: "Ảnh đính kèm 1" }));
    expect(dialog.getByText("Không thể tải ảnh đính kèm.")).toBeVisible();
  });

  it("không tự hiện kết quả phân tích trước khi Admin bấm và hiển thị tên dự phòng khi thiếu dịch vụ", async () => {
    detailReply = Promise.resolve(ok({ ...current, serviceId: null, serviceName: null, analysis }));
    mount();
    const dialog = await openReview();
    expect(await dialog.findByText("Chưa có thông tin dịch vụ")).toBeVisible();
    expect(dialog.queryByText("Số sao mâu thuẫn với nội dung")).toBeNull();
    expect(requests.mock.calls.some(([url]) => url === "/api/reviews/analyze")).toBe(false);
  });

  it("chỉ phân tích theo yêu cầu và hiển thị dấu hiệu mà API trả về", async () => {
    mount();
    const dialog = await openReview();
    const button = await dialog.findByRole("button", { name: "Phân tích đánh giá" });
    expect(requests.mock.calls.some(([url]) => url === "/api/reviews/analyze")).toBe(false);
    fireEvent.click(button);
    expect(await dialog.findByText("Số sao mâu thuẫn với nội dung")).toBeVisible();
    expect(dialog.getByText("Có dấu hiệu seeding")).toBeVisible();
    expect(requests).toHaveBeenCalledWith("/api/reviews/analyze", expect.objectContaining({
      method: "POST", body: JSON.stringify({ rating: 5, comment: "Thợ đến trễ" }),
    }));
    expect(dialog.getByText("Công khai")).toBeVisible();
  });

  it("hiển thị lỗi phân tích và cho thử lại", async () => {
    analysisError = 500;
    mount();
    const dialog = await openReview();
    const button = await dialog.findByRole("button", { name: "Phân tích đánh giá" });
    fireEvent.click(button);
    expect(await dialog.findByText("Lỗi từ Backend")).toBeVisible();
    expect(button).toBeEnabled();
  });

  it("xác thực trạng thái, cảnh báo gỡ bỏ và chỉ gửi ghi chú hợp lệ", async () => {
    mount();
    const dialog = await openReview();
    const status = await dialog.findByLabelText("Đánh dấu nghi vấn");
    const confirm = dialog.getByRole("button", { name: "Lưu kiểm duyệt" });
    expect(status).not.toBeChecked();
    expect(confirm).toBeDisabled();
    expect(dialog.queryByLabelText("Ghi chú kiểm duyệt")).toBeNull();
    fireEvent.click(dialog.getByDisplayValue("removed"));
    expect(dialog.getByText(/sẽ được gỡ khỏi hiển thị công khai/)).toBeVisible();
    const note = dialog.getByLabelText("Ghi chú kiểm duyệt");
    expect(note).toHaveAttribute("maxlength", "1000");
    fireEvent.change(note, { target: { value: "   " } });
    expect(confirm).toBeDisabled();
    fireEvent.change(note, { target: { value: "x".repeat(1001) } });
    expect(confirm).toBeDisabled();
    fireEvent.change(note, { target: { value: "x".repeat(1000) } });
    expect(confirm).toBeEnabled();
  });

  it("chặn gửi trùng và đóng modal, sau đó cập nhật chi tiết và danh sách", async () => {
    let finish!: (response: Response) => void;
    patchReply = new Promise((resolve) => { finish = resolve; });
    mount();
    const table = within(screen.getByRole("table"));
    const dialog = await openReview();
    fireEvent.click(await dialog.findByDisplayValue("hidden"));
    fireEvent.change(dialog.getByLabelText("Ghi chú kiểm duyệt"), { target: { value: "  Đã đối chiếu  " } });
    const confirm = dialog.getByRole("button", { name: "Lưu kiểm duyệt" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(confirm).toBeDisabled());
    expect(dialog.getByRole("button", { name: "Đóng chi tiết" })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeVisible();
    const writes = requests.mock.calls.filter(([, options]) => options?.method === "PATCH");
    expect(writes).toHaveLength(1);
    expect(writes[0][1]?.body).toBe(JSON.stringify({ status: "hidden", moderationNote: "Đã đối chiếu" }));
    current = { ...current, status: "hidden", moderatedByUserId: "admin-1", moderationNote: "[spam_seeding]Đã đối chiếu" };
    finish(ok(current));
    await waitFor(() => expect(dialog.getAllByText("Đã ẩn").length).toBeGreaterThan(0));
    fireEvent.click(dialog.getByText("Kiểm duyệt gần nhất"));
    expect(await dialog.findByText("Đã đối chiếu")).toBeVisible();
    expect(dialog.getByText("Spam, seeding, buff sao")).toBeVisible();
    expect(await table.findByText("Đã ẩn")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("giữ bản nháp qua lỗi kiểm duyệt và refetch nền", async () => {
    const { client } = mount();
    const dialog = await openReview();
    fireEvent.click(await dialog.findByDisplayValue("flagged"));
    fireEvent.change(dialog.getByLabelText("Ghi chú kiểm duyệt"), { target: { value: "Ghi chú đang nhập" } });
    await act(async () => { await client.invalidateQueries(); });
    expect(dialog.getByLabelText("Ghi chú kiểm duyệt")).toHaveValue("Ghi chú đang nhập");
    patchReply = Promise.resolve(error(409));
    fireEvent.click(dialog.getByRole("button", { name: "Lưu kiểm duyệt" }));
    expect(await dialog.findByText(/đã thay đổi/)).toBeVisible();
    expect(dialog.getByLabelText("Ghi chú kiểm duyệt")).toHaveValue("Ghi chú đang nhập");
  });

  it("giữ khóa kiểm duyệt khi modal remount trong lúc chờ phản hồi", async () => {
    let finish!: (response: Response) => void;
    patchReply = new Promise((resolve) => { finish = resolve; });
    current = { ...current, status: "hidden" };
    const { client, unmount } = mount();
    const first = await openReview();
    fireEvent.click(await first.findByDisplayValue("published"));
    fireEvent.click(first.getByRole("button", { name: "Lưu kiểm duyệt" }));
    await waitFor(() => expect(first.getByRole("button", { name: "Đóng chi tiết" })).toBeDisabled());
    unmount();

    mount(client);
    const second = await openReview();
    expect(await second.findByLabelText("Đánh dấu nghi vấn")).toBeDisabled();
    expect(second.getByRole("button", { name: "Đóng chi tiết" })).toBeDisabled();
    const writes = requests.mock.calls.filter(([, options]) => options?.method === "PATCH");
    expect(writes.map(([, options]) => options?.body)).toEqual([JSON.stringify({ status: "published" })]);
    current = { ...current, status: "published", moderatedByUserId: "admin-1" };
    finish(ok(current));
    await waitFor(() => expect(second.getByRole("button", { name: "Đóng chi tiết" })).toBeEnabled());
  });

  it("giữ bản nháp và cho đóng modal nếu mất mạng lúc gửi kiểm duyệt", async () => {
    mount();
    const dialog = await openReview();
    fireEvent.click(await dialog.findByDisplayValue("flagged"));
    fireEvent.change(dialog.getByLabelText("Ghi chú kiểm duyệt"), { target: { value: "Ghi chú đang nhập" } });
    patchFailure = () => {
      onlineManager.setOnline(false);
      throw new TypeError("Failed to fetch");
    };
    fireEvent.click(dialog.getByRole("button", { name: "Lưu kiểm duyệt" }));
    expect(await dialog.findByText(/Chưa xác minh được kết quả kiểm duyệt/)).toBeVisible();
    expect(dialog.getByLabelText("Ghi chú kiểm duyệt")).toHaveValue("Ghi chú đang nhập");
    expect(dialog.getByRole("button", { name: "Đóng chi tiết" })).toBeEnabled();
  });

  it("xác minh PATCH đã ghi qua ghi chú có prefix và không gửi PATCH lần hai", async () => {
    mount();
    const dialog = await openReview();
    const confirm = await enterDraft(dialog);
    patchFailure = () => {
      current = { ...current, status: "flagged", moderatedByUserId: "admin-1", moderationNote: "[spam_seeding] Ghi chú đang nhập", updatedAt: "2026-08-17T07:00:00Z" };
      throw new TypeError("Failed to fetch");
    };
    fireEvent.click(confirm);
    expect(await dialog.findByText("Trạng thái yêu cầu đã được ghi nhận.")).toBeVisible();
    expect(countPatch()).toBe(1);
    expect(dialog.getByDisplayValue("flagged")).not.toBeChecked();
  });

  it("giải phóng modal và yêu cầu xác minh khi PATCH không phản hồi", async () => {
    mount();
    const dialog = await openReview();
    const confirm = await enterDraft(dialog);
    patchReply = new Promise(() => {});
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.click(confirm);
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(countPatch()).toBe(1);
    const patchSignal = requests.mock.calls.find(([, options]) => options?.method === "PATCH")?.[1]?.signal;
    await act(async () => vi.advanceTimersByTimeAsync(19_999));
    expect(patchSignal?.aborted).toBe(false);
    expect(dialog.getByRole("button", { name: "Đóng chi tiết" })).toBeDisabled();
    // Flush the deadline and the query observer notifications it schedules.
    await act(async () => vi.advanceTimersByTimeAsync(51));
    expect(patchSignal?.aborted).toBe(true);
    expect(dialog.getByText(/Chưa xác minh được kết quả kiểm duyệt/)).toBeVisible();
    expect(dialog.getByRole("button", { name: "Đóng chi tiết" })).toBeEnabled();
    expect(dialog.getByRole("button", { name: "Lưu kiểm duyệt" })).toBeDisabled();
    expect(countPatch()).toBe(1);
  });

  it("không xác nhận nhầm dữ liệu khớp đã có từ trước PATCH hoặc do Admin khác ghi", async () => {
    current = { ...current, status: "flagged", moderatedByUserId: "admin-1", moderationNote: "[spam_seeding] Ghi chú đang nhập" };
    mount();
    const dialog = await openReview();
    const confirm = await enterDraft(dialog);
    patchReply = Promise.resolve(error(504));
    fireEvent.click(confirm);
    expect(await dialog.findByText(/vẫn có thể đang xử lý/)).toBeVisible();
    current = { ...current, moderatedByUserId: "admin-2", updatedAt: "2026-08-17T07:00:00Z" };
    fireEvent.click(dialog.getByRole("button", { name: "Kiểm tra lại kết quả" }));
    expect(await dialog.findByText(/chưa khớp với yêu cầu đã gửi/)).toBeVisible();
    expect(dialog.queryByText("Trạng thái yêu cầu đã được ghi nhận.")).toBeNull();
    expect(countPatch()).toBe(1);
  });

  it("giữ khóa với timeout, GET lỗi, dữ liệu chưa đổi và trạng thái trùng nhưng ghi chú khác qua lần mở lại", async () => {
    const { client, unmount } = mount();
    const first = await openReview();
    const confirm = await enterDraft(first);
    patchFailure = () => {
      detailError = 503;
      throw new DOMException("Timeout", "TimeoutError");
    };
    fireEvent.click(confirm);
    expect(await first.findByText(/Không thể kiểm tra kết quả/)).toBeVisible();
    expect(confirm).toBeDisabled();
    detailError = 0;
    fireEvent.click(first.getByRole("button", { name: "Kiểm tra lại kết quả" }));
    expect(await first.findByText(/vẫn có thể đang xử lý/)).toBeVisible();
    fireEvent.click(first.getByRole("button", { name: "Đóng chi tiết" }));
    unmount();
    client.removeQueries({ queryKey: ["admin-reviews", "detail", id] });
    detailError = 503;
    current = { ...current, status: "flagged", moderatedByUserId: "admin-1", moderationNote: "[spam_seeding] Ghi chú khác", updatedAt: "2026-08-17T07:00:00Z" };
    mount(client);
    const second = await openReview();
    expect(await second.findByText(/Chưa xác minh được kết quả kiểm duyệt/)).toBeVisible();
    expect(second.getByLabelText("Ghi chú kiểm duyệt")).toHaveValue("  Ghi chú đang nhập  ");
    detailError = 0;
    fireEvent.click(second.getByRole("button", { name: "Kiểm tra lại kết quả" }));
    expect(await second.findByText(/chưa khớp với yêu cầu đã gửi/)).toBeVisible();
    expect(second.getByRole("button", { name: "Lưu kiểm duyệt" })).toBeDisabled();
    expect(countPatch()).toBe(1);
  });

  it.each([[403, /không có quyền/i], [500, /Lỗi từ Backend/]])("thông báo lỗi tải danh sách %s", async (status, message) => {
    listError = status;
    mount();
    expect(await screen.findByText(message)).toBeVisible();
  });

  it("thử làm mới phiên qua client dùng chung khi API trả 401", async () => {
    listError = 401;
    mount();
    await waitFor(() => expect(requests.mock.calls.some(([url]) => url === "/api/auth/refresh-token")).toBe(true));
    expect(await screen.findByText(/Không thể làm mới phiên/)).toBeVisible();
  });

  it("hiển thị lỗi 404 trong modal", async () => {
    detailError = 404;
    mount();
    const dialog = await openReview();
    expect(await dialog.findByText("Không tìm thấy đánh giá.")).toBeVisible();
  });

  it("cho phép gửi lại an toàn với cùng Idempotency-Key khi PATCH gặp 503 trước lúc Backend ghi", async () => {
    mount();
    const dialog = await openReview();
    const confirm = await enterDraft(dialog);

    patchReply = Promise.resolve(error(503));
    fireEvent.click(confirm);

    expect(await dialog.findByText(/Yêu cầu trước vẫn có thể đang xử lý/)).toBeVisible();
    expect(dialog.getByLabelText("Đánh dấu nghi vấn")).toBeDisabled();
    expect(dialog.getByLabelText("Ghi chú kiểm duyệt")).toBeDisabled();
    expect(dialog.getByLabelText("Ghi chú kiểm duyệt")).toHaveValue("  Ghi chú đang nhập  ");

    const retryButton = dialog.getByRole("button", { name: "Thử gửi lại yêu cầu này" });
    expect(retryButton).toBeEnabled();

    patchReply = undefined;
    fireEvent.click(retryButton);

    await waitFor(() => {
      expect(dialog.queryByText(/Chưa xác minh được kết quả kiểm duyệt/)).toBeNull();
    });
    expect(await dialog.findAllByText("Nghi vấn")).not.toHaveLength(0);

    const writes = requests.mock.calls.filter(([, options]) => options?.method === "PATCH");
    expect(writes).toHaveLength(2);
    const firstHeaders = new Headers(writes[0][1]?.headers);
    const secondHeaders = new Headers(writes[1][1]?.headers);
    const firstKey = firstHeaders.get("Idempotency-Key");
    const secondKey = secondHeaders.get("Idempotency-Key");

    expect(firstKey).toBeTruthy();
    expect(secondKey).toBe(firstKey);
    expect(writes[1][1]?.body).toBe(writes[0][1]?.body);
  });

  it("khôi phục bản nháp và Idempotency-Key qua reload khi đã ghi nhưng mất phản hồi, retry nhận replay 200 không ghi trùng", async () => {
    const firstMount = mount();
    const dialog = await openReview();
    const confirm = await enterDraft(dialog);

    let committedCount = 0;
    const seenKeys = new Map<string, typeof current>();
    patchFailure = undefined;
    requests.mockImplementation(async (input, init) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname.endsWith("/services")) return ok({
        data: [{ id: "s1", name: "Sửa điện" }, { id: "s2", name: "Sửa nước" }], meta: { page: 1, totalPages: 1 },
      });
      if (url.pathname === detailPath) {
        return detailError ? error(detailError) : ok({ ...current, workerProfile: null });
      }
      if (url.pathname === `${detailPath}/moderate`) {
        const key = new Headers(init?.headers).get("Idempotency-Key") ?? "";
        const existing = seenKeys.get(key);
        if (existing) {
          return ok(existing);
        }
        const body = JSON.parse(String(init?.body));
        committedCount += 1;
        current = {
          ...current,
          status: body.status,
          moderatedByUserId: "admin-1",
          moderationNote: `[${body.reasonType}] ${body.moderationNote}`,
          updatedAt: "2026-08-17T07:00:00Z",
        };
        seenKeys.set(key, current);
        detailError = 503;
        throw new TypeError("Failed to fetch");
      }
      return Response.json({
        statusCode: 200,
        data: [current],
        meta: { total: 1, page: 1, limit: 10, totalPages: 1 },
      });
    });

    fireEvent.click(confirm);
    expect(await dialog.findByText(/Không thể kiểm tra kết quả/)).toBeVisible();
    firstMount.unmount();

    // Simulate page reload with a brand-new QueryClient reading from sessionStorage
    detailError = 0;
    mount(new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }));
    const reloaded = await openReview();
    expect(await reloaded.findByText(/Không thể kiểm tra kết quả/)).toBeVisible();
    expect(reloaded.getByLabelText("Ghi chú kiểm duyệt")).toHaveValue("  Ghi chú đang nhập  ");

    fireEvent.click(reloaded.getByRole("button", { name: "Thử gửi lại yêu cầu này" }));
    await waitFor(() => {
      expect(reloaded.queryByText(/Chưa xác minh được kết quả kiểm duyệt/)).toBeNull();
    });

    expect(committedCount).toBe(1);
    const writes = requests.mock.calls.filter(([, options]) => options?.method === "PATCH");
    expect(writes).toHaveLength(2);
    expect(new Headers(writes[1][1]?.headers).get("Idempotency-Key")).toBe(
      new Headers(writes[0][1]?.headers).get("Idempotency-Key"),
    );
  });

  it("cho phép xác nhận trạng thái mới khi verify phát hiện kết quả khác trên server", async () => {
    mount();
    const dialog = await openReview();
    const confirm = await enterDraft(dialog);

    patchReply = Promise.resolve(error(503));
    fireEvent.click(confirm);
    expect(await dialog.findByText(/Yêu cầu trước vẫn có thể đang xử lý/)).toBeVisible();

    current = { ...current, status: "hidden", moderatedByUserId: "admin-2", updatedAt: "2026-08-17T08:00:00Z" };
    fireEvent.click(dialog.getByRole("button", { name: "Kiểm tra lại kết quả" }));
    const acknowledgeButton = await dialog.findByRole("button", { name: "Tôi đã kiểm tra đánh giá mới" });
    await waitFor(() => expect(acknowledgeButton).toBeEnabled());

    fireEvent.click(acknowledgeButton);
    await waitFor(() => {
      expect(dialog.queryByText(/Chưa xác minh được kết quả kiểm duyệt/)).toBeNull();
    });
    expect(dialog.getByLabelText("Đánh dấu nghi vấn")).toBeEnabled();
  });

  it("lưu Idempotency-Key trước khi gửi PATCH và phục hồi an toàn nếu reload lúc đang chờ phản hồi", async () => {
    let resolveFirstPatch!: (response: Response) => void;
    patchReply = new Promise((resolve) => {
      resolveFirstPatch = resolve;
    });
    const firstMount = mount();
    const dialog = await openReview();
    const confirm = await enterDraft(dialog);

    // Trigger PATCH while it stays pending in-flight (never hits catch before reload)
    fireEvent.click(confirm);
    await waitFor(() => expect(countPatch()).toBe(1));
    const firstKey = new Headers(
      requests.mock.calls.find(([, options]) => options?.method === "PATCH")?.[1]?.headers,
    ).get("Idempotency-Key");
    expect(firstKey).toBeTruthy();

    // Case 1: Reload while in-flight, backend did not commit -> auto-verify transitions to unchanged & retries with exact same key
    firstMount.unmount();
    patchReply = undefined;
    mount(new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }));
    const reloaded = await openReview();
    expect(await reloaded.findByText(/Yêu cầu trước vẫn có thể đang xử lý/)).toBeVisible();
    expect(reloaded.getByLabelText("Ghi chú kiểm duyệt")).toHaveValue("  Ghi chú đang nhập  ");

    fireEvent.click(reloaded.getByRole("button", { name: "Thử gửi lại yêu cầu này" }));
    await waitFor(() => {
      expect(reloaded.queryByText(/Chưa xác minh được kết quả kiểm duyệt/)).toBeNull();
    });
    const writes = requests.mock.calls.filter(([, options]) => options?.method === "PATCH");
    expect(writes).toHaveLength(2);
    expect(new Headers(writes[1][1]?.headers).get("Idempotency-Key")).toBe(firstKey);
    // Settle the unmounted first mount's in-flight PATCH before the next test starts
    resolveFirstPatch(error(400));
    await act(async () => {});
  });

  it("tự xác minh thành công khi reload lúc PATCH đang pending mà server đã kịp commit", async () => {
    let resolveFirstPatch!: (response: Response) => void;
    patchReply = new Promise((resolve) => {
      resolveFirstPatch = resolve;
    });
    const firstMount = mount();
    const dialog = await openReview();
    const confirm = await enterDraft(dialog);

    fireEvent.click(confirm);
    await waitFor(() => expect(countPatch()).toBe(1));
    firstMount.unmount();

    // Server committed right around reload
    current = {
      ...current,
      status: "flagged",
      moderatedByUserId: "admin-1",
      moderationNote: "[spam_seeding] Ghi chú đang nhập",
      updatedAt: "2026-08-17T08:00:00Z",
    };
    mount(new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }));
    const reloaded = await openReview();
    expect(await reloaded.findByText("Trạng thái yêu cầu đã được ghi nhận.")).toBeVisible();
    expect(countPatch()).toBe(1);
    expect(reloaded.getByDisplayValue("flagged")).not.toBeChecked();

    resolveFirstPatch(ok(current));
    await act(async () => {});
  });

  it("chặn retry khi vượt quá TTL idempotency và chỉ mở khóa sau khi tải lại trạng thái mới nhất", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-17T08:00:00.000Z"));

    const firstMount = mount();
    const dialog = await openReview();
    const confirm = await enterDraft(dialog);

    patchReply = Promise.resolve(error(503));
    fireEvent.click(confirm);
    const retryButton = await dialog.findByRole("button", { name: "Thử gửi lại yêu cầu này" });
    expect(retryButton).toBeVisible();
    const firstKey = new Headers(
      requests.mock.calls.find(([, options]) => options?.method === "PATCH")?.[1]?.headers,
    ).get("Idempotency-Key");

    // Advance system clock past 24h backend idempotency TTL while modal is open
    vi.setSystemTime(new Date("2026-08-18T08:05:00.000Z"));
    fireEvent.click(retryButton);

    expect(await dialog.findByText(/Thời hạn gửi lại an toàn đã hết/)).toBeVisible();
    expect(dialog.queryByRole("button", { name: "Thử gửi lại yêu cầu này" })).toBeNull();
    expect(countPatch()).toBe(1);

    // Reloading after TTL still blocks retry immediately
    firstMount.unmount();
    mount(new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }));
    const reloaded = await openReview();
    expect(await reloaded.findByText(/Thời hạn gửi lại an toàn đã hết/)).toBeVisible();
    expect(reloaded.queryByRole("button", { name: "Thử gửi lại yêu cầu này" })).toBeNull();

    // Fail-closed if reloading latest state errors
    detailError = 503;
    fireEvent.click(reloaded.getByRole("button", { name: "Tải lại trạng thái mới nhất" }));
    await waitFor(() => {
      expect(reloaded.getByRole("button", { name: "Tải lại trạng thái mới nhất" })).toBeEnabled();
    });
    expect(reloaded.getByText(/Thời hạn gửi lại an toàn đã hết/)).toBeVisible();

    // Succeeding reload updates review state and unlocks for a brand-new operation with a new key
    detailError = 0;
    patchReply = undefined;
    current = {
      ...current,
      comment: "Nhận xét mới sau 24 giờ",
      updatedAt: "2026-08-18T08:05:00.000Z",
    };
    fireEvent.click(reloaded.getByRole("button", { name: "Tải lại trạng thái mới nhất" }));
    await waitFor(() => {
      expect(reloaded.queryByText(/Chưa xác minh được kết quả kiểm duyệt/)).toBeNull();
    });
    expect(reloaded.getByText("Nhận xét mới sau 24 giờ")).toBeVisible();

    const nextConfirm = await enterDraft(reloaded);
    fireEvent.click(nextConfirm);
    await waitFor(() => expect(countPatch()).toBe(2));
    const writes = requests.mock.calls.filter(([, options]) => options?.method === "PATCH");
    const secondKey = new Headers(writes[1][1]?.headers).get("Idempotency-Key");
    expect(secondKey).toBeTruthy();
    expect(secondKey).not.toBe(firstKey);
  });

  it("giữ đánh giá cũ có serviceId = null khi Chọn tất cả dịch vụ và chuyển sang lọc dịch vụ cụ thể kết hợp bộ lọc", async () => {
    const legacyReview = {
      ...current,
      id: "00000000-0000-4000-8000-000000000002",
      orderId: "order-legacy",
      serviceId: null,
      serviceName: null,
      comment: "Đánh giá cũ chưa gán dịch vụ",
    };
    listRowsOverride = [current, legacyReview];

    const user = userEvent.setup();
    mount();
    expect(await screen.findByText("Thợ đến trễ")).toBeVisible();
    expect(screen.getByText("Đánh giá cũ chưa gán dịch vụ")).toBeVisible();

    // Kết hợp nhiều bộ lọc trước khi thao tác với Dịch vụ
    select("Kiểm duyệt", "false");
    await choose("Trạng thái", "Công khai");
    await choose("Số sao", "5 sao");
    await waitFor(() => expect(latestListQuery()).toMatchObject({
      status: "published",
      rating: "5",
      isModerated: "false",
    }));

    // Bấm Chọn tất cả ở Dịch vụ -> tick hết checkbox nhưng không gửi serviceId, giữ nguyên đánh giá serviceId = null và các bộ lọc khác
    const serviceTrigger = screen.getByRole("button", { name: "Dịch vụ" });
    await user.click(serviceTrigger);
    await user.click(screen.getByRole("button", { name: "Chọn tất cả" }));

    expect(screen.getByRole("checkbox", { name: "Sửa điện" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Sửa nước" })).toBeChecked();
    expect(serviceTrigger).toHaveTextContent("2 lựa chọn");
    await waitFor(() => {
      const lastUrl = new URL(
        String(requests.mock.calls.filter(([u]) => new URL(String(u), "http://localhost").pathname === "/api/reviews").at(-1)?.[0]),
        "http://localhost",
      );
      expect(lastUrl.searchParams.getAll("serviceId")).toEqual([]);
      expect(Object.fromEntries(lastUrl.searchParams)).toMatchObject({
        status: "published",
        rating: "5",
        isModerated: "false",
        sortBy: "newest",
      });
    });
    expect(screen.getByText("Đánh giá cũ chưa gán dịch vụ")).toBeVisible();

    // Chuyển từ Chọn tất cả sang bỏ tick 1 dịch vụ cụ thể -> chỉ gửi các ID còn lại (<= 50)
    await user.click(screen.getByRole("checkbox", { name: "Sửa nước" }));
    expect(screen.getByRole("checkbox", { name: "Sửa điện" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Sửa nước" })).not.toBeChecked();
    await waitFor(() => {
      const lastUrl = new URL(
        String(requests.mock.calls.filter(([u]) => new URL(String(u), "http://localhost").pathname === "/api/reviews").at(-1)?.[0]),
        "http://localhost",
      );
      expect(lastUrl.searchParams.getAll("serviceId")).toEqual(["s1"]);
      expect(Object.fromEntries(lastUrl.searchParams)).toMatchObject({
        status: "published",
        rating: "5",
        isModerated: "false",
      });
    });
    await waitFor(() => expect(screen.queryByText("Đánh giá cũ chưa gán dịch vụ")).toBeNull());
    expect(screen.getByText("Thợ đến trễ")).toBeVisible();

    // Bấm Bỏ chọn tất cả -> bỏ tick toàn bộ checkbox, không gửi serviceId và giữ các bộ lọc khác
    await user.click(screen.getByRole("button", { name: "Bỏ chọn tất cả" }));
    expect(screen.getByRole("checkbox", { name: "Sửa điện" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Sửa nước" })).not.toBeChecked();
    expect(serviceTrigger).toHaveTextContent("Tất cả");
    await waitFor(() => {
      const lastUrl = new URL(
        String(requests.mock.calls.filter(([u]) => new URL(String(u), "http://localhost").pathname === "/api/reviews").at(-1)?.[0]),
        "http://localhost",
      );
      expect(lastUrl.searchParams.getAll("serviceId")).toEqual([]);
      expect(Object.fromEntries(lastUrl.searchParams)).toMatchObject({
        status: "published",
        rating: "5",
        isModerated: "false",
      });
    });
    expect(await screen.findByText("Đánh giá cũ chưa gán dịch vụ")).toBeVisible();
    await user.keyboard("{Escape}");

    // Kiểm tra dropdown khác (Số sao) vẫn giữ nguyên hành vi Chọn tất cả gửi danh sách giá trị
    const ratingTrigger = screen.getByRole("button", { name: "Số sao" });
    await user.click(ratingTrigger);
    await user.click(screen.getByRole("button", { name: "Chọn tất cả" }));
    await waitFor(() => {
      const lastUrl = new URL(
        String(requests.mock.calls.filter(([u]) => new URL(String(u), "http://localhost").pathname === "/api/reviews").at(-1)?.[0]),
        "http://localhost",
      );
      expect(lastUrl.searchParams.getAll("rating")).toEqual(["5", "4", "3", "2", "1"]);
    });
  });

  it("xử lý an toàn Chọn tất cả khi có trên 50 dịch vụ và giữ nguyên đánh giá cũ serviceId = null", async () => {
    serviceOptionsOverride = Array.from({ length: 55 }, (_, index) => ({
      id: `s-${String(index + 1).padStart(2, "0")}`,
      name: `Dịch vụ ${index + 1}`,
    }));
    const legacyReview = {
      ...current,
      id: "00000000-0000-4000-8000-000000000003",
      orderId: "order-legacy-55",
      serviceId: null,
      serviceName: null,
      comment: "Đánh giá cũ khi có hơn 50 dịch vụ",
    };
    listRowsOverride = [{ ...current, serviceId: "s-01", serviceName: "Dịch vụ 1" }, legacyReview];

    mount();
    expect(await screen.findByText("Đánh giá cũ khi có hơn 50 dịch vụ")).toBeVisible();
    await choose("Trạng thái", "Công khai");

    const serviceTrigger = screen.getByRole("button", { name: "Dịch vụ" });
    fireEvent.click(serviceTrigger);
    fireEvent.click(await screen.findByRole("button", { name: "Chọn tất cả" }));

    // Toàn bộ 55 checkbox được tick trên UI, không gửi serviceId và giữ đánh giá cũ serviceId = null
    const serviceBoxes = screen.getAllByRole("checkbox");
    expect(serviceTrigger).toHaveTextContent("55 lựa chọn");
    expect(serviceBoxes[0]).toBeChecked();
    expect(serviceBoxes[49]).toBeChecked();
    expect(serviceBoxes[50]).toBeChecked();
    expect(serviceBoxes[54]).toBeChecked();
    expect(screen.getByText(/Danh sách có hơn 50 mục/)).toBeVisible();
    expect(serviceBoxes[0]).toBeDisabled();

    await waitFor(() => {
      const lastUrl = new URL(
        String(requests.mock.calls.filter(([u]) => new URL(String(u), "http://localhost").pathname === "/api/reviews").at(-1)?.[0]),
        "http://localhost",
      );
      expect(lastUrl.searchParams.getAll("serviceId")).toEqual([]);
      expect(lastUrl.searchParams.getAll("status")).toEqual(["published"]);
    });
    expect(screen.getByText("Đánh giá cũ khi có hơn 50 dịch vụ")).toBeVisible();

    // Bấm Bỏ chọn tất cả -> bỏ tick, mở khóa checkbox và giữ nguyên bộ lọc khác
    fireEvent.click(screen.getByRole("button", { name: "Bỏ chọn tất cả" }));
    expect(serviceTrigger).toHaveTextContent("Tất cả");
    expect(serviceBoxes[0]).toBeEnabled();
    expect(serviceBoxes[0]).not.toBeChecked();

    // Chọn từng dịch vụ cụ thể (kể cả dịch vụ #55) -> gửi danh sách <= 50 ID và giữ nguyên bộ lọc status
    fireEvent.click(serviceBoxes[0]);
    fireEvent.click(serviceBoxes[54]);
    await waitFor(() => {
      const lastUrl = new URL(
        String(requests.mock.calls.filter(([u]) => new URL(String(u), "http://localhost").pathname === "/api/reviews").at(-1)?.[0]),
        "http://localhost",
      );
      expect(lastUrl.searchParams.getAll("serviceId")).toEqual(["s-01", "s-55"]);
      expect(lastUrl.searchParams.getAll("status")).toEqual(["published"]);
    });
    await waitFor(() => expect(screen.queryByText("Đánh giá cũ khi có hơn 50 dịch vụ")).toBeNull());
    expect(screen.getByText("Thợ đến trễ")).toBeVisible();
  });

  it("tuân thủ giới hạn tối đa 50 serviceId khi chọn từng dịch vụ và chuyển sang Chọn tất cả an toàn", async () => {
    serviceOptionsOverride = Array.from({ length: 55 }, (_, index) => ({
      id: `s-${String(index + 1).padStart(2, "0")}`,
      name: `Dịch vụ ${index + 1}`,
    }));
    listRowsOverride = [{ ...current, serviceId: "s-01", serviceName: "Dịch vụ 1" }];

    mount();
    expect(await screen.findByText("Thợ đến trễ")).toBeVisible();
    await choose("Trạng thái", "Công khai");

    const serviceTrigger = screen.getByRole("button", { name: "Dịch vụ" });
    fireEvent.click(serviceTrigger);
    await screen.findByRole("button", { name: "Chọn tất cả" });

    const serviceBoxes = screen.getAllByRole("checkbox");
    for (let index = 0; index < 50; index += 1) {
      fireEvent.click(serviceBoxes[index]);
    }
    expect(serviceBoxes[50]).toBeDisabled();
    expect(serviceBoxes[54]).toBeDisabled();

    await waitFor(() => {
      const lastUrl = new URL(
        String(requests.mock.calls.filter(([u]) => new URL(String(u), "http://localhost").pathname === "/api/reviews").at(-1)?.[0]),
        "http://localhost",
      );
      expect(lastUrl.searchParams.getAll("serviceId")).toHaveLength(50);
      expect(lastUrl.searchParams.getAll("status")).toEqual(["published"]);
    });

    // Chuyển từ 50 dịch vụ sang Chọn tất cả -> tick cả 55 trên UI và không gửi serviceId lên API
    fireEvent.click(screen.getByRole("button", { name: "Chọn tất cả" }));
    expect(serviceTrigger).toHaveTextContent("55 lựa chọn");
    expect(serviceBoxes[50]).toBeChecked();
    expect(serviceBoxes[54]).toBeChecked();
    await waitFor(() => {
      const lastUrl = new URL(
        String(requests.mock.calls.filter(([u]) => new URL(String(u), "http://localhost").pathname === "/api/reviews").at(-1)?.[0]),
        "http://localhost",
      );
      expect(lastUrl.searchParams.getAll("serviceId")).toEqual([]);
      expect(lastUrl.searchParams.getAll("status")).toEqual(["published"]);
    });
  }, 15_000);
});
