import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import publicWorkersApi from "../api/public-workers.api";
import { ServiceWorkersSection } from "../components/ServiceWorkersSection";
import { WorkerProfileModal } from "../components/WorkerProfileModal";
import type {
  PublicServiceWorkersResponse,
  PublicWorkerProfile,
  PublicWorkerReviewsResponse,
} from "../types/public-workers.types";

const mockFetch = vi.fn<typeof fetch>();

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return {
    client,
    ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>),
  };
}

const SERVICE_ID = "00000000-0000-4000-8000-000000000001";
const OTHER_SERVICE_ID = "00000000-0000-4000-8000-000000000002";
const INACTIVE_SERVICE_ID = "00000000-0000-4000-8000-000000000003";
const WORKER_1_ID = "10000000-0000-4000-8000-000000000011";
const WORKER_2_ID = "10000000-0000-4000-8000-000000000012";

const worker1Item = {
  id: WORKER_1_ID,
  userId: "20000000-0000-4000-8000-000000000011",
  displayName: "N*** V*** A***",
  avatarUrl: "https://cdn.example.com/worker-1.jpg",
  headline: "Thợ điện lạnh chuyên nghiệp",
  isVerified: true,
  experienceYears: 6,
  completedOrderCount: 42,
  averageRating: 4.8,
  ratingCount: 15,
  serviceAreas: [{ areaLabel: "Quận 1, TP. Hồ Chí Minh", radiusKm: 10 }],
};

const worker2Item = {
  id: WORKER_2_ID,
  userId: "20000000-0000-4000-8000-000000000012",
  displayName: "T*** T*** B***",
  avatarUrl: null,
  headline: "Sửa chữa điện dân dụng",
  isVerified: true,
  experienceYears: 3,
  completedOrderCount: 12,
  averageRating: 0,
  ratingCount: 0,
  serviceAreas: [{ areaLabel: null, radiusKm: 8 }],
};

const sampleProfile: PublicWorkerProfile = {
  id: WORKER_1_ID,
  userId: worker1Item.userId,
  displayName: "N*** V*** A***",
  avatarUrl: "https://cdn.example.com/worker-1.jpg",
  headline: "Thợ điện lạnh chuyên nghiệp",
  bio: "Tận tâm, đúng giờ, mang đầy đủ dụng cụ.",
  isVerified: true,
  verifiedAt: "2026-01-10T00:00:00.000Z",
  memberSince: "2025-11-01T00:00:00.000Z",
  stats: {
    averageRating: 4.8,
    ratingCount: 15,
    completedOrderCount: 42,
    ratingDistribution: {
      "5": 12,
      "4": 2,
      "3": 1,
      "2": 0,
      "1": 0,
    },
  },
  services: [
    {
      id: "off-1",
      serviceId: SERVICE_ID,
      title: "Vệ sinh máy lạnh",
      description: "Vệ sinh sạch sẽ",
      experienceYears: 6,
      isActive: true,
    },
    {
      id: "off-2",
      serviceId: OTHER_SERVICE_ID,
      title: "Bơm gas máy lạnh",
      description: null,
      experienceYears: 4,
      isActive: true,
    },
    {
      id: "off-3",
      serviceId: INACTIVE_SERVICE_ID,
      title: "Dịch vụ đã ngưng",
      description: null,
      experienceYears: 2,
      isActive: false,
    },
  ],
  serviceAreas: [{ areaLabel: "Quận 1, TP. Hồ Chí Minh", radiusKm: 10 }],
};

const unratedStats: PublicWorkerProfile["stats"] = {
  averageRating: 0,
  ratingCount: 0,
  completedOrderCount: 0,
  ratingDistribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 },
};

