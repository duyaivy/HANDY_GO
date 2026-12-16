
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as list } from "@/app/api/reviews/route";
import { GET as stats } from "@/app/api/reviews/stats/route";
import { GET as detail } from "@/app/api/reviews/[id]/route";
import { POST as analyze } from "@/app/api/reviews/analyze/route";
import { PATCH as moderate } from "@/app/api/reviews/[id]/moderate/route";

const { getCookie } = vi.hoisted(() => ({ getCookie: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: getCookie }) }));

const fetchMock = vi.fn<typeof fetch>();
const origin = "https://admin.example.test";
const base = "https://gateway.example.test/api/v1/admin/reviews";
const id = "00000000-0000-4000-8000-000000000001";
const context = { params: Promise.resolve({ id }) };

function writeRequest(path: string, method: string, body: string, requestOrigin = origin) {
  return new Request(`${origin}/api/reviews${path}`, {
    method,
    body,
    headers: { "Content-Type": "application/json", origin: requestOrigin },
  });
}

beforeEach(() => {
  getCookie.mockReset().mockReturnValue({ value: "access-token" });
  fetchMock.mockReset().mockImplementation(async () => Response.json({ data: null }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_API_ENDPOINT", "https://gateway.example.test/api/v1/");
  vi.stubEnv("NEXT_PUBLIC_URL", "");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Proxy quản lý đánh giá", () => {
  it("giữ mọi lựa chọn và ID người dùng khi chuyển truy vấn lịch sử", async () => {
    const query = "serviceId=a&serviceId=b&rating=1&rating=4&status=hidden&status=published&customerUserId=c&workerUserId=w";
    await list(new Request(origin + "/api/reviews?" + query));
    const params = new URL(String(fetchMock.mock.calls[0][0])).searchParams;
    for (const key of ["serviceId", "rating", "status", "customerUserId", "workerUserId"]) {
      expect(params.getAll(key)).toEqual(new URLSearchParams(query).getAll(key));
    }
  });

  it("chuyển đúng query danh sách, kể cả false, và giữ meta của Backend", async () => {
    const payload = { statusCode: 200, data: [], meta: { total: 0, page: 2, limit: 10, totalPages: 0 } };
    fetchMock.mockResolvedValueOnce(Response.json(payload));
    const result = await list(new Request(`${origin}/api/reviews?page=2&limit=10&hasMedia=false&search=th%E1%BB%A3&unsupported=1`));
    const upstream = new URL(String(fetchMock.mock.calls[0][0]));
    expect(`${upstream.origin}${upstream.pathname}`).toBe(base);
    expect(Object.fromEntries(upstream.searchParams)).toEqual({ page: "2", limit: "10", search: "thợ", hasMedia: "false" });
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({ Authorization: "Bearer access-token" });
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(await result.json()).toEqual(payload);
  });

  it("định tuyến thống kê, chi tiết, phân tích và kiểm duyệt đúng phương thức", async () => {
    await stats(new Request(`${origin}/api/reviews/stats`));
    await detail(new Request(`${origin}/api/reviews/${id}`), context);
    const analysisBody = { rating: 5, comment: "Đến trễ" };
    await analyze(writeRequest("/analyze", "POST", JSON.stringify(analysisBody)));
    const moderationBody = { status: "flagged", reasonType: "other", moderationNote: "Kiểm tra lại" };
    await moderate(writeRequest(`/${id}/moderate`, "PATCH", JSON.stringify(moderationBody)), context);

    const calls = fetchMock.mock.calls.map(([url, options]) => [String(url), options?.method, options?.body]);
    expect(calls).toEqual([
      [`${base}/stats`, "GET", undefined],
      [`${base}/${id}`, "GET", undefined],
      [`${base}/analyze`, "POST", JSON.stringify(analysisBody)],
      [`${base}/${id}/moderate`, "PATCH", JSON.stringify(moderationBody)],
    ]);
  });

  it("trả 401 khi thiếu phiên và từ chối ghi khác origin hoặc JSON lỗi", async () => {
    getCookie.mockReturnValueOnce(undefined);
    expect((await list(new Request(`${origin}/api/reviews`))).status).toBe(401);
    expect((await moderate(writeRequest(`/${id}/moderate`, "PATCH", "{}", "https://external.test"), context)).status).toBe(403);
    expect((await analyze(writeRequest("/analyze", "POST", "{"))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("chấp nhận origin công khai của Web Admin khi Next.js nhận URL nội bộ", async () => {
    vi.stubEnv("NEXT_PUBLIC_URL", `${origin}/manager`);
    const request = new Request("http://127.0.0.1:3000/api/reviews/analyze", {
      method: "POST",
      headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify({ rating: 5 }),
    });
    expect((await analyze(request)).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([400, 401, 403, 404, 409, 503])("giữ nguyên status %s và body lỗi của Backend", async (status) => {
    const backendError = { statusCode: status, message: ["Chi tiết lỗi"], code: "REVIEW_ERROR" };
    fetchMock.mockResolvedValueOnce(Response.json(backendError, { status }));
    const response = await detail(new Request(`${origin}/api/reviews/${id}`), context);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(backendError);
  });

  it.each([401, 403, 503])("giữ HTTP %s và thay nội dung HTML hoặc rỗng bằng JSON an toàn", async (status) => {
    for (const body of ["<html>internal details</html>", null]) {
      fetchMock.mockResolvedValueOnce(new Response(body, { status }));
      const response = await list(new Request(`${origin}/api/reviews`));
      expect(response.status).toBe(status);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      const payload = await response.json();
      expect(payload.message).toEqual(expect.any(String));
      expect(payload.message).not.toContain("internal details");
    }
  });

  it.each([204, 205, 304])("giữ HTTP %s với body rỗng", async (status) => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status }));
    const response = await list(new Request(`${origin}/api/reviews`));
    expect(response.status).toBe(status);
    expect(await response.text()).toBe("");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("trả 502 cho dữ liệu thành công không phải JSON", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>internal details</html>"));
    const response = await list(new Request(`${origin}/api/reviews`));
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("internal details");
  });

  it("trả 504 khi upstream kiểm duyệt hết thời gian chờ", async () => {
    const timeout = new AbortController();
    const schedule = vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
    fetchMock.mockImplementationOnce(async (_, options) => {
      timeout.abort(new DOMException("Deadline", "TimeoutError"));
      options?.signal?.throwIfAborted();
      throw new Error("Upstream vẫn chưa bị hủy");
    });
    const response = await moderate(writeRequest(`/${id}/moderate`, "PATCH", "{}"), context);
    expect(schedule).toHaveBeenCalledWith(15_000);
    expect(response.status).toBe(504);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("hủy upstream khi client ngắt kết nối và trả 499", async () => {
    const client = new AbortController();
    fetchMock.mockImplementationOnce(async (_, options) => {
      client.abort();
      options?.signal?.throwIfAborted();
      throw new Error("Upstream vẫn chưa bị hủy");
    });
    const response = await list(new Request(`${origin}/api/reviews`, { signal: client.signal }));
    expect(response.status).toBe(499);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).toBe("");
  });

  it("chuyển tiếp header Idempotency-Key khi gửi yêu cầu kiểm duyệt", async () => {
    const request = new Request(`${origin}/api/reviews/${id}/moderate`, {
      method: "PATCH",
      body: JSON.stringify({ status: "flagged", moderationNote: "Kiểm tra" }),
      headers: {
        "Content-Type": "application/json",
        origin,
        "Idempotency-Key": "  idem-review-key-123  ",
      },
    });
    await moderate(request, context);
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      Authorization: "Bearer access-token",
      "Content-Type": "application/json",
      "Idempotency-Key": "idem-review-key-123",
    });
  });
});
