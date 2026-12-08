import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/kyc-cases/route";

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

describe("GET /api/kyc-cases query serialization", () => {
  const originalEnv = { ...process.env };
  const mockFetch = vi.fn();

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.NEXT_PUBLIC_API_ENDPOINT = "https://gateway.handygo.vn/api/v1";
    mockCookies.mockReset();
    mockCookies.mockResolvedValue(makeCookieStore({ accessToken: "admin-jwt" }));
    mockFetch.mockReset();
    mockFetch.mockImplementation(
      async () =>
        new Response(JSON.stringify({ statusCode: 200, data: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", mockFetch);
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.unstubAllGlobals();
  });

  it("preserves repeated status query parameters without dropping values", async () => {
    const req = new Request(
      "http://localhost:3000/api/kyc-cases?status=submitted&status=reviewing&status=rejected&page=2&limit=20&search=Nguyen&sortBy=newest&unknown=ignored",
    );

    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    const [forwardedUrl, init] = mockFetch.mock.calls[0] as [
      string,
      RequestInit,
    ];
    const parsed = new URL(forwardedUrl);
    expect(parsed.pathname).toBe("/api/v1/admin/kyc-cases");
    expect(parsed.searchParams.getAll("status")).toEqual([
      "submitted",
      "reviewing",
      "rejected",
    ]);
    expect(parsed.searchParams.get("page")).toBe("2");
    expect(parsed.searchParams.get("limit")).toBe("20");
    expect(parsed.searchParams.get("search")).toBe("Nguyen");
    expect(parsed.searchParams.get("sortBy")).toBe("newest");
    expect(parsed.searchParams.has("unknown")).toBe(false);
    expect(init.headers).toEqual({
      Accept: "application/json",
      Authorization: "Bearer admin-jwt",
    });
  });

  it("preserves scalar, CSV, and mixed status query parameters while skipping empty values", async () => {
    const scalarRes = await GET(
      new Request("http://localhost:3000/api/kyc-cases?status=reviewing"),
    );
    expect(scalarRes.status).toBe(200);
    expect(
      new URL(mockFetch.mock.calls[0][0] as string).searchParams.getAll("status"),
    ).toEqual(["reviewing"]);

    const csvRes = await GET(
      new Request(
        "http://localhost:3000/api/kyc-cases?status=submitted,reviewing",
      ),
    );
    expect(csvRes.status).toBe(200);
    expect(
      new URL(mockFetch.mock.calls[1][0] as string).searchParams.getAll("status"),
    ).toEqual(["submitted,reviewing"]);

    const mixedRes = await GET(
      new Request(
        "http://localhost:3000/api/kyc-cases?status=submitted,reviewing&status=approved&status=",
      ),
    );
    expect(mixedRes.status).toBe(200);
    expect(
      new URL(mockFetch.mock.calls[2][0] as string).searchParams.getAll("status"),
    ).toEqual(["submitted,reviewing", "approved"]);
  });

  it("returns 401 when accessToken cookie is missing", async () => {
    mockCookies.mockResolvedValue(makeCookieStore({}));
    const res = await GET(
      new Request("http://localhost:3000/api/kyc-cases?status=reviewing"),
    );
    expect(res.status).toBe(401);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
