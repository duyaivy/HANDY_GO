import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CategoryResType } from "@/feature/catagories/schema/category.schema";
import type { ServiceResType } from "@/feature/services/schema/service.schema";
import {
  buildServicesListQueryString,
  formatPublicServicePriceRange,
  parseServicesListStateFromSearchParams,
  PUBLIC_PRICE_CONTACT_LABEL,
  readServicesListReturnHref,
  saveServicesListReturnQuery,
  SERVICES_RETURN_QUERY_STORAGE_KEY,
} from "../utils/public-service-utils";
import { PublicServiceCard } from "../components/PublicServiceCard";
import { CategoryService } from "../components/CategoryService";
import { ServiceDetail } from "../components/ServiceDetail";

const mockPush = vi.fn();
const mockReplace = vi.fn();
let mockPathname = "/services";
let mockSearchParamsString = "";
let mockParamsId = "svc-1";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(mockSearchParamsString),
  useParams: () => ({ id: mockParamsId }),
}));

const mockCategoryList = vi.fn();
const mockCategoryDetail = vi.fn();
vi.mock("@/feature/catagories/api/category.api", () => ({
  default: {
    list: (...args: unknown[]) => mockCategoryList(...args),
    detail: (...args: unknown[]) => mockCategoryDetail(...args),
  },
}));

const mockServiceList = vi.fn();
const mockServiceDetail = vi.fn();
vi.mock("@/feature/services/api/service.api", () => ({
  default: {
    list: (...args: unknown[]) => mockServiceList(...args),
    detail: (...args: unknown[]) => mockServiceDetail(...args),
  },
}));

const mockGetServiceWorkerCounts = vi.fn();
const mockListWorkersByService = vi.fn();
const mockGetWorkerProfile = vi.fn();
const mockGetWorkerReviews = vi.fn();
const mockGetServiceReviews = vi.fn();
vi.mock("../api/public-workers.api", () => ({
  default: {
    getServiceReviews: (...args: unknown[]) => mockGetServiceReviews(...args),
    getServiceWorkerCounts: (...args: unknown[]) =>
      mockGetServiceWorkerCounts(...args),
    listWorkersByService: (...args: unknown[]) =>
      mockListWorkersByService(...args),
    getWorkerProfile: (...args: unknown[]) => mockGetWorkerProfile(...args),
    getWorkerReviews: (...args: unknown[]) => mockGetWorkerReviews(...args),
  },
}));

vi.mock("lenis/react", () => ({
  useLenis: () => null,
}));

const { mockToastSuccess, mockToastError } = vi.hoisted(() => ({
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: mockToastSuccess,
    error: mockToastError,
  },
}));

if (typeof window !== "undefined" && !window.matchMedia) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

if (typeof window !== "undefined") {
  window.scrollTo = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
}

afterEach(() => {
  vi.useRealTimers();
});

function renderWithQuery(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  );
}

const sampleCategory: CategoryResType = {
  id: "cat-ac",
  parentId: null,
  name: "Điện lạnh",
  description: "Sửa chữa điện lạnh",
  imageUrl: "https://cdn.example.com/ac.png",
  isActive: true,
  suggestionGroups: [
    {
      key: "category_issues",
      label: "Sự cố danh mục",
      selectionMode: "single",
      options: ["Không lạnh", "Kêu to"],
    },
  ],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  _count: { children: 0, services: 4 },
};

const sampleService: ServiceResType = {
  id: "svc-1",
  categoryId: "cat-ac",
  name: "Vệ sinh máy lạnh",
  description: "Vệ sinh sạch sẽ dàn lạnh, dàn nóng và kiểm tra gas.",
  iconUrl: "https://cdn.example.com/clean-ac.png",
  isActive: true,
  basePriceMin: "150000",
  basePriceMax: "350000",
  suggestionGroups: [
    {
      key: "common_issues",
      label: "Tình trạng máy lạnh",
      selectionMode: "single",
      options: [
        "Máy lạnh không mát",
        "Máy lạnh chảy nước",
        "Máy lạnh báo lỗi",
        "Máy lạnh có mùi",
      ],
    },
  ],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  category: {
    id: "cat-ac",
    name: "Điện lạnh",
    imageUrl: "https://cdn.example.com/ac.png",
    suggestionGroups: sampleCategory.suggestionGroups,
  },
};

