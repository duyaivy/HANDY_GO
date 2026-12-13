
import { cookies } from "next/headers";

const queryKeys = [
  "page", "limit", "search", "status", "rating", "sentiment",
  "hasMedia", "isEdited", "isModerated", "sortBy",
];

const noStore = { "Cache-Control": "no-store" };
const singleValueFilters = new Set(["status", "rating", "sentiment"]);
const upstreamTimeoutMs = { GET: 10_000, POST: 15_000, PATCH: 15_000 };

export async function proxyReview(
  request: Request,
  method: "GET" | "POST" | "PATCH",
  path = "",
) {
  if (request.signal.aborted) return new Response(null, { status: 499, headers: noStore });
  const incoming = new URL(request.url);
  if (method !== "GET") {
    const origin = request.headers.get("origin");
    // Behind a reverse proxy, Next can expose the internal host in request.url.
    const publicUrl = process.env.NEXT_PUBLIC_URL;
    const publicOrigin = publicUrl && URL.canParse(publicUrl) ? new URL(publicUrl).origin : null;
    if (!origin || origin === "null" || (origin !== incoming.origin && origin !== publicOrigin)) {
      return Response.json({ message: "Origin không hợp lệ" }, { status: 403, headers: noStore });
    }
  }
  const token = (await cookies()).get("accessToken")?.value;
  if (!token) {
    return Response.json({ message: "Bạn chưa đăng nhập" }, { status: 401, headers: noStore });
  }
  const endpoint = process.env.NEXT_PUBLIC_API_ENDPOINT;
  if (!endpoint) {
    return Response.json({ message: "Chưa cấu hình Backend API" }, { status: 500, headers: noStore });
  }

  let body: string | undefined;
  if (method !== "GET") {
    try {
      body = JSON.stringify(await request.json());
    } catch {
      return Response.json({ message: "Dữ liệu gửi lên không hợp lệ" }, { status: 400, headers: noStore });
    }
  }

  const timeout = AbortSignal.timeout(upstreamTimeoutMs[method]);
  const signal = AbortSignal.any([request.signal, timeout]);
  try {
    const url = new URL(`${endpoint.replace(/\/+$/, "")}/admin/reviews${path}`);
    if (!path) {
      for (const key of queryKeys) {
        if (singleValueFilters.has(key)) {
          const values = incoming.searchParams.getAll(key).filter(Boolean);
          if (values.length === 1 && !values[0].includes(",")) {
            url.searchParams.set(key, values[0]);
          }
          continue;
        }
        const value = incoming.searchParams.get(key);
        if (value !== null) url.searchParams.set(key, value);
      }
    }
    const result = await fetch(url, {
      method,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body,
      cache: "no-store",
      signal,
    });
    if ([204, 205, 304].includes(result.status)) {
      return new Response(null, { status: result.status, headers: noStore });
    }

    const raw = await result.text();
    try {
      const payload: unknown = JSON.parse(raw);
      if (payload !== null && typeof payload === "object") {
        return Response.json(payload, { status: result.status, headers: noStore });
      }
    } catch {
      // Empty or non-JSON responses use a safe message below.
    }
    return Response.json(
      { message: result.ok ? "Backend trả về dữ liệu đánh giá không hợp lệ" : "Backend không trả về nội dung lỗi đánh giá" },
      { status: result.ok ? 502 : result.status, headers: noStore },
    );
  } catch (error) {
    if (signal.aborted) {
      if (timeout.aborted && signal.reason === timeout.reason) {
        return Response.json({ message: "Backend đánh giá phản hồi quá thời gian cho phép" }, { status: 504, headers: noStore });
      }
      return new Response(null, { status: 499, headers: noStore });
    }
    console.error("[reviews proxy]", error);
    return Response.json({ message: "Không thể tải dữ liệu từ Backend đánh giá" }, { status: 502, headers: noStore });
  }
}

export function reviewPath(id: string) {
  // Reject dot segments before building the upstream URL. The controller validates UUID v4.
  return id === "." || id === ".." ? "/invalid-id" : `/${encodeURIComponent(id)}`;
}
