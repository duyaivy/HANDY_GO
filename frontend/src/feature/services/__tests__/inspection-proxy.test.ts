import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as create } from "@/app/api/services/route";
import { PATCH as update } from "@/app/api/services/[id]/route";
import { POST as resolve } from "@/app/api/disputes/[id]/resolve/route";

const { getCookie } = vi.hoisted(() => ({ getCookie: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: getCookie }) }));

const fetchMock = vi.fn<typeof fetch>();
const origin = "https://admin.example.test";
const context = { params: Promise.resolve({ id: "svc-1" }) };
function request(path: string, method: string, data: unknown) {
  return new NextRequest(origin + path, {
    method, body: JSON.stringify(data),
    headers: { "Content-Type": "application/json", origin },
  });
}

beforeEach(() => {
  getCookie.mockReset().mockReturnValue({ value: "access-token" });
  fetchMock.mockReset().mockImplementation(async () => Response.json({ data: {} }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_API_ENDPOINT", "https://gateway.example.test/api/v1");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("HG-111 proxy contracts", () => {
  it("forwards explicit zero and PATCH omission without changing fee", async () => {
    await create(request("/api/services", "POST", { name: "Test", inspectionFee: 0 }));
    await update(request("/api/services/svc-1", "PATCH", { name: "Other" }), context);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ name: "Test", inspectionFee: 0 });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({ name: "Other" });
  });

  it("requires authenticated cookie and propagates Backend permission denial", async () => {
    getCookie.mockReturnValueOnce(undefined);
    expect((await create(request("/api/services", "POST", { inspectionFee: 0 }))).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(Response.json({ message: "Forbidden" }, { status: 403 }));
    expect((await update(request("/api/services/svc-1", "PATCH", { inspectionFee: 50000 }), context)).status).toBe(403);
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({ Authorization: "Bearer access-token" });
  });

  it("forwards inspection outcome exactly and respects Backend forbidden response", async () => {
    const data = { action: "cancel", inspectionDisposition: "no_inspection_fee", resolutionNote: "Đã xác minh" };
    fetchMock.mockResolvedValueOnce(Response.json({ message: "Forbidden" }, { status: 403 }));
    expect((await resolve(request("/api/disputes/svc-1/resolve", "POST", data), context)).status).toBe(403);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual(data);
  });
});