const relatedServices: ServiceResType[] = [
  sampleService,
  {
    ...sampleService,
    id: "svc-2",
    name: "Bơm gas máy lạnh",
    description: "Nạp gas R32/R410A chính hãng.",
    basePriceMin: "200000",
    basePriceMax: "450000",
  },
  {
    ...sampleService,
    id: "svc-3",
    name: "Tháo lắp máy lạnh",
    description: "Di dời lắp đặt đúng kỹ thuật.",
    basePriceMin: "300000",
    basePriceMax: "600000",
  },
];

describe("public-service-utils", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("formats configured VND price pairs and returns null when invalid or missing", () => {
    expect(
      formatPublicServicePriceRange({
        basePriceMin: "150000",
        basePriceMax: "350000",
      }),
    ).toBe("150.000 – 350.000đ");

    expect(
      formatPublicServicePriceRange({
        basePriceMin: null,
        basePriceMax: "350000",
      }),
    ).toBeNull();

    expect(
      formatPublicServicePriceRange({
        basePriceMin: "350000",
        basePriceMax: "150000",
      }),
    ).toBeNull();

    expect(
      formatPublicServicePriceRange({
        basePriceMin: "200000",
        basePriceMax: "200000",
      }),
    ).toBeNull();
  });

  it("serializes, parses, and persists list search/category/page state", () => {
    const query = buildServicesListQueryString({
      search: "máy lạnh",
      categoryId: "cat-ac",
      page: 2,
    });
    expect(query).toBe("search=m%C3%A1y+l%E1%BA%A1nh&categoryId=cat-ac&page=2");

    const parsed = parseServicesListStateFromSearchParams(
      new URLSearchParams(query),
    );
    expect(parsed).toEqual({
      search: "máy lạnh",
      categoryId: "cat-ac",
      page: 2,
    });

    expect(
      parseServicesListStateFromSearchParams(new URLSearchParams("page=abc")),
    ).toEqual({
      search: "",
      categoryId: null,
      page: 1,
    });

    saveServicesListReturnQuery(query);
    expect(readServicesListReturnHref()).toBe(`/services?${query}`);
    expect(
      window.sessionStorage.getItem(SERVICES_RETURN_QUERY_STORAGE_KEY),
    ).toBe(query);
  });
});