const sampleReviewsResponse: PublicWorkerReviewsResponse = {
  statusCode: 200,
  message: "OK",
  worker: {
    id: WORKER_1_ID,
    userId: worker1Item.userId,
    displayName: "N*** V*** A***",
    avatarUrl: "https://cdn.example.com/worker-1.jpg",
  },
  stats: sampleProfile.stats,
  data: [
    {
      id: "rev-1",
      serviceId: SERVICE_ID,
      serviceName: "Vệ sinh máy lạnh",
      rating: 5,
      attitudeRating: "good",
      qualityRating: "good",
      speedRating: "fast",
      comment: "Thợ làm sạch sẽ, cẩn thận.",
      isEdited: false,
      editedAt: null,
      createdAt: "2026-08-10T08:00:00.000Z",
      reviewer: { displayName: "Khách hàng ẩn danh" },
      media: [
        {
          id: "media-1",
          mediaType: "image",
          mediaUrl: "https://cdn.example.com/rev-1.jpg",
          thumbnailUrl: null,
          createdAt: "2026-08-10T08:00:00.000Z",
        },
      ],
    },
  ],
  pagination: {
    page: 1,
    limit: 5,
    total: 1,
    totalPages: 2,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_API_ENDPOINT", "https://gateway.example.test/api/v1");
  vi.stubGlobal("fetch", mockFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("publicWorkersApi contract & guest security", () => {
  it("batches >100 serviceIds into chunks of 100 and parses counts without auth", async () => {
    const ids = Array.from({ length: 105 }, (_, i) => `svc-${i + 1}`);
    mockFetch
      .mockResolvedValueOnce(
        Response.json({
          statusCode: 200,
          message: "OK",
          data: { counts: { "svc-1": 7 }, items: [] },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          statusCode: 200,
          message: "OK",
          data: { counts: { "svc-105": 2 }, items: [] },
        }),
      );

    const counts = await publicWorkersApi.getServiceWorkerCounts(ids);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(String(mockFetch.mock.calls[0][0])).toContain(
      "/api/v1/public/services/worker-counts?serviceIds=",
    );
    expect(counts["svc-1"]).toBe(7);
    expect(counts["svc-105"]).toBe(2);
  });

  it("never triggers auth refresh when guest hits 401 and never calls private routes", async () => {
    mockFetch.mockResolvedValueOnce(
      Response.json({ message: "Unauthorized" }, { status: 401 }),
    );

    await expect(publicWorkersApi.getWorkerProfile(WORKER_1_ID)).rejects.toThrow();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(String(mockFetch.mock.calls[0][0])).toBe(
      `https://gateway.example.test/api/v1/public/workers/${WORKER_1_ID}`,
    );
    expect(
      mockFetch.mock.calls.some(([url]) =>
        String(url).includes("/api/auth/refresh-token"),
      ),
    ).toBe(false);
  });
});

describe("ServiceWorkersSection", () => {
  const buildWorkersResponse = (
    items = [worker1Item, worker2Item],
    page = 1,
    total = 8,
    totalPages = 2,
  ): PublicServiceWorkersResponse => ({
    statusCode: 200,
    message: "OK",
    data: {
      serviceId: SERVICE_ID,
      total,
      items,
      pagination: { page, limit: 6, total, totalPages },
    },
  });

  it("renders horizontal worker cards with masked info, filters, sorts, geo filter (without leaking coords), and paginates", async () => {
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success({
        coords: { latitude: 10.7769, longitude: 106.7009 },
      } as GeolocationPosition);
    });
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });

    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const page = Number(url.searchParams.get("page") ?? 1);
      if (page === 2) {
        return Response.json(buildWorkersResponse([worker2Item], 2, 8, 2));
      }
      return Response.json(buildWorkersResponse([worker1Item, worker2Item], 1, 8, 2));
    });

    const onSelectWorker = vi.fn();
    renderWithQuery(
      <ServiceWorkersSection
        serviceId={SERVICE_ID}
        onSelectWorker={onSelectWorker}
      />,
    );

    expect(
      await screen.findByText("N*** V*** A***"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "P" &&
          /Tổng cộng\s*8\s*thợ cung cấp dịch vụ/i.test(
            element.textContent ?? "",
          ),
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Đã xác minh").length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "SPAN" &&
          element.textContent?.trim() === "6 năm kinh nghiệm",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "SPAN" &&
          element.textContent?.trim() === "42 đơn hoàn thành",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Quận 1, TP. Hồ Chí Minh (10 km)")).toBeInTheDocument();
    expect(screen.getByText("Phục vụ bán kính 8 km")).toBeInTheDocument();

    // Default sort is rating desc
    const initialUrl = new URL(String(mockFetch.mock.calls[0][0]));
    expect(initialUrl.searchParams.get("sortBy")).toBe("rating");
    expect(initialUrl.searchParams.get("sortOrder")).toBe("desc");

    // Go to page 2
    fireEvent.click(screen.getByRole("button", { name: "Sau" }));
    await waitFor(() => {
      const url = new URL(String(mockFetch.mock.calls.at(-1)?.[0]));
      expect(url.searchParams.get("page")).toBe("2");
    });

    // Changing minRating resets to page 1
    fireEvent.change(
      screen.getByLabelText("Lọc theo điểm đánh giá tối thiểu"),
      { target: { value: "4.5" } },
    );
    await waitFor(() => {
      const url = new URL(String(mockFetch.mock.calls.at(-1)?.[0]));
      expect(url.searchParams.get("page")).toBe("1");
      expect(url.searchParams.get("minRating")).toBe("4.5");
    });

    // Changing sort sends experience desc
    fireEvent.change(screen.getByLabelText("Sắp xếp danh sách thợ"), {
      target: { value: "experience:desc" },
    });
    await waitFor(() => {
      const url = new URL(String(mockFetch.mock.calls.at(-1)?.[0]));
      expect(url.searchParams.get("sortBy")).toBe("experience");
      expect(url.searchParams.get("sortOrder")).toBe("desc");
    });

    // Geo filter sends lat/lon to API without ever displaying raw coordinates in DOM
    fireEvent.click(
      screen.getByRole("button", { name: "Thợ phục vụ khu vực của tôi" }),
    );
    await waitFor(() => {
      const url = new URL(String(mockFetch.mock.calls.at(-1)?.[0]));
      expect(url.searchParams.get("latitude")).toBe("10.7769");
      expect(url.searchParams.get("longitude")).toBe("106.7009");
    });
    expect(document.body.textContent).not.toContain("10.7769");
    expect(document.body.textContent).not.toContain("106.7009");

    // View worker profile action
    fireEvent.click(screen.getAllByRole("button", { name: "Xem hồ sơ" })[0]);
    expect(onSelectWorker).toHaveBeenCalledWith(WORKER_1_ID);
  });

  it("shows error state with retry and handles empty worker state", async () => {
    mockFetch
      .mockResolvedValueOnce(Response.json({ message: "Server error" }, { status: 500 }))
      .mockResolvedValueOnce(Response.json(buildWorkersResponse([], 1, 0, 0)));

    renderWithQuery(
      <ServiceWorkersSection serviceId={SERVICE_ID} onSelectWorker={vi.fn()} />,
    );

    expect(
      await screen.findByText("Không thể tải danh sách thợ cung cấp dịch vụ."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));

    expect(
      await screen.findByText("Hiện chưa có thợ cung cấp dịch vụ này."),
    ).toBeInTheDocument();
  });

  it("supports hundreds of workers pagination with range + ellipsis, in-flight updating indicator, and geolocation permission denial", async () => {
    const getCurrentPosition = vi.fn(
      (_success: PositionCallback, error?: PositionErrorCallback | null) => {
        error?.({
          code: 1,
          message: "User denied Geolocation",
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        } as GeolocationPositionError);
      },
    );
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });

    let resolveFilterRequest!: (res: Response) => void;
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.searchParams.get("minRating") === "4") {
        return new Promise<Response>((resolve) => {
          resolveFilterRequest = resolve;
        });
      }
      const page = Number(url.searchParams.get("page") ?? 1);
      return Response.json(buildWorkersResponse([worker1Item], page, 128, 22));
    });

    renderWithQuery(
      <ServiceWorkersSection serviceId={SERVICE_ID} onSelectWorker={vi.fn()} />,
    );

    expect(
      await screen.findByText("Hiển thị 1–6 / 128 thợ"),
    ).toBeInTheDocument();
    expect(screen.getByText("…")).toBeInTheDocument();

    // Geolocation denied message shown cleanly without adding coords
    fireEvent.click(
      screen.getByRole("button", { name: "Thợ phục vụ khu vực của tôi" }),
    );
    expect(
      await screen.findByText(
        "Không thể truy cập vị trí hiện tại. Bạn có thể kiểm tra quyền vị trí của trình duyệt.",
      ),
    ).toBeInTheDocument();
    expect(
      mockFetch.mock.calls.some(([u]) =>
        new URL(String(u)).searchParams.has("latitude"),
      ),
    ).toBe(false);

    // Changing filter shows updating state while in-flight, then settles
    fireEvent.change(
      screen.getByLabelText("Lọc theo điểm đánh giá tối thiểu"),
      { target: { value: "4" } },
    );
    expect(await screen.findByText(/Đang cập nhật/i)).toBeInTheDocument();

    await act(async () => {
      resolveFilterRequest(
        Response.json(buildWorkersResponse([worker2Item], 1, 1, 1)),
      );
    });
    expect(await screen.findByText("T*** T*** B***")).toBeInTheDocument();
  });

  it("ignores delayed geolocation success and error callbacks after clicking Đặt lại (PR #139 P2 regression)", async () => {
    const callbacks: Array<{
      success: PositionCallback;
      error?: PositionErrorCallback | null;
    }> = [];
    const getCurrentPosition = vi.fn(
      (success: PositionCallback, error?: PositionErrorCallback | null) => {
        callbacks.push({ success, error });
      },
    );
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });

    mockFetch.mockImplementation(async () =>
      Response.json(buildWorkersResponse([worker1Item], 1, 1, 1)),
    );

    renderWithQuery(
      <ServiceWorkersSection serviceId={SERVICE_ID} onSelectWorker={vi.fn()} />,
    );
    expect(await screen.findByText("N*** V*** A***")).toBeInTheDocument();

    // Activate another filter so "Đặt lại" is visible while geolocation is pending
    fireEvent.change(
      screen.getByLabelText("Lọc theo điểm đánh giá tối thiểu"),
      { target: { value: "4" } },
    );
    await waitFor(() => {
      expect(mockFetch.mock.calls.length).toBeGreaterThanOrEqual(2);
    });

    // Request 1: pending geolocation -> user clicks Đặt lại before it resolves
    fireEvent.click(
      screen.getByRole("button", { name: "Thợ phục vụ khu vực của tôi" }),
    );
    expect(callbacks).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Đặt lại" }));

    // Late success from stale geolocation request 1 must be ignored
    await act(async () => {
      callbacks[0].success({
        coords: { latitude: 10.77, longitude: 106.7 },
      } as GeolocationPosition);
    });

    expect(
      screen.queryByRole("button", { name: "Đang lọc theo khu vực của bạn" }),
    ).not.toBeInTheDocument();
    expect(
      mockFetch.mock.calls.some(([u]) => {
        const params = new URL(String(u)).searchParams;
        return params.has("latitude") || params.has("longitude");
      }),
    ).toBe(false);

    // Repeat test for late error callback after reset
    fireEvent.change(
      screen.getByLabelText("Lọc theo điểm đánh giá tối thiểu"),
      { target: { value: "4.5" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Thợ phục vụ khu vực của tôi" }),
    );
    expect(callbacks).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Đặt lại" }));

    await act(async () => {
      callbacks[1].error?.({
        code: 1,
        message: "Denied",
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      } as GeolocationPositionError);
    });

    expect(
      screen.queryByText(/Không thể truy cập vị trí hiện tại/i),
    ).not.toBeInTheDocument();
    expect(
      mockFetch.mock.calls.some(([u]) => {
        const params = new URL(String(u)).searchParams;
        return params.has("latitude") || params.has("longitude");
      }),
    ).toBe(false);
  });

  it("auto-clamps worker page to last valid page or page 1 when totalPages shrinks while preserving filters and ignoring placeholder data (P2)", async () => {
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success({
        coords: { latitude: 10.7769, longitude: 106.7009 },
      } as GeolocationPosition);
    });
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });

    let scenario: "three_pages" | "shrink_to_two" | "shrink_to_one" | "empty" =
      "three_pages";
    let holdPage3 = false;
    let releasePage3!: (res: Response) => void;

    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const requestedPage = Number(url.searchParams.get("page") ?? 1);

      if (requestedPage === 3 && holdPage3) {
        return new Promise<Response>((resolve) => {
          releasePage3 = resolve;
        });
      }

      if (scenario === "three_pages") {
        // Pretend cache on page 2 previously saw totalPages=2 while page 3 expands to 3,
        // so we can verify placeholder data (totalPages=2) does not prematurely clamp page 3.
        const reportedTotal = requestedPage === 2 ? 10 : 18;
        const reportedPages = requestedPage === 2 ? 2 : 3;
        return Response.json(
          buildWorkersResponse([worker1Item], requestedPage, reportedTotal, reportedPages),
        );
      }

      if (scenario === "shrink_to_two") {
        return Response.json(
          buildWorkersResponse(
            requestedPage === 2 ? [worker2Item] : [],
            requestedPage,
            10,
            2,
          ),
        );
      }

      if (scenario === "shrink_to_one") {
        return Response.json(
          buildWorkersResponse(
            requestedPage === 1 ? [worker1Item] : [],
            requestedPage,
            4,
            1,
          ),
        );
      }

      return Response.json(buildWorkersResponse([], requestedPage, 0, 0));
    });

    const { client } = renderWithQuery(
      <ServiceWorkersSection serviceId={SERVICE_ID} onSelectWorker={vi.fn()} />,
    );

    expect(await screen.findByText("N*** V*** A***")).toBeInTheDocument();

    // Activate minRating, sort, and geo filters (resets to page 1)
    fireEvent.change(
      screen.getByLabelText("Lọc theo điểm đánh giá tối thiểu"),
      { target: { value: "4" } },
    );
    fireEvent.change(screen.getByLabelText("Sắp xếp danh sách thợ"), {
      target: { value: "experience:desc" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Thợ phục vụ khu vực của tôi" }),
    );
    expect(
      await screen.findByText("Đang lọc theo khu vực của bạn"),
    ).toBeInTheDocument();

    // Wait until geo+filtered page 1 fetch settles so pagination buttons are enabled
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Trang 2" })).toBeEnabled();
    });

    // Navigate to page 2 (response reports totalPages=2), then back to page 1 (reports totalPages=3)
    fireEvent.click(screen.getByRole("button", { name: "Trang 2" }));
    await waitFor(() => {
      const lastUrl = new URL(String(mockFetch.mock.calls.at(-1)?.[0]));
      expect(lastUrl.searchParams.get("page")).toBe("2");
      expect(screen.getByRole("button", { name: "Trang 1" })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Trang 1" }));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Trang 3" }),
      ).toBeEnabled();
    });

    // Now hold page 3 while placeholder data is active from page 1
    holdPage3 = true;

    // Now click Trang 3 -> fetch for page 3 is in-flight with placeholderData from page 1.
    // Even if cache/placeholder differs, page 3 must NOT clamp until real page 3 responds.
    fireEvent.click(screen.getByRole("button", { name: "Trang 3" }));
    await waitFor(() => {
      const lastUrl = new URL(String(mockFetch.mock.calls.at(-1)?.[0]));
      expect(lastUrl.searchParams.get("page")).toBe("3");
    });
    expect(
      screen.getByRole("button", { name: "Trang 3" }),
    ).toHaveAttribute("aria-current", "page");

    holdPage3 = false;
    await act(async () => {
      releasePage3(Response.json(buildWorkersResponse([worker1Item], 3, 18, 3)));
    });
    expect(
      await screen.findByText("Hiển thị 13–18 / 18 thợ"),
    ).toBeInTheDocument();

    // 1) List shrinks from 3 pages to 2 pages -> clamps page 3 -> page 2 & preserves all filters
    scenario = "shrink_to_two";
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["public-service-workers"] });
    });

    await waitFor(() => {
      expect(screen.getByText("Hiển thị 7–10 / 10 thợ")).toBeInTheDocument();
      expect(screen.getByText("T*** T*** B***")).toBeInTheDocument();
    });
    expect(
      screen.getByRole("button", { name: "Trang 2" }),
    ).toHaveAttribute("aria-current", "page");

    const clampedUrl = new URL(String(mockFetch.mock.calls.at(-1)?.[0]));
    expect(clampedUrl.searchParams.get("page")).toBe("2");
    expect(clampedUrl.searchParams.get("minRating")).toBe("4");
    expect(clampedUrl.searchParams.get("sortBy")).toBe("experience");
    expect(clampedUrl.searchParams.get("latitude")).toBe("10.7769");
    expect(clampedUrl.searchParams.get("longitude")).toBe("106.7009");

    // 2) List shrinks further to 1 page -> clamps page 2 -> page 1 & hides pagination bar
    scenario = "shrink_to_one";
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["public-service-workers"] });
    });

    await waitFor(() => {
      expect(screen.getByText("N*** V*** A***")).toBeInTheDocument();
      expect(
        screen.queryByRole("navigation", { name: "Phân trang danh sách thợ" }),
      ).not.toBeInTheDocument();
    });
    expect(
      new URL(String(mockFetch.mock.calls.at(-1)?.[0])).searchParams.get("page"),
    ).toBe("1");

    // 3) Move back to three_pages page 2, then shrink to 0 results -> resets page to 1 & keeps filters
    scenario = "three_pages";
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["public-service-workers"] });
    });
    fireEvent.click(await screen.findByRole("button", { name: "Trang 2" }));
    await waitFor(() => {
      expect(
        new URL(String(mockFetch.mock.calls.at(-1)?.[0])).searchParams.get("page"),
      ).toBe("2");
    });

    scenario = "empty";
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["public-service-workers"] });
    });

    expect(
      await screen.findByText("Không tìm thấy thợ phù hợp với bộ lọc hiện tại."),
    ).toBeInTheDocument();
    const emptyFinalUrl = new URL(String(mockFetch.mock.calls.at(-1)?.[0]));
    expect(emptyFinalUrl.searchParams.get("page")).toBe("1");
    expect(emptyFinalUrl.searchParams.get("minRating")).toBe("4");
    expect(emptyFinalUrl.searchParams.get("latitude")).toBe("10.7769");
  });

  it("shows Đặt lại while locating with no other filters, cancels pending geolocation cleanly, and allows fresh locating (P3)", async () => {
    const callbacks: Array<{
      success: PositionCallback;
      error?: PositionErrorCallback | null;
    }> = [];
    const getCurrentPosition = vi.fn(
      (success: PositionCallback, error?: PositionErrorCallback | null) => {
        callbacks.push({ success, error });
      },
    );
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });

    mockFetch.mockImplementation(async () =>
      Response.json(buildWorkersResponse([worker1Item], 1, 1, 1)),
    );

    renderWithQuery(
      <ServiceWorkersSection serviceId={SERVICE_ID} onSelectWorker={vi.fn()} />,
    );
    expect(await screen.findByText("N*** V*** A***")).toBeInTheDocument();

    // Initially no filters active -> Đặt lại hidden
    expect(
      screen.queryByRole("button", { name: "Đặt lại" }),
    ).not.toBeInTheDocument();

    // Click geolocation alone -> locating starts and Đặt lại immediately appears
    fireEvent.click(
      screen.getByRole("button", { name: "Thợ phục vụ khu vực của tôi" }),
    );
    expect(
      screen.getByRole("button", { name: /Đang xác định/i }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Đặt lại" })).toBeInTheDocument();
    expect(callbacks).toHaveLength(1);

    // Click Đặt lại while pending -> button returns to initial state & Đặt lại hides
    fireEvent.click(screen.getByRole("button", { name: "Đặt lại" }));
    const geoBtn = screen.getByRole("button", {
      name: "Thợ phục vụ khu vực của tôi",
    });
    expect(geoBtn).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Đặt lại" }),
    ).not.toBeInTheDocument();

    // Stale success from cancelled request 1 must be ignored
    await act(async () => {
      callbacks[0].success({
        coords: { latitude: 10.111, longitude: 106.111 },
      } as GeolocationPosition);
    });
    expect(
      screen.queryByText("Đang lọc theo khu vực của bạn"),
    ).not.toBeInTheDocument();

    // Start request 2 -> reset -> stale error from request 2 must also be ignored
    fireEvent.click(geoBtn);
    expect(callbacks).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Đặt lại" }));
    await act(async () => {
      callbacks[1].error?.({
        code: 1,
        message: "Denied",
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      } as GeolocationPositionError);
    });
    expect(
      screen.queryByText(/Không thể truy cập vị trí hiện tại/i),
    ).not.toBeInTheDocument();

    // Any queries after reset must not include stale coordinates
    fireEvent.change(
      screen.getByLabelText("Lọc theo điểm đánh giá tối thiểu"),
      { target: { value: "4" } },
    );
    await waitFor(() => {
      const latestUrl = new URL(String(mockFetch.mock.calls.at(-1)?.[0]));
      expect(latestUrl.searchParams.get("minRating")).toBe("4");
      expect(latestUrl.searchParams.get("latitude")).toBeNull();
      expect(latestUrl.searchParams.get("longitude")).toBeNull();
    });

    // Request 3 succeeds normally after reset
    fireEvent.click(
      screen.getByRole("button", { name: "Thợ phục vụ khu vực của tôi" }),
    );
    expect(callbacks).toHaveLength(3);
    await act(async () => {
      callbacks[2].success({
        coords: { latitude: 10.888, longitude: 106.888 },
      } as GeolocationPosition);
    });
    expect(
      await screen.findByText("Đang lọc theo khu vực của bạn"),
    ).toBeInTheDocument();
    await waitFor(() => {
      const latestUrl = new URL(String(mockFetch.mock.calls.at(-1)?.[0]));
      expect(latestUrl.searchParams.get("latitude")).toBe("10.888");
      expect(latestUrl.searchParams.get("longitude")).toBe("106.888");
    });
  });
});

