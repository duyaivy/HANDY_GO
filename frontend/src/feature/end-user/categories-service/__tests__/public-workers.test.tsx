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
    expect(screen.getByText("6 năm kinh nghiệm")).toBeInTheDocument();
    expect(screen.getByText("42 đơn hoàn thành")).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole("button", { name: "Gần vị trí của tôi" }));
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
            stats: {
              averageRating: 0,
              ratingCount: 0,
              completedOrderCount: 0,
              ratingDistribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 },
            },
          },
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
      screen.getByText("Thợ chưa có đánh giá nào từ khách hàng."),
    ).toBeInTheDocument();
    expect(screen.queryByText("N*** V*** A***")).not.toBeInTheDocument();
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
});
