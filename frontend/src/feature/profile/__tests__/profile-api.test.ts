// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getProfile, PATCH as patchProfile } from "@/app/api/profile/route";
import { GET as getAccount } from "@/app/api/profile/account/route";
import { POST as postAvatar } from "@/app/api/profile/avatar/route";
import { proxyProfileRequest } from "@/app/api/profile/proxy";
import { MAX_AVATAR_SIZE } from "../schema/profile.schema";

const mockCookies = vi.fn();

vi.mock("next/headers", () => ({
  cookies: () => mockCookies(),
}));

function makeCookieStore(values: Record<string, string | undefined>) {
  return {
    get: (name: string) =>
      values[name] !== undefined ? { value: values[name] } : undefined,
  };
}

describe("Profile API proxy, routes, validation & 401 refresh (P3-01, P3-02, P3-04)", () => {
  const originalEnv = { ...process.env };
  const mockFetch = vi.fn();

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.NEXT_PUBLIC_API_ENDPOINT = "https://gateway.handygo.vn/api/v1";
    mockCookies.mockReset();
    mockCookies.mockResolvedValue(makeCookieStore({ accessToken: "admin-jwt" }));
    mockFetch.mockReset();
    vi.stubGlobal("fetch", mockFetch);
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.unstubAllGlobals();
  });

  it("returns 401 when accessToken cookie is missing and 500 when NEXT_PUBLIC_API_ENDPOINT is unset", async () => {
    mockCookies.mockResolvedValueOnce(makeCookieStore({}));
    const unauthRes = await proxyProfileRequest({
      method: "GET",
      backendPath: "users/me",
    });
    expect(unauthRes.status).toBe(401);

    delete process.env.NEXT_PUBLIC_API_ENDPOINT;
    const missingEnvRes = await proxyProfileRequest({
      method: "GET",
      backendPath: "users/me",
    });
    expect(missingEnvRes.status).toBe(500);
  });

  it("handles client abort (499), timeout (504), network error (502), invalid JSON (502), and 204 responses", async () => {
    const controller = new AbortController();
    controller.abort();
    const preAborted = await proxyProfileRequest({
      method: "GET",
      backendPath: "users/me",
      signal: controller.signal,
    });
    expect(preAborted.status).toBe(499);
    expect(mockFetch).not.toHaveBeenCalled();

    const timeoutErr = new Error("timed out");
    timeoutErr.name = "TimeoutError";
    mockFetch.mockRejectedValueOnce(timeoutErr);
    const timeoutRes = await proxyProfileRequest({
      method: "PATCH",
      backendPath: "users/me",
      body: { fullName: "Admin" },
    });
    expect(timeoutRes.status).toBe(504);

    mockFetch.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const gatewayRes = await proxyProfileRequest({
      method: "GET",
      backendPath: "users/me",
    });
    expect(gatewayRes.status).toBe(502);

    mockFetch.mockResolvedValueOnce(new Response("not-json", { status: 200 }));
    const badJsonRes = await proxyProfileRequest({
      method: "GET",
      backendPath: "users/me",
    });
    expect(badJsonRes.status).toBe(502);

    mockFetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const noContentRes = await proxyProfileRequest({
      method: "GET",
      backendPath: "users/me",
    });
    expect(noContentRes.status).toBe(204);
  });

  it("forwards GET /api/profile and /api/profile/account with signal and Authorization header", async () => {
    mockFetch.mockImplementation(
      async () => new Response(JSON.stringify({ data: { id: "u-1" } }), { status: 200 }),
    );

    const profileRes = await getProfile(
      new Request("http://localhost:3000/api/profile"),
    );
    expect(profileRes.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledWith(
      "https://gateway.handygo.vn/api/v1/users/me",
      expect.objectContaining({
        method: "GET",
        signal: expect.any(AbortSignal),
      }),
    );

    const accountRes = await getAccount(
      new Request("http://localhost:3000/api/profile/account"),
    );
    expect(accountRes.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledWith(
      "https://gateway.handygo.vn/api/v1/auth/me",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("validates origin and payload on PATCH /api/profile", async () => {
    const badOrigin = await patchProfile(
      new Request("http://localhost:3000/api/profile", {
        method: "PATCH",
        headers: { origin: "https://evil.example", "content-type": "application/json" },
        body: JSON.stringify({ fullName: "Admin" }),
      }),
    );
    expect(badOrigin.status).toBe(403);

    const badBody = await patchProfile(
      new Request("http://localhost:3000/api/profile", {
        method: "PATCH",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ fullName: "A" }),
      }),
    );
    expect(badBody.status).toBe(400);

    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { fullName: "Nguyễn Văn A" } }), { status: 200 }),
    );
    const validPatch = await patchProfile(
      new Request("http://localhost:3000/api/profile", {
        method: "PATCH",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ fullName: "Nguyễn Văn A" }),
      }),
    );
    expect(validPatch.status).toBe(200);
  });

  it("enforces early size limit before formData() parse and validates MIME/size on POST /api/profile/avatar (P3-02)", async () => {
    const badOrigin = await postAvatar(
      new Request("http://localhost:3000/api/profile/avatar", {
        method: "POST",
        headers: { origin: "https://evil.example" },
      }),
    );
    expect(badOrigin.status).toBe(403);

    // 1. Reject declared Content-Length > limit without invoking request.formData()
    const spyReq = new Request("http://localhost:3000/api/profile/avatar", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "content-length": String(MAX_AVATAR_SIZE + 128 * 1024),
      },
      body: "placeholder",
    });
    const formDataSpy = vi.spyOn(spyReq, "formData");
    const oversizedHeaderRes = await postAvatar(spyReq);
    expect(oversizedHeaderRes.status).toBe(413);
    expect(formDataSpy).not.toHaveBeenCalled();

    // 2. Reject streamed body > limit even without Content-Length header
    const chunkStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_AVATAR_SIZE + 80 * 1024));
        controller.close();
      },
    });
    const streamedReq = new Request("http://localhost:3000/api/profile/avatar", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "content-type": "multipart/form-data; boundary=---test",
      },
      body: chunkStream,
      duplex: "half",
    } as RequestInit);
    const oversizedStreamRes = await postAvatar(streamedReq);
    expect(oversizedStreamRes.status).toBe(413);
    expect(mockFetch).not.toHaveBeenCalled();

    // 3. Invalid MIME rejected with 400
    const badMimeFd = new FormData();
    badMimeFd.append("file", new File(["gifdata"], "avatar.gif", { type: "image/gif" }));
    const badMimeRes = await postAvatar(
      new Request("http://localhost:3000/api/profile/avatar", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
        body: badMimeFd,
      }),
    );
    expect(badMimeRes.status).toBe(400);

    // 4. Valid PNG forwarded upstream
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { avatarUrl: "https://cdn/av.png" } }), {
        status: 200,
      }),
    );
    const validFd = new FormData();
    validFd.append("file", new File(["pngbytes"], "avatar.png", { type: "image/png" }));
    const okRes = await postAvatar(
      new Request("http://localhost:3000/api/profile/avatar", {
        method: "POST",
        headers: { origin: "http://localhost:3000" },
        body: validFd,
      }),
    );
    expect(okRes.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledWith(
      "https://gateway.handygo.vn/api/v1/users/me/avatar",
      expect.objectContaining({ method: "POST" }),
    );
  });
});