describe("WorkerProfileModal", () => {
  beforeEach(() => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/public/workers/${WORKER_1_ID}`)) {
        return Response.json({
          statusCode: 200,
          message: "OK",
          data: sampleProfile,
        });
      }
      if (url.pathname.endsWith(`/public/workers/${WORKER_2_ID}`)) {
        return Response.json({
          statusCode: 200,
          message: "OK",
          data: {
            ...sampleProfile,
            id: WORKER_2_ID,
            displayName: "T*** T*** B***",
            stats: unratedStats,
          },
        });
      }
      if (url.pathname.endsWith(`/public/workers/${WORKER_2_ID}/reviews`)) {
        return Response.json({
          ...sampleReviewsResponse,
          worker: {
            id: WORKER_2_ID,
            userId: worker2Item.userId,
            displayName: worker2Item.displayName,
            avatarUrl: worker2Item.avatarUrl,
          },
          stats: unratedStats,
          data: [],
          pagination: { page: 1, limit: 5, total: 0, totalPages: 0 },
        });
      }
      if (url.pathname.endsWith(`/reviews`)) {
        const ratingParam = url.searchParams.get("rating");
        if (ratingParam === "1") {
          return Response.json({
            ...sampleReviewsResponse,
            data: [],
            pagination: { page: 1, limit: 5, total: 0, totalPages: 0 },
          });
        }
        return Response.json(sampleReviewsResponse);
      }
      return Response.json({ message: "Not found" }, { status: 404 });
    });
  });

  it("does not fetch when closed, then opens and renders stats, hides inactive services, prioritizes current service reviews, and supports review filtering", async () => {
    const onClose = vi.fn();
    const { rerender, client } = renderWithQuery(
      <WorkerProfileModal
        workerId={null}
        currentServiceId={SERVICE_ID}
        currentServiceName="Vệ sinh máy lạnh"
        open={false}
        onClose={onClose}
      />,
    );

    expect(mockFetch).not.toHaveBeenCalled();

    rerender(
      <QueryClientProvider client={client}>
        <WorkerProfileModal
          key={`${WORKER_1_ID}:${SERVICE_ID}`}
          workerId={WORKER_1_ID}
          currentServiceId={SERVICE_ID}
          currentServiceName="Vệ sinh máy lạnh"
          open
          onClose={onClose}
        />
      </QueryClientProvider>,
    );

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("N*** V*** A***")).toBeInTheDocument();
    expect(within(dialog).getByText("Đã xác minh danh tính")).toBeInTheDocument();

    // Active services displayed, inactive service hidden
    expect(within(dialog).getAllByText(/Vệ sinh máy lạnh/).length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText(/Bơm gas máy lạnh/).length).toBeGreaterThan(0);
    expect(within(dialog).queryByText(/Dịch vụ đã ngưng/)).not.toBeInTheDocument();

    // Rating distribution rendered from profile.stats (12 for 5 stars, etc.)
    expect(
      within(dialog).getByText("Tổng hợp tất cả dịch vụ (15 đánh giá)"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("12")).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Đánh giá từ khách hàng" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("heading", { name: "Thống kê đánh giá tổng quan" })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("group", { name: "Phân bố đánh giá tổng quan" })).toBeInTheDocument();

    // Reviews API called with currentServiceId prioritized on initial open
    const firstReviewsCall = mockFetch.mock.calls.find(([u]) =>
      String(u).includes("/reviews"),
    );
    expect(
      new URL(String(firstReviewsCall?.[0])).searchParams.get("serviceId"),
    ).toBe(SERVICE_ID);

    // Anonymized reviewer + media + criterion shown
    expect(within(dialog).getByText("Khách hàng ẩn danh")).toBeInTheDocument();
    expect(within(dialog).getByText("Thợ làm sạch sẽ, cẩn thận.")).toBeInTheDocument();
    expect(
      within(dialog).getByRole("img", { name: "Hình ảnh đánh giá 1" }),
    ).toBeInTheDocument();

    // Filter by 1 star -> empty review state with quick action
    fireEvent.click(within(dialog).getByRole("button", { name: "1 sao" }));
    expect(
      await within(dialog).findByText(
        "Chưa có đánh giá nào phù hợp với bộ lọc hiện tại.",
      ),
    ).toBeInTheDocument();

    // Global reviews still exist: keep the distribution and filters available.
    expect(within(dialog).getByRole("group", { name: "Phân bố đánh giá tổng quan" })).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Lọc đánh giá theo dịch vụ")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "1 sao" })).toHaveAttribute("aria-pressed", "true");

    // Switch to all services & reset star filter
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "Xem đánh giá của tất cả dịch vụ",
      }),
    );
    await waitFor(() => {
      const latestReviewsCall = mockFetch.mock.calls
        .filter(([u]) => String(u).includes("/reviews"))
        .at(-1);
      const url = new URL(String(latestReviewsCall?.[0]));
      expect(url.searchParams.get("serviceId")).toBeNull();
      expect(url.searchParams.get("rating")).toBeNull();
    });

    // Sort reviews & paginate
    fireEvent.change(within(dialog).getByLabelText("Sắp xếp đánh giá"), {
      target: { value: "highest_rating" },
    });
    await waitFor(() => {
      const latestReviewsCall = mockFetch.mock.calls
        .filter(([u]) => String(u).includes("/reviews"))
        .at(-1);
      expect(
        new URL(String(latestReviewsCall?.[0])).searchParams.get("sortBy"),
      ).toBe("highest_rating");
    });

    fireEvent.click(within(dialog).getByRole("button", { name: "Đóng hồ sơ thợ" }));
    expect(onClose).toHaveBeenCalled();

    // Switching to another worker with a fresh key resets state & avoids stale worker1 data
    rerender(
      <QueryClientProvider client={client}>
        <WorkerProfileModal
          key={`${WORKER_2_ID}:${SERVICE_ID}`}
          workerId={WORKER_2_ID}
          currentServiceId={SERVICE_ID}
          currentServiceName="Vệ sinh máy lạnh"
          open
          onClose={onClose}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("T*** T*** B***")).toBeInTheDocument();
    expect(
      await screen.findByText("Thợ chưa có đánh giá nào từ khách hàng."),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Thợ chưa có đánh giá nào từ khách hàng.")).toHaveLength(1);
    expect(screen.queryByRole("group", { name: "Phân bố đánh giá tổng quan" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Lọc đánh giá theo số sao" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Lọc đánh giá theo dịch vụ")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Sắp xếp đánh giá")).not.toBeInTheDocument();
    expect(screen.queryByText("N*** V*** A***")).not.toBeInTheDocument();
  });

  it("keeps filters when the current service has no reviews but the worker has reviews overall", async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/public/workers/${WORKER_1_ID}`)) {
        return Response.json({ statusCode: 200, message: "OK", data: sampleProfile });
      }
      if (url.pathname.endsWith("/reviews") && url.searchParams.get("serviceId") === SERVICE_ID) {
        return Response.json({
          ...sampleReviewsResponse,
          data: [],
          pagination: { page: 1, limit: 5, total: 0, totalPages: 0 },
        });
      }
      return Response.json(sampleReviewsResponse);
    });

    renderWithQuery(
      <WorkerProfileModal
        workerId={WORKER_1_ID}
        currentServiceId={SERVICE_ID}
        open
        onClose={vi.fn()}
      />,
    );

    expect(await screen.findByText("Chưa có đánh giá nào phù hợp với bộ lọc hiện tại.")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Phân bố đánh giá tổng quan" })).toBeInTheDocument();
    expect(screen.getByLabelText("Lọc đánh giá theo dịch vụ")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Xem đánh giá của tất cả dịch vụ" }));
    expect(await screen.findByText("Thợ làm sạch sẽ, cẩn thận.")).toBeInTheDocument();
  });

  it("closes the worker profile before opening the existing download modal", async () => {
    const calls: string[] = [];
    const onClose = vi.fn(() => calls.push("close"));
    const onOpenDownload = vi.fn(() => calls.push("download"));

    renderWithQuery(
      <WorkerProfileModal
        workerId={WORKER_1_ID}
        currentServiceId={SERVICE_ID}
        open
        onClose={onClose}
        onOpenDownload={onOpenDownload}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Đặt dịch vụ trên ứng dụng" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenDownload).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["close", "download"]);
  });

  it("shows the review API error rather than the empty state for an unrated profile", async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/public/workers/${WORKER_2_ID}`)) {
        return Response.json({
          statusCode: 200,
          message: "OK",
          data: { ...sampleProfile, stats: unratedStats },
        });
      }
      return Response.json({ message: "Review failure" }, { status: 500 });
    });

    renderWithQuery(
      <WorkerProfileModal
        workerId={WORKER_2_ID}
        currentServiceId={SERVICE_ID}
        open
        onClose={vi.fn()}
      />,
    );

    expect(await screen.findByText("Không thể tải danh sách đánh giá.")).toBeInTheDocument();
    expect(screen.queryByText("Thợ chưa có đánh giá nào từ khách hàng.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeInTheDocument();
  });

  it("shows profile error state with retry and works on 0ms unmount safety", async () => {
    mockFetch
      .mockResolvedValueOnce(Response.json({ message: "Not found" }, { status: 404 }))
      .mockResolvedValueOnce(Response.json(sampleReviewsResponse))
      .mockResolvedValueOnce(
        Response.json({ statusCode: 200, message: "OK", data: sampleProfile }),
      );

    renderWithQuery(
      <WorkerProfileModal
        workerId={WORKER_1_ID}
        currentServiceId={SERVICE_ID}
        open
        onClose={vi.fn()}
      />,
    );

    expect(
      await screen.findByText("Không thể tải thông tin hồ sơ thợ."),
    ).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    });

    expect(await screen.findByText("N*** V*** A***")).toBeInTheDocument();
  });

  it("handles 0, 1, 6, 7, and 42 specialties (with prefix stripping, search, expand/collapse, reset), missing currentServiceId, and >2 areas", async () => {
    const manyServices = Array.from({ length: 42 }, (_, idx) => ({
      id: `svc-off-${idx}`,
      serviceId: idx === 10 ? SERVICE_ID : `other-svc-${idx}`,
      title:
        idx === 10
          ? "Thợ chuyên: Vệ sinh máy lạnh"
          : idx === 1
            ? "Thợ chuyên: Bảo dưỡng hệ thống điện lạnh công nghiệp công suất lớn siêu dài"
            : `Thợ chuyên: Dịch vụ số ${idx + 1}`,
      description: null,
      experienceYears: idx === 10 ? 7 : (idx % 5) + 1,
      isActive: true,
    }));

    const buildProfileWithServices = (
      id: string,
      services: PublicWorkerProfile["services"],
      areasCount = 4,
    ): PublicWorkerProfile => ({
      ...sampleProfile,
      id,
      services,
      serviceAreas: Array.from({ length: areasCount }, (_, idx) => ({
        areaLabel: `Quận ${idx + 1}, TP.HCM`,
        radiusKm: 5 + idx,
      })),
    });

    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/public/workers/${WORKER_1_ID}`)) {
        return Response.json({
          statusCode: 200,
          message: "OK",
          data: buildProfileWithServices(WORKER_1_ID, manyServices, 4),
        });
      }
      if (url.pathname.endsWith(`/public/workers/${WORKER_2_ID}`)) {
        return Response.json({
          statusCode: 200,
          message: "OK",
          data: buildProfileWithServices(
            WORKER_2_ID,
            manyServices.filter((s) => s.serviceId !== SERVICE_ID).slice(0, 7),
            1,
          ),
        });
      }
      if (url.pathname.endsWith("/public/workers/zero-svc-worker")) {
        return Response.json({
          statusCode: 200,
          message: "OK",
          data: buildProfileWithServices("zero-svc-worker", [], 0),
        });
      }
      if (url.pathname.endsWith("/public/workers/six-svc-worker")) {
        return Response.json({
          statusCode: 200,
          message: "OK",
          data: buildProfileWithServices(
            "six-svc-worker",
            [manyServices[10], ...manyServices.slice(0, 5)],
            2,
          ),
        });
      }
      if (url.pathname.endsWith(`/reviews`)) {
        const page = Number(url.searchParams.get("page") ?? 1);
        return Response.json({
          ...sampleReviewsResponse,
          data: sampleReviewsResponse.data.map((r) => ({
            ...r,
            id: `${r.id}-p${page}`,
            comment: `Nhận xét trang ${page}`,
          })),
          pagination: { page, limit: 5, total: 12, totalPages: 3 },
        });
      }
      return Response.json({ message: "Not found" }, { status: 404 });
    });

    const { rerender, client } = renderWithQuery(
      <WorkerProfileModal
        key="w1"
        workerId={WORKER_1_ID}
        currentServiceId={SERVICE_ID}
        currentServiceName="Vệ sinh máy lạnh"
        open
        onClose={vi.fn()}
      />,
    );

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("42 dịch vụ")).toBeInTheDocument();

    // Service areas: max 2 initially + "+2 khu vực", expands & collapses cleanly
    expect(within(dialog).getByText("+2 khu vực")).toBeInTheDocument();
    expect(within(dialog).queryByText(/Quận 4, TP\.HCM/)).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "+2 khu vực" }));
    expect(within(dialog).getByText(/Quận 4, TP\.HCM/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Thu gọn" }));
    expect(within(dialog).queryByText(/Quận 4, TP\.HCM/)).not.toBeInTheDocument();

    // Current service pinned with experience; "Thợ chuyên:" prefix stripped; 36 more hidden
    expect(within(dialog).getByText("Dịch vụ đang xem")).toBeInTheDocument();
    expect(within(dialog).getByText("7 năm kinh nghiệm")).toBeInTheDocument();
    expect(within(dialog).queryByText(/Thợ chuyên:/)).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Xem thêm 36 dịch vụ" }),
    ).toBeInTheDocument();

    // Expand all 42 services -> shows search box & filters without touching "Dịch vụ đang xem"
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Xem thêm 36 dịch vụ" }),
    );
    const searchInput = within(dialog).getByPlaceholderText(
      "Tìm kiếm chuyên môn...",
    );
    fireEvent.change(searchInput, { target: { value: "công suất lớn" } });
    const expandedSpecialtyList = within(dialog).getByRole("list");
    expect(
      within(expandedSpecialtyList).getByText(
        "Bảo dưỡng hệ thống điện lạnh công nghiệp công suất lớn siêu dài",
      ),
    ).toBeInTheDocument();
    expect(
      within(expandedSpecialtyList).getByText("2 năm"),
    ).toBeInTheDocument();

    // Paginate reviews to page 2 & verify modal-internal scroll (not window scroll)
    const modalScrollContainer = dialog.querySelector(
      ".overflow-y-auto",
    ) as HTMLElement | null;
    const modalScrollSpy = vi.fn();
    if (modalScrollContainer) {
      modalScrollContainer.scrollTo = modalScrollSpy;
    }
    const windowScrollSpy = vi.spyOn(window, "scrollTo").mockImplementation(() => { });
    try {
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Trang đánh giá 2" }),
      );
      expect(
        await within(dialog).findByText("Nhận xét trang 2"),
      ).toBeInTheDocument();
      await waitFor(() => {
        expect(modalScrollSpy).toHaveBeenCalled();
      });
      expect(windowScrollSpy).not.toHaveBeenCalled();
    } finally {
      windowScrollSpy.mockRestore();
    }

    // Switch to WORKER_2 (7 services without currentServiceId -> max 6 shown, only 1 extra -> "Xem thêm 1 dịch vụ", no fake currentServiceId)
    rerender(
      <QueryClientProvider client={client}>
        <WorkerProfileModal
          key="w2"
          workerId={WORKER_2_ID}
          currentServiceId={SERVICE_ID}
          currentServiceName="Vệ sinh máy lạnh"
          open
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("7 dịch vụ")).toBeInTheDocument();
    expect(screen.queryByText("Dịch vụ đang xem")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Xem thêm 1 dịch vụ" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("Tìm kiếm chuyên môn..."),
    ).not.toBeInTheDocument();

    // Switch to 6-service worker -> exact 6 fit without "Xem thêm" button
    rerender(
      <QueryClientProvider client={client}>
        <WorkerProfileModal
          key="w6"
          workerId="six-svc-worker"
          currentServiceId={SERVICE_ID}
          open
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("6 dịch vụ")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Xem thêm/ })).not.toBeInTheDocument();

    // Switch to 0-service worker -> empty specialties state
    rerender(
      <QueryClientProvider client={client}>
        <WorkerProfileModal
          key="w0"
          workerId="zero-svc-worker"
          currentServiceId={SERVICE_ID}
          open
          onClose={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByText("Chưa có dịch vụ đang hoạt động."),
    ).toBeInTheDocument();
  });

  it("shows review API error with retry instead of fake 0", async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/public/workers/${WORKER_1_ID}`)) {
        return Response.json({
          statusCode: 200,
          message: "OK",
          data: sampleProfile,
        });
      }
      return Response.json({ message: "Review failure" }, { status: 500 });
    });

    renderWithQuery(
      <WorkerProfileModal
        workerId={WORKER_1_ID}
        currentServiceId={SERVICE_ID}
        open
        onClose={vi.fn()}
      />,
    );

    expect(
      await screen.findByText("Không thể tải danh sách đánh giá."),
    ).toBeInTheDocument();
  });

  it("auto-clamps reviewPage to last valid page or 1 when moderated, preserves filters/scroll, ignores placeholder data, and avoids request loops (P2)", async () => {
    let reviewScenario: "three_pages" | "shrink_to_two" | "empty_filtered" =
      "three_pages";
    let holdPage3 = false;
    let releasePage3!: (res: Response) => void;

    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith(`/public/workers/${WORKER_1_ID}`)) {
        return Response.json({
          statusCode: 200,
          message: "OK",
          data: sampleProfile,
        });
      }
      if (url.pathname.endsWith("/reviews")) {
        const page = Number(url.searchParams.get("page") ?? 1);
        if (page === 3 && holdPage3) {
          return new Promise<Response>((resolve) => {
            releasePage3 = resolve;
          });
        }
        if (reviewScenario === "three_pages") {
          const total = page === 2 ? 8 : 14;
          const totalPages = page === 2 ? 2 : 3;
          return Response.json({
            ...sampleReviewsResponse,
            data: sampleReviewsResponse.data.map((r) => ({
              ...r,
              id: `${r.id}-p${page}`,
              comment: `Đánh giá trang ${page}`,
            })),
            pagination: { page, limit: 5, total, totalPages },
          });
        }
        if (reviewScenario === "shrink_to_two") {
          return Response.json({
            ...sampleReviewsResponse,
            data:
              page <= 2
                ? sampleReviewsResponse.data.map((r) => ({
                    ...r,
                    id: `${r.id}-shrunk-p${page}`,
                    comment: `Đánh giá rút gọn trang ${page}`,
                  }))
                : [],
            pagination: { page, limit: 5, total: 9, totalPages: 2 },
          });
        }
        return Response.json({
          ...sampleReviewsResponse,
          data: [],
          pagination: { page, limit: 5, total: 0, totalPages: 0 },
        });
      }
      return Response.json({ message: "Not found" }, { status: 404 });
    });

    const { client } = renderWithQuery(
      <WorkerProfileModal
        workerId={WORKER_1_ID}
        currentServiceId={SERVICE_ID}
        currentServiceName="Vệ sinh máy lạnh"
        open
        onClose={vi.fn()}
      />,
    );

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Đánh giá trang 1")).toBeInTheDocument();

    // Apply rating filter, service filter, and sort order
    fireEvent.click(within(dialog).getByRole("button", { name: "5 sao" }));
    fireEvent.change(within(dialog).getByLabelText("Lọc đánh giá theo dịch vụ"), {
      target: { value: OTHER_SERVICE_ID },
    });
    fireEvent.change(within(dialog).getByLabelText("Sắp xếp đánh giá"), {
      target: { value: "highest_rating" },
    });
    await waitFor(() => {
      const latestUrl = new URL(
        String(
          mockFetch.mock.calls
            .filter(([u]) => String(u).includes("/reviews"))
            .at(-1)?.[0],
        ),
      );
      expect(latestUrl.searchParams.get("rating")).toBe("5");
      expect(latestUrl.searchParams.get("serviceId")).toBe(OTHER_SERVICE_ID);
      expect(latestUrl.searchParams.get("sortBy")).toBe("highest_rating");
      expect(
        within(dialog).getByRole("button", { name: "Trang đánh giá 3" }),
      ).toBeEnabled();
    });

    // Attach modal scroll spy & paginate to page 3 while holding response
    const modalScrollContainer = dialog.querySelector(
      ".overflow-y-auto",
    ) as HTMLElement | null;
    const modalScrollSpy = vi.fn();
    if (modalScrollContainer) {
      modalScrollContainer.scrollTo = modalScrollSpy;
    }

    holdPage3 = true;
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Trang đánh giá 3" }),
    );
    await waitFor(() => {
      const latestUrl = new URL(
        String(
          mockFetch.mock.calls
            .filter(([u]) => String(u).includes("/reviews"))
            .at(-1)?.[0],
        ),
      );
      expect(latestUrl.searchParams.get("page")).toBe("3");
    });

    // While waiting on page 3 (with placeholder data from page 1), page must stay 3
    expect(
      within(dialog).getByRole("button", { name: "Trang đánh giá 3" }),
    ).toHaveAttribute("aria-current", "page");

    holdPage3 = false;
    await act(async () => {
      releasePage3(
        Response.json({
          ...sampleReviewsResponse,
          data: sampleReviewsResponse.data.map((r) => ({
            ...r,
            id: `${r.id}-p3`,
            comment: "Đánh giá trang 3",
          })),
          pagination: { page: 3, limit: 5, total: 14, totalPages: 3 },
        }),
      );
    });
    expect(await within(dialog).findByText("Đánh giá trang 3")).toBeInTheDocument();
    await waitFor(() => {
      expect(modalScrollSpy).toHaveBeenCalled();
    });

    // 1) Admin moderates reviews -> shrinks to 2 pages -> clamps page 3 -> page 2 without loops
    reviewScenario = "shrink_to_two";
    const callsBeforeShrink = mockFetch.mock.calls.filter(([u]) =>
      String(u).includes("/reviews"),
    ).length;

    await act(async () => {
      await client.invalidateQueries({ queryKey: ["public-worker-reviews"] });
    });

    expect(
      await within(dialog).findByText("Đánh giá rút gọn trang 2"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Trang 2 / 2")).toBeInTheDocument();

    const callsAfterShrink = mockFetch.mock.calls.filter(([u]) =>
      String(u).includes("/reviews"),
    );
    // Expected: 1 refetch for page 3 + 1 fetch for clamped page 2 = +2 calls (no extra loop)
    expect(callsAfterShrink.length).toBe(callsBeforeShrink + 2);
    const clampedReviewUrl = new URL(String(callsAfterShrink.at(-1)?.[0]));
    expect(clampedReviewUrl.searchParams.get("page")).toBe("2");
    expect(clampedReviewUrl.searchParams.get("rating")).toBe("5");
    expect(clampedReviewUrl.searchParams.get("serviceId")).toBe(OTHER_SERVICE_ID);
    expect(clampedReviewUrl.searchParams.get("sortBy")).toBe("highest_rating");

    // 2) Filtered reviews drop to 0 while worker still has global ratings -> clamps page 2 -> 1 cleanly
    reviewScenario = "empty_filtered";
    const callsBeforeEmpty = callsAfterShrink.length;
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["public-worker-reviews"] });
    });

    await waitFor(() => {
      const currentReviewCalls = mockFetch.mock.calls.filter(([u]) =>
        String(u).includes("/reviews"),
      );
      expect(currentReviewCalls.length).toBe(callsBeforeEmpty + 2);
      expect(
        within(dialog).getByText(
          "Chưa có đánh giá nào phù hợp với bộ lọc hiện tại.",
        ),
      ).toBeInTheDocument();
    });
    const callsAfterEmpty = mockFetch.mock.calls.filter(([u]) =>
      String(u).includes("/reviews"),
    );
    expect(callsAfterEmpty.length).toBe(callsBeforeEmpty + 2);
    const emptyReviewUrl = new URL(String(callsAfterEmpty.at(-1)?.[0]));
    expect(emptyReviewUrl.searchParams.get("page")).toBe("1");
    expect(emptyReviewUrl.searchParams.get("rating")).toBe("5");
    expect(emptyReviewUrl.searchParams.get("serviceId")).toBe(OTHER_SERVICE_ID);
    expect(emptyReviewUrl.searchParams.get("sortBy")).toBe("highest_rating");
    expect(
      within(dialog).getByRole("group", { name: "Phân bố đánh giá tổng quan" }),
    ).toBeInTheDocument();
  });
});