describe("PublicServiceCard", () => {
  it("renders upgraded compact card fields without description and handles image load fallback", () => {
    const onSelect = vi.fn();
    render(<PublicServiceCard service={sampleService} onSelect={onSelect} />);

    expect(screen.getByText("Điện lạnh")).toBeInTheDocument();
    expect(screen.getByText("Vệ sinh máy lạnh")).toBeInTheDocument();
    expect(
      screen.queryByText("Vệ sinh sạch sẽ dàn lạnh, dàn nóng và kiểm tra gas."),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Giá tham khảo")).toBeInTheDocument();
    expect(screen.getByText("150.000 – 350.000đ")).toBeInTheDocument();
    expect(screen.getByText(/Chi tiết/)).toBeInTheDocument();
    expect(screen.queryByText("Xem chi tiết")).not.toBeInTheDocument();

    const img = screen.getByRole("img", { name: "Vệ sinh máy lạnh" });
    expect(img.className).not.toContain("scale-[1.2]");
    fireEvent.error(img);
    expect(screen.getByText("Chưa có hình ảnh")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button"));
    expect(onSelect).toHaveBeenCalledWith("svc-1");
  });

  it("shows contact price label when service price range is not configured", () => {
    render(
      <PublicServiceCard
        service={{ ...sampleService, basePriceMin: null, basePriceMax: null }}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByText(PUBLIC_PRICE_CONTACT_LABEL)).toBeInTheDocument();
  });

  it("renders real worker count, zero-state label, and hides count on error instead of showing fake 0", () => {
    const { rerender } = render(
      <PublicServiceCard
        service={sampleService}
        workerCount={12}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText("12 thợ cung cấp")).toBeInTheDocument();

    rerender(
      <PublicServiceCard
        service={sampleService}
        workerCount={0}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText("Chưa có thợ cung cấp")).toBeInTheDocument();

    rerender(
      <PublicServiceCard
        service={sampleService}
        workerCount={undefined}
        workerCountLoading={false}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.queryByText(/thợ cung cấp/)).not.toBeInTheDocument();
  });
});

describe("CategoryService discovery integration", () => {
  function categoryPage(data: CategoryResType[], page = 1, totalPages = 1) {
    return {
      payload: { data: { data, meta: { page, limit: 100, total: data.length, totalPages } } },
    };
  }

  function activeCategories(count: number) {
    return Array.from({ length: count }, (_, index) => ({
      ...sampleCategory, id: `cat-${index}`, name: `Danh mục ${index}`,
    }));
  }

  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockPathname = "/services";
    mockSearchParamsString = "";

    mockGetServiceWorkerCounts.mockResolvedValue({
      "svc-1": 12,
      "svc-2": 0,
      "svc-3": 4,
    });

    mockCategoryList.mockResolvedValue({
      payload: {
        data: {
          data: [sampleCategory],
          meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
        },
      },
    });

    mockServiceList.mockImplementation(
      (params: { limit?: string; search?: string }) => {
        if (params.search === "máy lạnh") {
          return Promise.resolve({
            payload: {
              data: {
                data: [sampleService],
                meta: { page: 1, limit: Number(params.limit ?? 8), total: 1, totalPages: 1 },
              },
            },
          });
        }
        return Promise.resolve({
          payload: {
            data: {
              data: relatedServices,
              meta: { page: 1, limit: Number(params.limit ?? 8), total: 3, totalPages: 1 },
            },
          },
        });
      },
    );
  });

  it("waits for every active category page before requesting paginated results and suggestions", async () => {
    mockSearchParamsString = "search=gas&page=3";
    let finish!: (value: ReturnType<typeof categoryPage>) => void;
    mockCategoryList
      .mockResolvedValueOnce(categoryPage([sampleCategory], 1, 2))
      .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    mockServiceList.mockResolvedValue({
      payload: { data: { data: [sampleService], meta: { page: 3, limit: 8, total: 41, totalPages: 6 } } },
    });
    renderWithQuery(<CategoryService />);
    expect(mockServiceList).not.toHaveBeenCalled();
    await waitFor(() => expect(mockCategoryList).toHaveBeenCalledTimes(2));
    for (const page of ["1", "2"]) {
      expect(mockCategoryList).toHaveBeenCalledWith(expect.objectContaining({ page, isActive: "true" }));
    }
    expect(mockServiceList).not.toHaveBeenCalled();
    finish(categoryPage([
      sampleCategory,
      { ...sampleCategory, id: "disabled", isActive: false },
      { ...sampleCategory, id: "other", name: "Khác" },
    ], 2, 2));
    expect(await screen.findByText("Tìm thấy 41 dịch vụ")).toBeVisible();
    const filters = { search: "gas", isActive: "true", categoryId: ["cat-ac", "other"] };
    expect(mockServiceList).toHaveBeenCalledTimes(2);
    expect(mockServiceList).toHaveBeenCalledWith({ ...filters, page: "3", limit: "8" });
    expect(mockServiceList).toHaveBeenCalledWith({ ...filters, page: "1", limit: "6" });
    fireEvent.click(screen.getByRole("button", { name: "Sau" }));
    expect(mockReplace).toHaveBeenCalledWith("/services?search=gas&page=4", { scroll: false });
  });

  it.each(["empty", "inactive", "failed", "partial"])("blocks both service requests for %s categories", async (state) => {
    mockSearchParamsString = state === "partial" ? "search=gas&categoryId=other" : "search=gas";
    if (state === "partial") mockCategoryList.mockResolvedValueOnce(categoryPage([sampleCategory], 1, 2));
    if (state === "failed" || state === "partial") {
      mockCategoryList.mockRejectedValue(new Error("offline"));
    } else {
      mockCategoryList.mockResolvedValue(categoryPage(
        state === "empty" ? [] : [{ ...sampleCategory, isActive: false }],
      ));
    }
    renderWithQuery(<CategoryService />);
    fireEvent.focus(screen.getByLabelText("Tìm kiếm dịch vụ"));
    await screen.findByText(state === "failed" || state === "partial"
      ? "Không tải được danh mục." : "Chưa có danh mục.");
    expect(mockServiceList).not.toHaveBeenCalled();
    expect(mockGetServiceWorkerCounts).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("removes a disabled category from the URL only after validation and preserves search", async () => {
    mockSearchParamsString = "search=gas&categoryId=disabled&page=4";
    mockCategoryList.mockResolvedValue(categoryPage([
      sampleCategory, { ...sampleCategory, id: "disabled", isActive: false },
    ]));
    renderWithQuery(<CategoryService />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/services?search=gas", { scroll: false }));
    expect(mockServiceList).not.toHaveBeenCalled();
    expect(readServicesListReturnHref()).toBe("/services?search=gas");
  });

  it("sends all 50 eligible IDs at the backend limit", async () => {
    const categories = activeCategories(50);
    mockCategoryList.mockResolvedValue(categoryPage(categories));
    mockSearchParamsString = "search=gas";
    renderWithQuery(<CategoryService />);
    await waitFor(() => expect(mockServiceList).toHaveBeenCalledTimes(2));
    for (const [params] of mockServiceList.mock.calls) {
      expect(params.categoryId).toEqual(categories.map(({ id }) => id));
    }
  });

  it("requires a selection above 50 and accepts an active URL category from the last page", async () => {
    mockSearchParamsString = "search=gas";
    const categories = activeCategories(101);
    mockCategoryList.mockImplementation(({ page }) => Promise.resolve(
      categoryPage(page === "1" ? categories.slice(0, 100) : categories.slice(100), Number(page), 2),
    ));
    const view = renderWithQuery(<CategoryService />);
    await screen.findByText("Vui lòng chọn một danh mục để xem dịch vụ.");
    fireEvent.focus(screen.getByLabelText("Tìm kiếm dịch vụ"));
    expect(screen.getByText("Vui lòng chọn một danh mục để xem gợi ý.")).toBeVisible();
    expect(mockServiceList).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Lọc theo danh mục"), { target: { value: "cat-100" } });
    expect(mockReplace).toHaveBeenCalledWith("/services?search=gas&categoryId=cat-100", { scroll: false });
    view.unmount();
    mockReplace.mockClear();
    mockSearchParamsString = "search=gas&categoryId=cat-100";
    renderWithQuery(<CategoryService />);
    await waitFor(() => expect(mockServiceList).toHaveBeenCalledTimes(2));
    for (const [params] of mockServiceList.mock.calls) {
      expect(params).toMatchObject({ categoryId: ["cat-100"], isActive: "true", search: "gas" });
    }
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("shows debounced suggestion dropdown and navigates on suggestion click while saving list state", async () => {
    mockSearchParamsString = "search=m%C3%A1y+l%E1%BA%A1nh&page=2";
    renderWithQuery(<CategoryService />);

    const searchInput = await screen.findByLabelText("Tìm kiếm dịch vụ");
    expect(searchInput).toHaveValue("máy lạnh");

    fireEvent.focus(searchInput);

    const suggestionList = await screen.findByRole("listbox", {
      name: "Gợi ý dịch vụ",
    });
    expect(suggestionList).toBeInTheDocument();

    const suggestionOption = await screen.findByRole("option", {
      name: /Vệ sinh máy lạnh/i,
    });
    fireEvent.click(suggestionOption);

    expect(mockPush).toHaveBeenCalledWith("/services/svc-1");
    expect(readServicesListReturnHref()).toBe(
      "/services?search=m%C3%A1y+l%E1%BA%A1nh&page=2",
    );
  });

  it("updates URL state via debounced typing and navigates cleanly", async () => {
    vi.useFakeTimers();
    renderWithQuery(<CategoryService />);

    const searchInput = screen.getByLabelText("Tìm kiếm dịch vụ");
    fireEvent.change(searchInput, { target: { value: "điều hòa" } });

    expect(mockReplace).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(450);
    });

    expect(mockReplace).toHaveBeenCalledWith(
      "/services?search=%C4%91i%E1%BB%81u+h%C3%B2a",
      { scroll: false },
    );
    vi.useRealTimers();
  });

  it("batches worker counts once for displayed cards and hides counts without fake 0 if counts API fails", async () => {
    const firstRender = renderWithQuery(<CategoryService />);

    expect(await screen.findByText("12 thợ cung cấp")).toBeInTheDocument();
    expect(screen.getByText("Chưa có thợ cung cấp")).toBeInTheDocument();
    expect(mockGetServiceWorkerCounts).toHaveBeenCalledTimes(1);
    expect(mockGetServiceWorkerCounts.mock.calls[0][0]).toEqual([
      "svc-1",
      "svc-2",
      "svc-3",
    ]);

    firstRender.unmount();
    vi.clearAllMocks();
    mockGetServiceWorkerCounts.mockRejectedValueOnce(new Error("Network error"));
    renderWithQuery(<CategoryService />);

    expect(await screen.findByText("Bơm gas máy lạnh")).toBeInTheDocument();
    expect(screen.queryByText(/thợ cung cấp/)).not.toBeInTheDocument();
  });

  it("preserves both search keyword and category when selecting a category during debounce (PR #139)", async () => {
    renderWithQuery(<CategoryService />);

    await screen.findByRole("option", { name: "Điện lạnh" });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const searchInput = screen.getByLabelText("Tìm kiếm dịch vụ");
    fireEvent.change(searchInput, { target: { value: "điều hòa" } });

    const categorySelect = screen.getByLabelText("Lọc theo danh mục");
    fireEvent.change(categorySelect, { target: { value: "cat-ac" } });

    expect(mockReplace).toHaveBeenCalledWith(
      "/services?search=%C4%91i%E1%BB%81u+h%C3%B2a&categoryId=cat-ac",
      { scroll: false },
    );

    act(() => {
      vi.advanceTimersByTime(500);
    });

    // Debounce timer must not fire later to overwrite categoryId back to null
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });
});

describe("ServiceDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockPathname = "/services/svc-1";
    mockSearchParamsString = "";
    mockParamsId = "svc-1";

    mockCategoryDetail.mockResolvedValue({
      payload: {
        data: sampleCategory,
      },
    });
    mockGetServiceWorkerCounts.mockResolvedValue({
      "svc-2": 5,
      "svc-3": 0,
    });
    mockListWorkersByService.mockResolvedValue({
      serviceId: "svc-1",
      total: 0,
      items: [],
      pagination: { page: 1, limit: 6, total: 0, totalPages: 0 },
    });
    mockGetServiceReviews.mockResolvedValue({
      stats: { ratingCount: 0 }, data: [], pagination: { totalPages: 0 },
    });
  });

  it("renders detail info, price range, share & download actions, suggestionGroups, and related services", async () => {
    saveServicesListReturnQuery("search=m%C3%A1y&categoryId=cat-ac&page=2");

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    mockServiceDetail.mockResolvedValue({
      payload: { data: sampleService },
    });
    mockServiceList.mockResolvedValue({
      payload: {
        data: {
          data: relatedServices,
          meta: { page: 1, limit: 12, total: 3, totalPages: 1 },
        },
      },
    });

    renderWithQuery(<ServiceDetail />);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Vệ sinh máy lạnh" }),
    ).toBeInTheDocument();

    // Section 1: Price + Note + Actions
    expect(await screen.findByText("Chưa có đánh giá từ khách hàng")).toBeVisible();
    expect(mockGetServiceReviews).toHaveBeenCalledWith(
      "svc-1", { page: 1, limit: 10, sortBy: "newest" }, expect.any(AbortSignal),
    );
    expect(screen.getByText("150.000 – 350.000đ")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Giá thực tế phụ thuộc vào tình trạng thiết bị và báo giá của thợ.",
      ),
    ).toBeInTheDocument();

    // Share icon button copies URL
    const shareButton = screen.getByRole("button", { name: /Chia sẻ dịch vụ/i });
    await act(async () => {
      fireEvent.click(shareButton);
    });
    expect(writeText).toHaveBeenCalledWith(window.location.href);
    expect(mockToastSuccess).toHaveBeenCalledWith(
      "Đã sao chép liên kết dịch vụ",
    );

    // Scroll to workers CTA in Section 1
    const scrollIntoViewMock = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    try {
      const viewWorkersButton = screen.getByRole("button", {
        name: /Xem danh sách thợ/i,
      });
      fireEvent.click(viewWorkersButton);
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "start",
      });
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }

    // Updated booking-oriented download CTA copy
    expect(
      screen.getByText(/Tải ứng dụng HandyGo để đặt thợ/i),
    ).toBeInTheDocument();

    // Download action opens existing DownloadModal
    const heroDownloadButton = screen.getAllByRole("button", {
      name: /Tải ứng dụng/i,
    })[1];
    fireEvent.click(heroDownloadButton);
    expect(
      await screen.findByText("Tải Ngay Ứng Dụng Handy Go"),
    ).toBeInTheDocument();

    // Common issues section must not be rendered on Public Web
    expect(
      screen.queryByRole("heading", { name: "Các vấn đề thường gặp" }),
    ).not.toBeInTheDocument();

    // Section 3: Related Services excludes svc-1 and reuses PublicServiceCard for svc-2, svc-3
    expect(
      screen.getByRole("heading", { name: "Dịch vụ liên quan" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Bơm gas máy lạnh")).toBeInTheDocument();
    expect(screen.getByText("Tháo lắp máy lạnh")).toBeInTheDocument();
    expect(await screen.findByText("5 thợ cung cấp")).toBeInTheDocument();
    expect(screen.getByText("Chưa có thợ cung cấp")).toBeInTheDocument();
    expect(screen.getByText("200.000 – 450.000đ")).toBeInTheDocument();
    expect(screen.getAllByText("Giá tham khảo")).toHaveLength(2);
    expect(screen.getAllByText(/Chi tiết/)).toHaveLength(2);
    expect(
      screen.queryByText("Nạp gas R32/R410A chính hãng."),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Xem chi tiết")).not.toBeInTheDocument();

    // Section 4: DownloadAppSection preserved
    expect(
      screen.getByText(/Đặt thợ nhanh hơn & Theo dõi tiến độ trực tiếp/i),
    ).toBeInTheDocument();

    // Back button preserves previous discovery state
    fireEvent.click(
      screen.getByRole("button", { name: /Quay lại danh sách dịch vụ/i }),
    );
    expect(mockPush).toHaveBeenCalledWith(
      "/services?search=m%C3%A1y&categoryId=cat-ac&page=2",
    );
  });

  it("shows contact price label, omits common issues, and shows empty related state", async () => {
    mockServiceDetail.mockResolvedValue({
      payload: {
        data: {
          ...sampleService,
          basePriceMin: null,
          basePriceMax: null,
        },
      },
    });

    mockServiceList.mockResolvedValue({
      payload: {
        data: {
          data: [sampleService],
          meta: { page: 1, limit: 12, total: 1, totalPages: 1 },
        },
      },
    });

    renderWithQuery(<ServiceDetail />);

    expect(
      await screen.findByText(PUBLIC_PRICE_CONTACT_LABEL),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Các vấn đề thường gặp" }),
    ).not.toBeInTheDocument();

    // Original related services empty state preserved
    expect(
      await screen.findByText("Chưa có dịch vụ liên quan trong danh mục này."),
    ).toBeInTheDocument();
  });

  it("blocks direct public access to inactive services and skips loading workers or related services", async () => {
    mockServiceDetail.mockResolvedValue({
      payload: {
        data: {
          ...sampleService,
          isActive: false,
        },
      },
    });

    renderWithQuery(<ServiceDetail />);

    expect(
      await screen.findByText(
        "Dịch vụ hiện không khả dụng hoặc đã ngừng cung cấp.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Thợ cung cấp dịch vụ" }),
    ).not.toBeInTheDocument();
    expect(mockListWorkersByService).not.toHaveBeenCalled();
    expect(mockGetServiceReviews).not.toHaveBeenCalled();
    expect(mockServiceList).not.toHaveBeenCalled();
  });

  it("blocks direct public access when service is active but parent category is inactive", async () => {
    mockServiceDetail.mockResolvedValue({
      payload: {
        data: {
          ...sampleService,
          isActive: true,
          category: {
            ...sampleService.category,
            isActive: false,
          },
        },
      },
    });

    renderWithQuery(<ServiceDetail />);

    expect(
      await screen.findByText(
        "Dịch vụ hiện không khả dụng hoặc đã ngừng cung cấp.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Thợ cung cấp dịch vụ" }),
    ).not.toBeInTheDocument();
    expect(mockListWorkersByService).not.toHaveBeenCalled();
    expect(mockGetServiceReviews).not.toHaveBeenCalled();
    expect(mockServiceList).not.toHaveBeenCalled();
  });
});
