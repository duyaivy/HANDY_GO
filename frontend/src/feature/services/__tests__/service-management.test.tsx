import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "@/shared/api/http";
import { ServiceCategory, ServiceItem } from "../types";
import ServiceTable from "../components/service-table";
import AddServiceModal from "../components/add-service";
import EditServiceModal from "../components/edit-service";
import DetailServiceModal from "../components/detail-service";

const {
  mockCreateMutateAsync,
  mockUpdateMutateAsync,
  mockUpdateStatusMutateAsync,
  mockDeleteMutateAsync,
  mockDetailApi,
  mockUploadMutateAsync,
  mockUseCategoryDetailQuery,
  mockUseCategoryListQuery,
  mockUseServiceListQuery,
  mockUseServiceDetailQuery,
  mockToastError,
  mockRouterReplace,
} = vi.hoisted(() => ({
  mockCreateMutateAsync: vi.fn(),
  mockUpdateMutateAsync: vi.fn(),
  mockUpdateStatusMutateAsync: vi.fn(),
  mockDeleteMutateAsync: vi.fn(),
  mockDetailApi: vi.fn(),
  mockUploadMutateAsync: vi.fn(),
  mockUseCategoryDetailQuery: vi.fn(),
  mockUseCategoryListQuery: vi.fn(),
  mockUseServiceListQuery: vi.fn(),
  mockUseServiceDetailQuery: vi.fn(),
  mockToastError: vi.fn(),
  mockRouterReplace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockRouterReplace }),
  usePathname: () => "/manager/service-catalogs/services",
}));

vi.mock("sonner", () => ({
  toast: {
    error: mockToastError,
    success: vi.fn(),
  },
}));

vi.mock("../hooks/use-service-query-config", () => ({
  useServiceQueryConfig: () => ({
    page: "1",
    limit: "10",
    search: new URLSearchParams(window.location.search).get("search") ?? "",
    categoryId: new URLSearchParams(window.location.search).getAll("categoryId"),
  }),
}));

vi.mock("@/feature/catagories/hooks/use-categories", () => ({
  useCategoryListQuery: mockUseCategoryListQuery,
  useCategoryDetailQuery: mockUseCategoryDetailQuery,
}));

vi.mock("@/feature/uploads/hooks/use-upload", () => ({
  useUploadImage: () => ({
    isPending: false,
    mutateAsync: mockUploadMutateAsync,
  }),
}));

vi.mock("../api/service.api", () => ({
  default: {
    detail: mockDetailApi,
  },
}));

vi.mock("../hooks/use-services", () => ({
  useServiceListQuery: mockUseServiceListQuery,
  useServiceDetailQuery: mockUseServiceDetailQuery,
  useCreateServiceMutation: () => ({
    isPending: false,
    mutateAsync: mockCreateMutateAsync,
  }),
  useUpdateServiceMutation: () => ({
    isPending: false,
    mutateAsync: mockUpdateMutateAsync,
  }),
  useUpdateServiceStatusMutation: () => ({
    isPending: false,
    mutateAsync: mockUpdateStatusMutateAsync,
  }),
  useDeleteServiceMutation: () => ({
    isPending: false,
    mutateAsync: mockDeleteMutateAsync,
  }),
}));

const categories: ServiceCategory[] = [
  {
    id: "cat-1",
    name: "Điện lạnh",
    suggestionGroups: [
      {
        key: "issue",
        label: "Tình trạng thiết bị",
        descriptionPrefix: "Tình trạng",
        selectionMode: "single",
        options: ["Không lạnh / yếu lạnh", "Chảy nước"],
      },
    ],
  },
  { id: "cat-2", name: "Điện nước", suggestionGroups: null },
];

const configuredService: ServiceItem = {
  id: "svc-1",
  categoryId: "cat-1",
  name: "Sửa máy lạnh",
  description: "Kiểm tra và sửa máy lạnh",
  iconUrl: "https://cdn.example.com/ac.png",
  isActive: true,
  basePriceMin: "150000",
  basePriceMax: "450000",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
};

const legacyDisabledService: ServiceItem = {
  id: "svc-2",
  categoryId: "cat-2",
  name: "Thông tắc cống",
  description: "Dịch vụ cũ chưa có giá",
  iconUrl: null,
  isActive: false,
  basePriceMin: null,
  basePriceMax: null,
  createdAt: "2025-12-01T00:00:00.000Z",
  updatedAt: "2025-12-02T00:00:00.000Z",
};

const invalidLegacyPriceService: ServiceItem = {
  id: "svc-3",
  categoryId: "cat-2",
  name: "Sửa ống nước cũ",
  description: "Dữ liệu giá sai",
  iconUrl: null,
  isActive: false,
  basePriceMin: "0",
  basePriceMax: "10000000000",
  createdAt: "2025-12-01T00:00:00.000Z",
  updatedAt: "2025-12-02T00:00:00.000Z",
};

function renderWithQueryClient(ui: React.ReactElement, client?: QueryClient) {
  const queryClient =
    client ??
    new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
    ),
  };
}

describe("Web Admin Services Pricing UI (HG-101 & PR #122 fixes)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateMutateAsync.mockReset();
    mockUpdateMutateAsync.mockReset();
    mockUpdateStatusMutateAsync.mockReset();
    mockDeleteMutateAsync.mockReset();
    mockDetailApi.mockReset();
    mockUploadMutateAsync.mockReset();
    mockToastError.mockReset();
    mockRouterReplace.mockReset();
    mockUseCategoryListQuery.mockReturnValue({
      isPending: false,
      dataUpdatedAt: 0,
      data: { data: [{ id: "cat-1", name: "Điện lạnh" }, { id: "cat-2", name: "Điện nước" }] },
    });
    mockUseServiceListQuery.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        data: [
          configuredService,
          legacyDisabledService,
          invalidLegacyPriceService,
        ],
        meta: { total: 3, page: 1, limit: 10, totalPages: 1 },
      },
    });
    mockUseCategoryDetailQuery.mockReturnValue({
      isPending: false,
      isError: false,
      dataUpdatedAt: 0,
      data: undefined,
    });
    mockUseServiceDetailQuery.mockReturnValue({
      isPending: false,
      isError: false,
      dataUpdatedAt: 0,
      data: undefined,
    });
  });

  describe("ServiceTable & DetailServiceModal display", () => {
    it("changes page size in the URL and preserves repeated category filters", () => {
      const previousUrl = window.location.href;
      window.history.replaceState(null, "", "?page=3&search=May&categoryId=cat-1&categoryId=cat-2&isActive=true");
      try {
        renderWithQueryClient(<ServiceTable />);
        fireEvent.change(screen.getByRole("combobox", { name: "Số bản ghi mỗi trang" }), { target: { value: "50" } });
        const query = new URLSearchParams(window.location.search);
        expect(query.getAll("categoryId")).toEqual(["cat-1", "cat-2"]);
        expect(Object.fromEntries(query)).toMatchObject({ page: "1", limit: "50", search: "May", isActive: "true" });
      } finally {
        window.history.replaceState(null, "", previousUrl);
      }
    });

    it("uses bounded pagination and retains the selected service filters", () => {
      mockUseServiceListQuery.mockReturnValue({
        data: { data: [configuredService], meta: { page: 1, limit: 10, total: 1000, totalPages: 100 } },
      });
      const previousUrl = window.location.href;
      window.history.replaceState(null, "", "?search=May&categoryId=cat-1&categoryId=cat-2&isActive=true");

      try {
        renderWithQueryClient(<ServiceTable />);
        const pagination = within(screen.getByRole("navigation", { name: "Phân trang dịch vụ" }));
        expect(pagination.getByRole("button", { name: "Trang trước" })).toBeDisabled();
        expect(pagination.getByRole("button", { name: "Trang 1" })).toHaveAttribute("aria-current", "page");
        expect(pagination.getByRole("button", { name: "Trang 100" })).toBeVisible();
        expect(pagination.queryByRole("button", { name: "Trang 50" })).not.toBeInTheDocument();

        fireEvent.click(pagination.getByRole("button", { name: "Trang sau" }));
        const query = new URLSearchParams(window.location.search);
        expect(query.get("page")).toBe("2");
        expect(query.get("search")).toBe("May");
        expect(query.get("isActive")).toBe("true");
        expect(query.getAll("categoryId")).toEqual(["cat-1", "cat-2"]);
      } finally {
        window.history.replaceState(null, "", previousUrl);
      }
    });

    it("respects the 50-category limit while allowing all categories", () => {
      const categories = Array.from({ length: 51 }, (_, index) => ({
        id: `cat-${index + 1}`, name: `Danh mục ${index + 1}`,
      }));
      mockUseCategoryListQuery.mockReturnValue({ data: { data: categories } });
      const previousUrl = window.location.href;
      const params = new URLSearchParams({ page: "2", search: "Điện" });
      categories.slice(0, 50).forEach(({ id }) => params.append("categoryId", id));
      window.history.replaceState(null, "", `?${params}`);

      try {
        renderWithQueryClient(<ServiceTable />);
        fireEvent.click(screen.getByRole("button", { name: "Danh mục dịch vụ" }));
        expect(screen.getByRole("checkbox", { name: "Danh mục 51" })).toBeDisabled();
        expect(screen.getByRole("checkbox", { name: "Danh mục 50" })).toBeChecked();
        fireEvent.click(screen.getByRole("button", { name: "Chọn tất cả" }));
        expect(Object.fromEntries(new URLSearchParams(window.location.search)))
          .toEqual({ page: "1", search: "Điện" });
      } finally {
        window.history.replaceState(null, "", previousUrl);
      }
    });

    it("displays VND prices, Chưa cấu hình for null, and Giá không hợp lệ for out-of-range legacy data across table and cards", () => {
      renderWithQueryClient(<ServiceTable />);

      expect(screen.getAllByText("150.000 ₫").length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText("450.000 ₫").length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText("Chưa cấu hình").length).toBeGreaterThanOrEqual(4);
      expect(screen.getAllByText("Giá không hợp lệ").length).toBeGreaterThanOrEqual(4);
    });

    it("blocks activating a disabled legacy service lacking prices from the row menu", async () => {
      renderWithQueryClient(<ServiceTable />);

      const actionButtons = screen.getAllByRole("button", {
        name: "Thao tác với Thông tắc cống",
      });
      fireEvent.click(actionButtons[0]);

      const activateMenuItem = await screen.findByRole("menuitem", {
        name: "Kích hoạt",
      });
      fireEvent.click(activateMenuItem);

      expect(mockUpdateStatusMutateAsync).not.toHaveBeenCalled();
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Dịch vụ cần có Giá báo tối thiểu và Giá tham khảo tối đa hợp lệ trước khi kích hoạt.",
      );
      expect(mockToastError).toHaveBeenCalledTimes(1);
    });

    it("refreshes services list when status toggle receives 400 INVALID_CATALOG_PRICE_RANGE from stale row cache (P2-02)", async () => {
      const staleDisabledWithCachedPrices: ServiceItem = {
        ...configuredService,
        id: "svc-stale-toggle",
        name: "Sửa ống nước",
        isActive: false,
      };
      mockUseServiceListQuery.mockReturnValue({
        isPending: false,
        isError: false,
        data: {
          data: [staleDisabledWithCachedPrices],
          meta: { total: 1, page: 1, limit: 10, totalPages: 1 },
        },
      });
      mockUpdateStatusMutateAsync.mockRejectedValueOnce(
        new HttpError({
          status: 400,
          payload: {
            statusCode: 400,
            code: "INVALID_CATALOG_PRICE_RANGE",
            message: "Khoảng giá dịch vụ trên hệ thống không còn hợp lệ để kích hoạt.",
          },
        }),
      );

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      });
      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

      renderWithQueryClient(<ServiceTable />, queryClient);

      const actionButtons = screen.getAllByRole("button", {
        name: "Thao tác với Sửa ống nước",
      });
      fireEvent.click(actionButtons[0]);

      const activateMenuItem = await screen.findByRole("menuitem", {
        name: "Kích hoạt",
      });
      fireEvent.click(activateMenuItem);

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Khoảng giá dịch vụ trên hệ thống không còn hợp lệ để kích hoạt.",
      );
      expect(mockToastError).toHaveBeenCalledWith(
        "Khoảng giá dịch vụ trên hệ thống không còn hợp lệ để kích hoạt.",
      );
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["services"] });
    });

    it("shows prices in DetailServiceModal (VND and Chưa cấu hình)", () => {
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isError: false,
        data: configuredService,
      });

      const { rerender } = renderWithQueryClient(
        <DetailServiceModal
          isOpen
          onClose={vi.fn()}
          service={configuredService}
          categories={categories}
          onEdit={vi.fn()}
        />,
      );

      expect(screen.getByText("150.000 ₫")).toBeInTheDocument();
      expect(screen.getByText("450.000 ₫")).toBeInTheDocument();

      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isError: false,
        data: invalidLegacyPriceService,
      });

      rerender(
        <QueryClientProvider client={new QueryClient()}>
          <DetailServiceModal
            isOpen
            onClose={vi.fn()}
            service={invalidLegacyPriceService}
            categories={categories}
            onEdit={vi.fn()}
          />
        </QueryClientProvider>,
      );

      expect(screen.getAllByText("Giá không hợp lệ")).toHaveLength(2);
    });
  });

  describe("AddServiceModal (P3-03)", () => {
    it("shows live formatted VND preview below price inputs", () => {
      renderWithQueryClient(
        <AddServiceModal isOpen onClose={vi.fn()} categories={categories} />,
      );

      fireEvent.change(screen.getByLabelText(/Giá báo tối thiểu/i), {
        target: { value: "150000" },
      });
      fireEvent.change(screen.getByLabelText(/Giá tham khảo tối đa/i), {
        target: { value: "450000" },
      });

      expect(screen.getByText("Hiển thị: 150.000 ₫")).toBeInTheDocument();
      expect(screen.getByText("Hiển thị: 450.000 ₫")).toBeInTheDocument();
    });

    it("renders all inline backend VALIDATION_ERROR fieldErrors (including description & isActive), clears on edit, and preserves form data", async () => {
      const onClose = vi.fn();
      mockCreateMutateAsync.mockRejectedValueOnce(
        new HttpError({
          status: 400,
          payload: {
            code: "VALIDATION_ERROR",
            message: "Dữ liệu không hợp lệ",
            data: {
              fieldErrors: {
                name: "Tên dịch vụ chứa ký tự không hợp lệ",
                categoryId: "Danh mục không tồn tại",
                description: "Mô tả tối đa 500 ký tự",
                basePriceMin: "Giá tối thiểu không hợp lệ",
                basePriceMax: "Vượt mức trần danh mục",
                isActive: "Trạng thái khởi tạo không hợp lệ",
              },
            },
          },
        }),
      );

      renderWithQueryClient(
        <AddServiceModal isOpen onClose={onClose} categories={categories} />,
      );

      const nameInput = screen.getByLabelText(/Tên dịch vụ/i) as HTMLInputElement;
      const descInput = screen.getByLabelText(/Mô tả/i) as HTMLTextAreaElement;
      const minInput = screen.getByLabelText(
        /Giá báo tối thiểu/i,
      ) as HTMLInputElement;
      const maxInput = screen.getByLabelText(
        /Giá tham khảo tối đa/i,
      ) as HTMLInputElement;

      fireEvent.change(nameInput, { target: { value: "Sửa điều hòa" } });
      fireEvent.change(screen.getByRole("combobox", { name: /Danh mục/i }), {
        target: { value: "cat-1" },
      });
      fireEvent.change(descInput, { target: { value: "Mô tả chi tiết" } });
      fireEvent.change(minInput, { target: { value: "150000" } });
      fireEvent.change(maxInput, { target: { value: "450000" } });
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));

      expect(
        await screen.findByText("Mô tả tối đa 500 ký tự"),
      ).toBeInTheDocument();
      expect(
        screen.getByText("Trạng thái khởi tạo không hợp lệ"),
      ).toBeInTheDocument();
      expect(descInput).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByRole("radiogroup")).toHaveAttribute(
        "aria-invalid",
        "true",
      );

      // Form inputs remain preserved and modal stays open
      expect(onClose).not.toHaveBeenCalled();
      expect(nameInput.value).toBe("Sửa điều hòa");
      expect(descInput.value).toBe("Mô tả chi tiết");
      expect(minInput.value).toBe("150000");

      // Editing clears corresponding field errors
      fireEvent.change(descInput, { target: { value: "Mô tả ngắn" } });
      expect(
        screen.queryByText("Mô tả tối đa 500 ký tự"),
      ).not.toBeInTheDocument();

      fireEvent.click(screen.getByLabelText("Disabled"));
      expect(
        screen.queryByText("Trạng thái khởi tạo không hợp lệ"),
      ).not.toBeInTheDocument();
    });

    it("allows creating inactive service with both prices empty (omitted from payload)", async () => {
      const onClose = vi.fn();
      mockCreateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      renderWithQueryClient(
        <AddServiceModal isOpen onClose={onClose} categories={categories} />,
      );

      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), {
        target: { value: "Bảo trì định kỳ" },
      });
      fireEvent.change(screen.getByRole("combobox", { name: /Danh mục/i }), {
        target: { value: "cat-1" },
      });
      fireEvent.click(screen.getByLabelText("Disabled"));
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));

      await waitFor(() => {
        expect(mockCreateMutateAsync).toHaveBeenCalledTimes(1);
      });

      const sentPayload = mockCreateMutateAsync.mock.calls[0][0];
      expect(sentPayload).toEqual({
        name: "Bảo trì định kỳ",
        categoryId: "cat-1",
        description: null,
        iconUrl: null,
        isActive: false,
        suggestionGroups: null,
      });
      expect("basePriceMin" in sentPayload).toBe(false);
      expect("basePriceMax" in sentPayload).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("requires both prices for active service and blocks decimal or invalid range", () => {
      renderWithQueryClient(
        <AddServiceModal isOpen onClose={vi.fn()} categories={categories} />,
      );

      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), {
        target: { value: "Sửa máy lạnh" },
      });
      fireEvent.change(screen.getByRole("combobox", { name: /Danh mục/i }), {
        target: { value: "cat-1" },
      });

      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));
      expect(mockCreateMutateAsync).not.toHaveBeenCalled();
      expect(
        screen.getByText("Vui lòng nhập giá báo tối thiểu."),
      ).toBeInTheDocument();
      expect(
        screen.getByText("Vui lòng nhập giá tham khảo tối đa."),
      ).toBeInTheDocument();

      fireEvent.change(screen.getByLabelText(/Giá báo tối thiểu/i), {
        target: { value: "150000.5" },
      });
      fireEvent.change(screen.getByLabelText(/Giá tham khảo tối đa/i), {
        target: { value: "450000" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));
      expect(mockCreateMutateAsync).not.toHaveBeenCalled();
      expect(
        screen.getByText(/không chứa phần thập phân/i),
      ).toBeInTheDocument();

      fireEvent.change(screen.getByLabelText(/Giá báo tối thiểu/i), {
        target: { value: "500000" },
      });
      fireEvent.change(screen.getByLabelText(/Giá tham khảo tối đa/i), {
        target: { value: "450000" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));
      expect(mockCreateMutateAsync).not.toHaveBeenCalled();
      expect(
        screen.getByText(
          "Giá tham khảo tối đa phải lớn hơn giá báo tối thiểu.",
        ),
      ).toBeInTheDocument();
    });

    it("creates active service with valid integer VND prices and closes modal", async () => {
      const onClose = vi.fn();
      mockCreateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      renderWithQueryClient(
        <AddServiceModal isOpen onClose={onClose} categories={categories} />,
      );

      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), {
        target: { value: "Sửa điều hòa" },
      });
      fireEvent.change(screen.getByRole("combobox", { name: /Danh mục/i }), {
        target: { value: "cat-1" },
      });
      fireEvent.change(screen.getByLabelText(/Giá báo tối thiểu/i), {
        target: { value: "150000" },
      });
      fireEvent.change(screen.getByLabelText(/Giá tham khảo tối đa/i), {
        target: { value: "450000" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));

      await waitFor(() => {
        expect(mockCreateMutateAsync).toHaveBeenCalledTimes(1);
      });

      expect(mockCreateMutateAsync.mock.calls[0][0]).toEqual({
        name: "Sửa điều hòa",
        categoryId: "cat-1",
        description: null,
        iconUrl: null,
        isActive: true,
        basePriceMin: 150000,
        basePriceMax: 450000,
        suggestionGroups: null,
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("reuses uploaded image URL when retrying AddServiceModal after failed POST (P3-01)", async () => {
      const onClose = vi.fn();
      const file = new File(["add-img"], "add-icon.png", { type: "image/png" });

      mockUploadMutateAsync.mockResolvedValueOnce({
        payload: { data: { url: "https://cdn.example.com/add-icon.png" } },
      });
      mockCreateMutateAsync
        .mockRejectedValueOnce(
          new HttpError({
            status: 400,
            payload: {
              code: "VALIDATION_ERROR",
              message: "Dữ liệu không hợp lệ",
              data: { fieldErrors: { name: "Tên không hợp lệ" } },
            },
          }),
        )
        .mockResolvedValueOnce({ payload: { data: {} } });

      const { container } = renderWithQueryClient(
        <AddServiceModal isOpen onClose={onClose} categories={categories} />,
      );

      const fileInput = container.querySelector(
        'input[type="file"]',
      ) as HTMLInputElement;
      fireEvent.change(fileInput, { target: { files: [file] } });
      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), {
        target: { value: "Dịch vụ thử" },
      });
      fireEvent.change(screen.getByRole("combobox", { name: /Danh mục/i }), {
        target: { value: "cat-1" },
      });
      fireEvent.change(screen.getByLabelText(/Giá báo tối thiểu/i), {
        target: { value: "100000" },
      });
      fireEvent.change(screen.getByLabelText(/Giá tham khảo tối đa/i), {
        target: { value: "300000" },
      });

      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));
      await waitFor(() => {
        expect(mockCreateMutateAsync).toHaveBeenCalledTimes(1);
      });
      expect(mockUploadMutateAsync).toHaveBeenCalledTimes(1);

      // Fix name & retry submit -> uploadImage must NOT run a second time
      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), {
        target: { value: "Dịch vụ hợp lệ" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));

      await waitFor(() => {
        expect(mockCreateMutateAsync).toHaveBeenCalledTimes(2);
      });
      expect(mockUploadMutateAsync).toHaveBeenCalledTimes(1);
      expect(mockCreateMutateAsync.mock.calls[1][0]).toMatchObject({
        name: "Dịch vụ hợp lệ",
        iconUrl: "https://cdn.example.com/add-icon.png",
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe("EditServiceModal minimal PATCH & 409 Conflict flow (P2-01, P2-02, P2-03, P3-02)", () => {
    it("displays edit scope note and skips calling PATCH when nothing changed", () => {
      const onClose = vi.fn();

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onClose}
          service={configuredService}
          categories={categories}
        />,
      );

      expect(
        screen.getByText(
          /Giá tối thiểu mới chỉ áp dụng cho các yêu cầu dịch vụ được đăng sau khi cập nhật/i,
        ),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      expect(mockUpdateMutateAsync).not.toHaveBeenCalled();
      expect(mockUploadMutateAsync).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("sends minimal PATCH with only basePriceMin when only Min changes (no metadata or iconUrl)", async () => {
      const onClose = vi.fn();
      mockUpdateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onClose}
          service={configuredService}
          categories={categories}
        />,
      );

      fireEvent.change(screen.getByLabelText(/Giá báo tối thiểu/i), {
        target: { value: "200000" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
      });

      expect(mockUpdateMutateAsync.mock.calls[0][0]).toEqual({
        id: configuredService.id,
        body: { basePriceMin: 200000 },
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("handles 409 concurrent conflict: blocks submit, fetches latest baseline, preserves Min, syncs untouched Max, and avoids overwriting untouched Max after confirmation", async () => {
      const onClose = vi.fn();
      const onServiceRefreshed = vi.fn();

      const latestFromServer: ServiceItem = {
        ...configuredService,
        basePriceMin: "150000",
        basePriceMax: "600000",
        updatedAt: "2026-01-03T00:00:00.000Z",
      };

      mockUpdateMutateAsync.mockRejectedValueOnce(
        new HttpError({
          status: 409,
          payload: {
            code: "CONFLICT",
            message: "Dịch vụ vừa được quản trị viên khác cập nhật giá.",
          },
        }),
      );
      mockDetailApi.mockResolvedValueOnce({
        payload: { data: latestFromServer },
      });

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onClose}
          service={configuredService}
          categories={categories}
          onServiceRefreshed={onServiceRefreshed}
        />,
      );

      const minInput = screen.getByLabelText(
        /Giá báo tối thiểu/i,
      ) as HTMLInputElement;
      const maxInput = screen.getByLabelText(
        /Giá tham khảo tối đa/i,
      ) as HTMLInputElement;
      const submitBtn = screen.getByRole("button", { name: "Lưu thay đổi" });

      // Admin A edits ONLY basePriceMin to 250000
      fireEvent.change(minInput, { target: { value: "250000" } });
      fireEvent.click(submitBtn);

      // 1) Fetches latest service detail, does NOT auto-retry mutation
      await waitFor(() => {
        expect(mockDetailApi).toHaveBeenCalledWith(configuredService.id);
      });
      expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
      expect(onServiceRefreshed).toHaveBeenCalledWith(latestFromServer);

      // 2) Displays latest server values, keeps Min=250000, updates untouched Max=600000
      expect(await screen.findByText("600.000 ₫")).toBeInTheDocument();
      expect(minInput.value).toBe("250000");
      expect(maxInput.value).toBe("600000");

      // 3) Blocks re-submission until Admin explicitly checks confirmation
      expect(submitBtn).toBeDisabled();
      fireEvent.click(submitBtn);
      expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);

      // 4) Admin checks confirmation and submits -> PATCH sends ONLY basePriceMin: 250000 (does not overwrite 600000)
      mockUpdateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });
      fireEvent.click(
        screen.getByLabelText(
          /Tôi đã xem dữ liệu mới nhất trên hệ thống và xác nhận lưu/i,
        ),
      );
      expect(submitBtn).not.toBeDisabled();

      fireEvent.click(submitBtn);
      await waitFor(() => {
        expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(2);
      });

      expect(mockUpdateMutateAsync.mock.calls[1][0]).toEqual({
        id: configuredService.id,
        body: { basePriceMin: 250000 },
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("handles failed detail fetch on 409 conflict: preserves user input, keeps submit blocked, and allows retry reload", async () => {
      mockUpdateMutateAsync.mockRejectedValueOnce(
        new HttpError({
          status: 409,
          payload: {
            code: "CONFLICT",
            message: "Xung đột cập nhật giá.",
          },
        }),
      );
      mockDetailApi.mockRejectedValueOnce(
        new HttpError({
          status: 500,
          payload: { message: "Lỗi kết nối máy chủ" },
        }),
      );

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={vi.fn()}
          service={configuredService}
          categories={categories}
        />,
      );

      const minInput = screen.getByLabelText(
        /Giá báo tối thiểu/i,
      ) as HTMLInputElement;
      const submitBtn = screen.getByRole("button", { name: "Lưu thay đổi" });

      fireEvent.change(minInput, { target: { value: "260000" } });
      fireEvent.click(submitBtn);

      expect(
        await screen.findByText("Lỗi kết nối máy chủ"),
      ).toBeInTheDocument();
      expect(submitBtn).toBeDisabled();
      expect(minInput.value).toBe("260000");

      // Retry reload succeeds -> loads latest baseline & lets Admin proceed
      const latestLowerMax: ServiceItem = {
        ...configuredService,
        basePriceMax: "240000",
      };
      mockDetailApi.mockResolvedValueOnce({
        payload: { data: latestLowerMax },
      });

      fireEvent.click(
        screen.getByRole("button", { name: /Tải lại dữ liệu mới nhất/i }),
      );

      // Re-validates combined range after baseline update: 260000 > 240000!
      expect(
        await screen.findByText(
          "Giá tham khảo tối đa phải lớn hơn giá báo tối thiểu.",
        ),
      ).toBeInTheDocument();
      expect(minInput.value).toBe("260000");
    });

    it("distinguishes 409 duplicate service name from concurrent price conflict", async () => {
      mockUpdateMutateAsync.mockRejectedValueOnce(
        new HttpError({
          status: 409,
          payload: {
            statusCode: 409,
            code: "CONFLICT",
            message: "Service 'Sửa máy lạnh' already exists in this category",
          },
        }),
      );

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={vi.fn()}
          service={configuredService}
          categories={categories}
        />,
      );

      const nameInput = screen.getByLabelText(/Tên dịch vụ/i) as HTMLInputElement;
      fireEvent.change(nameInput, { target: { value: "Sửa máy lạnh Pro" } });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(nameInput).toHaveAttribute("aria-invalid", "true");
      });

      expect(
        document.getElementById("edit-service-name-error"),
      ).toHaveTextContent(
        "Service 'Sửa máy lạnh' already exists in this category",
      );
      expect(mockDetailApi).not.toHaveBeenCalled();
      expect(
        screen.queryByText("Xung đột dữ liệu cập nhật"),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Lưu thay đổi" }),
      ).not.toBeDisabled();
    });

    it("pre-fills prices and allows editing metadata on legacy service omitting prices and isActive", async () => {
      const onClose = vi.fn();
      mockUpdateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      const activeLegacy: ServiceItem = {
        ...legacyDisabledService,
        isActive: true,
      };

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onClose}
          service={activeLegacy}
          categories={categories}
        />,
      );

      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), {
        target: { value: "Thông tắc cống cập nhật" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
      });

      const callArg = mockUpdateMutateAsync.mock.calls[0][0];
      expect(callArg.body).toEqual({
        name: "Thông tắc cống cập nhật",
      });
      expect("basePriceMin" in callArg.body).toBe(false);
      expect("basePriceMax" in callArg.body).toBe(false);
      expect("isActive" in callArg.body).toBe(false);
      expect("iconUrl" in callArg.body).toBe(false);
      await waitFor(() => {
        expect(onClose).toHaveBeenCalledTimes(1);
      });
    });

    it("blocks activating legacy service missing prices and sends complete pair when filled", async () => {
      const onClose = vi.fn();
      mockUpdateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onClose}
          service={legacyDisabledService}
          categories={categories}
        />,
      );

      fireEvent.click(screen.getByLabelText("Active"));
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      expect(mockUpdateMutateAsync).not.toHaveBeenCalled();
      expect(
        screen.getByText("Vui lòng nhập giá báo tối thiểu."),
      ).toBeInTheDocument();

      fireEvent.change(screen.getByLabelText(/Giá báo tối thiểu/i), {
        target: { value: "120000" },
      });
      fireEvent.change(screen.getByLabelText(/Giá tham khảo tối đa/i), {
        target: { value: "350000" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
      });

      expect(mockUpdateMutateAsync.mock.calls[0][0]).toEqual({
        id: legacyDisabledService.id,
        body: {
          isActive: true,
          basePriceMin: 120000,
          basePriceMax: 350000,
        },
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("blocks clearing previously configured prices", () => {
      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={vi.fn()}
          service={configuredService}
          categories={categories}
        />,
      );

      fireEvent.change(screen.getByLabelText(/Giá báo tối thiểu/i), {
        target: { value: "" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      expect(mockUpdateMutateAsync).not.toHaveBeenCalled();
      expect(
        screen.getByText("Vui lòng nhập giá báo tối thiểu."),
      ).toBeInTheDocument();
    });

    it("sends only iconUrl in PATCH when replacing service image without modifying other fields", async () => {
      const onClose = vi.fn();
      mockUploadMutateAsync.mockResolvedValueOnce({
        payload: { data: { url: "https://cdn.example.com/new-icon.png" } },
      });
      mockUpdateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      const { container } = renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onClose}
          service={configuredService}
          categories={categories}
        />,
      );

      const fileInput = container.querySelector(
        'input[type="file"]',
      ) as HTMLInputElement;
      const file = new File(["img"], "icon.png", { type: "image/png" });
      fireEvent.change(fileInput, { target: { files: [file] } });

      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
      });

      expect(mockUploadMutateAsync).toHaveBeenCalledWith(file);
      expect(mockUpdateMutateAsync.mock.calls[0][0]).toEqual({
        id: configuredService.id,
        body: {
          iconUrl: "https://cdn.example.com/new-icon.png",
        },
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("refreshes baseline and syncs untouched max when stale max + partial min PATCH returns 400 INVALID_CATALOG_PRICE_RANGE (P2-02)", async () => {
      const onClose = vi.fn();
      const onServiceRefreshed = vi.fn();
      const latestStaleMaxService: ServiceItem = {
        ...configuredService,
        basePriceMin: "150000",
        basePriceMax: "300000",
      };

      mockUpdateMutateAsync.mockRejectedValueOnce(
        new HttpError({
          status: 400,
          payload: {
            statusCode: 400,
            code: "INVALID_CATALOG_PRICE_RANGE",
            message: "basePriceMin must be less than basePriceMax",
          },
        }),
      );
      mockDetailApi.mockResolvedValueOnce({
        payload: { data: latestStaleMaxService },
      });

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      });
      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onClose}
          service={configuredService}
          categories={categories}
          onServiceRefreshed={onServiceRefreshed}
        />,
        queryClient,
      );

      const minInput = screen.getByLabelText(
        /Giá báo tối thiểu/i,
      ) as HTMLInputElement;
      const maxInput = screen.getByLabelText(
        /Giá tham khảo tối đa/i,
      ) as HTMLInputElement;

      // User only edits min=350000 (valid vs stale 450000, invalid vs server 300000)
      fireEvent.change(minInput, { target: { value: "350000" } });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockDetailApi).toHaveBeenCalledWith(configuredService.id);
      });

      // Never auto-retries PATCH; refreshes query & baseline, keeps dirty min, syncs max=300000
      expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
      expect(mockUpdateMutateAsync.mock.calls[0][0]).toEqual({
        id: configuredService.id,
        body: { basePriceMin: 350000 },
      });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["services"] });
      expect(onServiceRefreshed).toHaveBeenCalledWith(latestStaleMaxService);
      expect(await screen.findByText("300.000 ₫")).toBeInTheDocument();
      expect(minInput.value).toBe("350000");
      expect(maxInput.value).toBe("300000");
      expect(
        screen.getByText(
          "Giá tham khảo tối đa phải lớn hơn giá báo tối thiểu.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Lưu thay đổi" }),
      ).toBeDisabled();
      expect(onClose).not.toHaveBeenCalled();
    });

    it("shows normal validation error without conflict lock when 400 INVALID_CATALOG_PRICE_RANGE occurs with unchanged baseline (P2-02)", async () => {
      mockUpdateMutateAsync.mockRejectedValueOnce(
        new HttpError({
          status: 400,
          payload: {
            statusCode: 400,
            code: "INVALID_CATALOG_PRICE_RANGE",
            message: "Khoảng giá không đạt quy định danh mục.",
          },
        }),
      );
      mockDetailApi.mockResolvedValueOnce({
        payload: { data: configuredService },
      });

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={vi.fn()}
          service={configuredService}
          categories={categories}
        />,
      );

      const minInput = screen.getByLabelText(
        /Giá báo tối thiểu/i,
      ) as HTMLInputElement;
      fireEvent.change(minInput, { target: { value: "200000" } });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockDetailApi).toHaveBeenCalledWith(configuredService.id);
      });

      expect(
        document.getElementById("edit-base-price-max-error"),
      ).toHaveTextContent("Khoảng giá không đạt quy định danh mục.");
      expect(
        screen.queryByText("Xung đột dữ liệu cập nhật"),
      ).not.toBeInTheDocument();
      expect(minInput.value).toBe("200000");
      expect(
        screen.getByRole("button", { name: "Lưu thay đổi" }),
      ).not.toBeDisabled();
    });

    it("preserves range-error context when initial detail fetch fails and retry reload returns unchanged baseline (P2-02)", async () => {
      mockUpdateMutateAsync.mockRejectedValueOnce(
        new HttpError({
          status: 400,
          payload: {
            statusCode: 400,
            code: "INVALID_CATALOG_PRICE_RANGE",
            message: "Khoảng giá không đạt quy định danh mục.",
          },
        }),
      );
      mockDetailApi
        .mockRejectedValueOnce(
          new HttpError({
            status: 500,
            payload: { message: "Lỗi kết nối khi tải chi tiết" },
          }),
        )
        .mockResolvedValueOnce({
          payload: { data: configuredService },
        });

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={vi.fn()}
          service={configuredService}
          categories={categories}
        />,
      );

      const minInput = screen.getByLabelText(
        /Giá báo tối thiểu/i,
      ) as HTMLInputElement;
      const submitBtn = screen.getByRole("button", { name: "Lưu thay đổi" });

      fireEvent.change(minInput, { target: { value: "200000" } });
      fireEvent.click(submitBtn);

      expect(
        await screen.findByText("Lỗi kết nối khi tải chi tiết"),
      ).toBeInTheDocument();
      expect(submitBtn).toBeDisabled();
      expect(minInput.value).toBe("200000");

      fireEvent.click(
        screen.getByRole("button", { name: /Tải lại dữ liệu mới nhất/i }),
      );

      await waitFor(() => {
        expect(mockDetailApi).toHaveBeenCalledTimes(2);
      });

      expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
      expect(
        document.getElementById("edit-base-price-max-error"),
      ).toHaveTextContent("Khoảng giá không đạt quy định danh mục.");
      expect(
        screen.queryByText("Xung đột dữ liệu cập nhật"),
      ).not.toBeInTheDocument();
      expect(minInput.value).toBe("200000");
      expect(submitBtn).not.toBeDisabled();
    });

    it("syncs changed baseline and keeps dirty input when retry reload after failed detail fetch returns updated server prices (P2-02)", async () => {
      const onServiceRefreshed = vi.fn();
      const latestChanged: ServiceItem = {
        ...configuredService,
        basePriceMin: "150000",
        basePriceMax: "300000",
      };

      mockUpdateMutateAsync.mockRejectedValueOnce(
        new HttpError({
          status: 400,
          payload: {
            statusCode: 400,
            code: "INVALID_CATALOG_PRICE_RANGE",
            message: "basePriceMin must be less than basePriceMax",
          },
        }),
      );
      mockDetailApi
        .mockRejectedValueOnce(
          new HttpError({
            status: 500,
            payload: { message: "Lỗi mạng tạm thời" },
          }),
        )
        .mockResolvedValueOnce({
          payload: { data: latestChanged },
        });

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={vi.fn()}
          service={configuredService}
          categories={categories}
          onServiceRefreshed={onServiceRefreshed}
        />,
      );

      const minInput = screen.getByLabelText(
        /Giá báo tối thiểu/i,
      ) as HTMLInputElement;
      const maxInput = screen.getByLabelText(
        /Giá tham khảo tối đa/i,
      ) as HTMLInputElement;
      const submitBtn = screen.getByRole("button", { name: "Lưu thay đổi" });

      fireEvent.change(minInput, { target: { value: "350000" } });
      fireEvent.click(submitBtn);

      expect(await screen.findByText("Lỗi mạng tạm thời")).toBeInTheDocument();
      expect(submitBtn).toBeDisabled();

      fireEvent.click(
        screen.getByRole("button", { name: /Tải lại dữ liệu mới nhất/i }),
      );

      await waitFor(() => {
        expect(onServiceRefreshed).toHaveBeenCalledWith(latestChanged);
      });

      expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
      expect(minInput.value).toBe("350000");
      expect(maxInput.value).toBe("300000");
      expect(screen.getByText("300.000 ₫")).toBeInTheDocument();
      expect(
        screen.getByText(
          "Giá tham khảo tối đa phải lớn hơn giá báo tối thiểu.",
        ),
      ).toBeInTheDocument();
      expect(submitBtn).toBeDisabled();
    });

    it("caches uploaded image URL across 409 conflict retry and invalidates cache when selecting a different file (P3-01)", async () => {
      const onClose = vi.fn();
      const fileA = new File(["img-a"], "icon-a.png", { type: "image/png" });
      const fileB = new File(["img-b"], "icon-b.png", { type: "image/png" });

      mockUploadMutateAsync.mockResolvedValueOnce({
        payload: { data: { url: "https://cdn.example.com/icon-a.png" } },
      });
      mockUpdateMutateAsync.mockRejectedValueOnce(
        new HttpError({
          status: 409,
          payload: {
            code: "CONFLICT",
            message: "Dịch vụ vừa được cập nhật bởi quản trị viên khác.",
          },
        }),
      );
      mockDetailApi.mockResolvedValueOnce({
        payload: {
          data: {
            ...configuredService,
            basePriceMax: "500000",
          },
        },
      });

      const { container } = renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onClose}
          service={configuredService}
          categories={categories}
        />,
      );

      const fileInput = container.querySelector(
        'input[type="file"]',
      ) as HTMLInputElement;
      fireEvent.change(fileInput, { target: { files: [fileA] } });

      // Attempt 1: uploads fileA once, PATCH throws 409
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockDetailApi).toHaveBeenCalledWith(configuredService.id);
      });
      expect(mockUploadMutateAsync).toHaveBeenCalledTimes(1);
      expect(mockUploadMutateAsync).toHaveBeenCalledWith(fileA);

      // Confirm conflict baseline and retry with same fileA -> reuses cached URL, NO second upload
      fireEvent.click(
        screen.getByLabelText(
          /Tôi đã xem dữ liệu mới nhất trên hệ thống và xác nhận lưu/i,
        ),
      );
      mockUpdateMutateAsync.mockRejectedValueOnce(
        new HttpError({
          status: 400,
          payload: {
            code: "VALIDATION_ERROR",
            message: "Thử lỗi lần hai để kiểm tra đổi file",
          },
        }),
      );

      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(2);
      });
      expect(mockUploadMutateAsync).toHaveBeenCalledTimes(1);
      expect(mockUpdateMutateAsync.mock.calls[1][0]).toEqual({
        id: configuredService.id,
        body: { iconUrl: "https://cdn.example.com/icon-a.png" },
      });

      // Selecting a different file invalidates cache and uploads fileB
      mockUploadMutateAsync.mockResolvedValueOnce({
        payload: { data: { url: "https://cdn.example.com/icon-b.png" } },
      });
      mockUpdateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      fireEvent.change(fileInput, { target: { files: [fileB] } });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(3);
      });
      expect(mockUploadMutateAsync).toHaveBeenCalledTimes(2);
      expect(mockUploadMutateAsync).toHaveBeenLastCalledWith(fileB);
      expect(mockUpdateMutateAsync.mock.calls[2][0]).toEqual({
        id: configuredService.id,
        body: { iconUrl: "https://cdn.example.com/icon-b.png" },
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe("Service suggestionGroups inherit vs override UI (HG-95)", () => {
    it("shows inherited parent category preview on AddServiceModal and supports JSON quick-paste override", async () => {
      const onClose = vi.fn();
      mockCreateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      renderWithQueryClient(
        <AddServiceModal isOpen onClose={onClose} categories={categories} />,
      );

      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), {
        target: { value: "Sửa máy lạnh inverter" },
      });
      fireEvent.change(screen.getByRole("combobox", { name: /Danh mục/i }), {
        target: { value: "cat-1" },
      });
      fireEvent.change(screen.getByLabelText(/Giá báo tối thiểu/i), {
        target: { value: "150000" },
      });
      fireEvent.change(screen.getByLabelText(/Giá tham khảo tối đa/i), {
        target: { value: "450000" },
      });

      expect(
        screen.getByText(/Đang kế thừa từ danh mục: Điện lạnh/i),
      ).toBeInTheDocument();
      expect(screen.getByText("Không lạnh / yếu lạnh")).toBeInTheDocument();

      fireEvent.click(
        screen.getByRole("radio", { name: "Cấu hình riêng" }),
      );
      fireEvent.click(screen.getByRole("button", { name: /Dán JSON/i }));
      fireEvent.change(screen.getByLabelText(/Dán mảng JSON suggestionGroups/i), {
        target: {
          value: JSON.stringify([
            {
              key: "severity",
              label: "Mức độ",
              descriptionPrefix: "Mức độ",
              selectionMode: "multiple",
              options: ["Bình thường", "Khẩn cấp"],
            },
          ]),
        },
      });
      fireEvent.click(screen.getByRole("button", { name: "Áp dụng JSON" }));

      expect(screen.getByText("Khẩn cấp")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));
      await waitFor(() => {
        expect(mockCreateMutateAsync).toHaveBeenCalledTimes(1);
      });

      expect(mockCreateMutateAsync.mock.calls[0][0].suggestionGroups).toEqual([
        {
          key: "severity",
          label: "Mức độ",
          descriptionPrefix: "Mức độ",
          selectionMode: "multiple",
          options: ["Bình thường", "Khẩn cấp"],
        },
      ]);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("sends suggestionGroups: null in PATCH when clicking 'Dùng mặc định danh mục' on EditServiceModal", async () => {
      const onClose = vi.fn();
      mockUpdateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      const overriddenService: ServiceItem = {
        ...configuredService,
        suggestionGroups: [
          {
            key: "issue",
            label: "Lỗi riêng",
            selectionMode: "single",
            options: ["Lỗi bo mạch"],
          },
        ],
      };

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onClose}
          service={overriddenService}
          categories={categories}
        />,
      );

      expect(screen.getByDisplayValue("Lỗi riêng")).toBeInTheDocument();
      expect(screen.getByText("Lỗi bo mạch")).toBeInTheDocument();

      fireEvent.click(
        screen.getByRole("radio", { name: "Mặc định danh mục" }),
      );

      expect(
        screen.getByText(/Đang kế thừa từ danh mục: Điện lạnh/i),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
      });

      expect(mockUpdateMutateAsync.mock.calls[0][0]).toEqual({
        id: overriddenService.id,
        body: { suggestionGroups: null },
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("displays inherited vs overridden suggestionGroups status in DetailServiceModal", () => {
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isError: false,
        data: {
          ...configuredService,
          suggestionGroups: null,
          category: {
            id: "cat-1",
            name: "Điện lạnh",
            imageUrl: null,
            suggestionGroups: categories[0].suggestionGroups,
          },
        },
      });

      const { rerender } = renderWithQueryClient(
        <DetailServiceModal
          isOpen
          onClose={vi.fn()}
          service={configuredService}
          categories={categories}
          onEdit={vi.fn()}
        />,
      );

      expect(
        screen.getByText("Đang kế thừa từ danh mục"),
      ).toBeInTheDocument();
      expect(screen.getByText("Không lạnh / yếu lạnh")).toBeInTheDocument();

      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isError: false,
        data: {
          ...configuredService,
          suggestionGroups: [
            {
              key: "custom_group",
              label: "Nhóm riêng",
              selectionMode: "multiple",
              options: ["Chip riêng"],
            },
          ],
        },
      });

      rerender(
        <QueryClientProvider client={new QueryClient()}>
          <DetailServiceModal
            isOpen
            onClose={vi.fn()}
            service={configuredService}
            categories={categories}
            onEdit={vi.fn()}
          />
        </QueryClientProvider>,
      );

      expect(screen.getByText("Cấu hình riêng")).toBeInTheDocument();
      expect(screen.getByText("Chip riêng")).toBeInTheDocument();
    });

    it("does not fall back to stale categories list when serviceDetail.category.suggestionGroups is explicitly null", () => {
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isError: false,
        data: {
          ...configuredService,
          suggestionGroups: null,
          category: {
            id: "cat-1",
            name: "Điện lạnh",
            imageUrl: null,
            suggestionGroups: null,
          },
        },
      });

      renderWithQueryClient(
        <DetailServiceModal
          isOpen
          onClose={vi.fn()}
          service={configuredService}
          categories={categories}
          onEdit={vi.fn()}
        />,
      );

      expect(
        screen.getByText("Đang kế thừa từ danh mục"),
      ).toBeInTheDocument();
      expect(
        screen.getByText("Danh mục cha chưa cấu hình bộ gợi ý mặc định."),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("Không lạnh / yếu lạnh"),
      ).not.toBeInTheDocument();
    });

    it("blocks EditServiceModal submit on pending chip input even without other changes", async () => {
      const onCloseEdit = vi.fn();
      mockUpdateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      const overriddenService: ServiceItem = {
        ...configuredService,
        suggestionGroups: [
          {
            key: "issue",
            label: "Lỗi riêng",
            selectionMode: "single",
            options: ["Lỗi bo mạch"],
          },
        ],
      };

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onCloseEdit}
          service={overriddenService}
          categories={categories}
        />,
      );

      // Type a pending chip without clicking "Thêm", without other field changes
      const editChipInput = screen.getByLabelText(/Danh sách lựa chọn/i);
      fireEvent.change(editChipInput, { target: { value: "Chập điện" } });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      expect(mockUpdateMutateAsync).not.toHaveBeenCalled();
      expect(onCloseEdit).not.toHaveBeenCalled();
      expect(
        screen.getByText(/Nhóm thứ 1 còn chip gợi ý chưa được thêm/i),
      ).toBeInTheDocument();
      expect(editChipInput).toHaveValue("Chập điện");

      // Commit chip with Enter then submit succeeds with updated chip list
      fireEvent.keyDown(editChipInput, { key: "Enter" });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
      });
      expect(mockUpdateMutateAsync.mock.calls[0][0].body.suggestionGroups).toEqual([
        {
          key: "issue",
          label: "Lỗi riêng",
          selectionMode: "single",
          options: ["Lỗi bo mạch", "Chập điện"],
        },
      ]);
      expect(onCloseEdit).toHaveBeenCalledTimes(1);
    });

    it("blocks AddServiceModal submit on pending chip in custom mode and ignores it when switching to inherit", async () => {
      const onCloseAdd = vi.fn();
      mockCreateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      renderWithQueryClient(
        <AddServiceModal isOpen onClose={onCloseAdd} categories={categories} />,
      );

      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), {
        target: { value: "Bảo trì tủ lạnh" },
      });
      fireEvent.change(screen.getByRole("combobox", { name: /Danh mục/i }), {
        target: { value: "cat-1" },
      });
      fireEvent.change(screen.getByLabelText(/Giá báo tối thiểu/i), {
        target: { value: "100000" },
      });
      fireEvent.change(screen.getByLabelText(/Giá tham khảo tối đa/i), {
        target: { value: "200000" },
      });

      fireEvent.click(
        screen.getByRole("radio", { name: "Cấu hình riêng" }),
      );
      fireEvent.click(screen.getByRole("button", { name: /Thêm nhóm gợi ý/i }));
      fireEvent.change(screen.getByLabelText(/Tên nhóm \*/i), {
        target: { value: "Tình trạng" },
      });
      fireEvent.change(screen.getByLabelText(/Mã nhóm \(Key\)/i), {
        target: { value: "issue" },
      });
      fireEvent.change(screen.getByLabelText(/Danh sách lựa chọn/i), {
        target: { value: "Không đông đá" },
      });

      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));
      expect(mockCreateMutateAsync).not.toHaveBeenCalled();
      expect(
        screen.getByText(/Nhóm thứ 1 còn chip gợi ý chưa được thêm/i),
      ).toBeInTheDocument();

      // Switch back to inherit -> should clear block and submit suggestionGroups: null
      fireEvent.click(
        screen.getByRole("radio", { name: "Mặc định danh mục" }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));

      await waitFor(() => {
        expect(mockCreateMutateAsync).toHaveBeenCalledTimes(1);
      });
      expect(mockCreateMutateAsync.mock.calls[0][0].suggestionGroups).toBeNull();
      expect(onCloseAdd).toHaveBeenCalledTimes(1);
    });

    it("keeps inherited preview consistent across DetailServiceModal and EditServiceModal (P2-06)", () => {
      const freshGroupsB = [
        {
          key: "issue",
          label: "Nhóm mới từ API",
          selectionMode: "single" as const,
          options: ["Option B mới nhất"],
        },
      ];
      const freshDetail: ServiceItem = {
        ...configuredService,
        suggestionGroups: null,
        category: {
          id: "cat-1",
          name: "Điện lạnh",
          imageUrl: null,
          suggestionGroups: freshGroupsB,
        },
      };
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isError: false,
        dataUpdatedAt: 2000,
        data: freshDetail,
      });

      const onEdit = vi.fn();
      const { unmount } = renderWithQueryClient(
        <DetailServiceModal
          isOpen
          onClose={vi.fn()}
          service={configuredService}
          categories={categories}
          categoriesUpdatedAt={1000}
          onEdit={onEdit}
        />,
      );

      expect(screen.getByText("Option B mới nhất")).toBeInTheDocument();
      expect(screen.queryByText("Không lạnh / yếu lạnh")).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Chỉnh sửa" }));
      expect(onEdit).toHaveBeenCalledWith(freshDetail);
      unmount();

      // Open EditServiceModal with Detail's service and older categories cache (A)
      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={vi.fn()}
          service={freshDetail}
          categories={categories}
          categoriesUpdatedAt={1000}
        />,
      );

      expect(screen.getByText("Option B mới nhất")).toBeInTheDocument();
      expect(screen.queryByText("Không lạnh / yếu lạnh")).not.toBeInTheDocument();
    });

    it("uses newer category data over older service snapshot, respects explicit null, and updates preview on category switch (P2-06)", () => {
      // 1. Detail explicitly sets category.suggestionGroups: null while cache has A -> Edit shows empty
      const clearedCategoryService: ServiceItem = {
        ...configuredService,
        suggestionGroups: null,
        category: {
          id: "cat-1",
          name: "Điện lạnh",
          imageUrl: null,
          suggestionGroups: null,
        },
      };
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isError: false,
        dataUpdatedAt: 2000,
        data: clearedCategoryService,
      });

      const { unmount } = renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={vi.fn()}
          service={clearedCategoryService}
          categories={categories}
          categoriesUpdatedAt={1000}
        />,
      );
      expect(
        screen.getByText(/Danh mục cha chưa cấu hình bộ gợi ý mặc định/i),
      ).toBeInTheDocument();
      expect(screen.queryByText("Không lạnh / yếu lạnh")).not.toBeInTheDocument();
      unmount();

      // 2. Category list / categoryDetail is NEWER (3000 > 2000) -> newer category C wins
      const newerCategories: ServiceCategory[] = [
        {
          id: "cat-1",
          name: "Điện lạnh",
          suggestionGroups: [
            {
              key: "severity",
              label: "Cập nhật mới",
              selectionMode: "single",
              options: ["Chip C mới hơn"],
            },
          ],
        },
        {
          id: "cat-2",
          name: "Điện nước",
          suggestionGroups: [
            {
              key: "pipe",
              label: "Ống nước",
              selectionMode: "single",
              options: ["Rò rỉ ống"],
            },
          ],
        },
      ];
      mockUseCategoryDetailQuery.mockImplementation((catId?: string) => ({
        isPending: false,
        isError: false,
        dataUpdatedAt: catId ? 3000 : 0,
        data: newerCategories.find((c) => c.id === catId),
      }));

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={vi.fn()}
          service={clearedCategoryService}
          categories={newerCategories}
          categoriesUpdatedAt={3000}
        />,
      );

      expect(screen.getByText("Chip C mới hơn")).toBeInTheDocument();

      // 3. Switching to another category updates preview to target category (cat-2)
      fireEvent.change(screen.getByRole("combobox", { name: /Danh mục/i }), {
        target: { value: "cat-2" },
      });
      expect(screen.getByText("Rò rỉ ống")).toBeInTheDocument();
      expect(screen.queryByText("Chip C mới hơn")).not.toBeInTheDocument();
    });

    it("preserves draft custom groups and pending chip text when toggling source back before saving (P3-09)", async () => {
      const onClose = vi.fn();
      mockUpdateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onClose}
          service={{
            ...configuredService,
            suggestionGroups: [
              {
                key: "issue",
                label: "Lỗi riêng",
                selectionMode: "single",
                options: ["Lỗi bo mạch"],
              },
            ],
          }}
          categories={categories}
        />,
      );

      const chipInput = screen.getByLabelText(/Danh sách lựa chọn/i);
      fireEvent.change(chipInput, { target: { value: "Chờ thêm" } });

      // Toggle to inherit then back to custom -> pending chip restored
      fireEvent.click(
        screen.getByRole("radio", { name: "Mặc định danh mục" }),
      );
      fireEvent.click(
        screen.getByRole("radio", { name: "Cấu hình riêng" }),
      );
      expect(screen.getByLabelText(/Danh sách lựa chọn/i)).toHaveValue(
        "Chờ thêm",
      );

      // Toggle back to inherit and save -> submits suggestionGroups: null without blocking
      fireEvent.click(
        screen.getByRole("radio", { name: "Mặc định danh mục" }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
      });
      expect(mockUpdateMutateAsync.mock.calls[0][0].body).toEqual({
        suggestionGroups: null,
      });
    });

    it("blocks EditServiceModal and AddServiceModal submit when JSON is pasted without clicking 'Áp dụng JSON' (P2-01)", async () => {
      const onCloseEdit = vi.fn();
      mockUpdateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      const pendingJson = JSON.stringify([
        {
          key: "severity",
          label: "Mức độ mới",
          selectionMode: "multiple",
          options: ["Khẩn cấp"],
        },
      ]);

      const { unmount } = renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onCloseEdit}
          service={{
            ...configuredService,
            suggestionGroups: [
              {
                key: "issue",
                label: "Lỗi riêng",
                selectionMode: "single",
                options: ["Lỗi bo mạch"],
              },
            ],
          }}
          categories={categories}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: /Dán JSON/i }));
      const editTextarea = screen.getByLabelText(/Dán mảng JSON suggestionGroups/i);
      fireEvent.change(editTextarea, { target: { value: pendingJson } });

      // No other field changes -> must still block BEFORE no-changes early-return
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      expect(mockUpdateMutateAsync).not.toHaveBeenCalled();
      expect(onCloseEdit).not.toHaveBeenCalled();
      expect(editTextarea).toHaveValue(pendingJson);
      expect(screen.getAllByText(/chưa bấm "Áp dụng JSON"/i).length).toBeGreaterThanOrEqual(1);

      // Apply JSON and submit -> updates service with applied JSON
      fireEvent.click(screen.getByRole("button", { name: "Áp dụng JSON" }));
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
      });
      expect(mockUpdateMutateAsync.mock.calls[0][0].body.suggestionGroups).toEqual([
        {
          key: "severity",
          label: "Mức độ mới",
          selectionMode: "multiple",
          options: ["Khẩn cấp"],
        },
      ]);
      unmount();

      // AddServiceModal: unapplied JSON blocks in custom mode, ignores on switch to inherit
      const onCloseAdd = vi.fn();
      mockCreateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      renderWithQueryClient(
        <AddServiceModal isOpen onClose={onCloseAdd} categories={categories} />,
      );

      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), {
        target: { value: "Sửa máy giặt" },
      });
      fireEvent.change(screen.getByRole("combobox", { name: /Danh mục/i }), {
        target: { value: "cat-1" },
      });
      fireEvent.change(screen.getByLabelText(/Giá báo tối thiểu/i), {
        target: { value: "100000" },
      });
      fireEvent.change(screen.getByLabelText(/Giá tham khảo tối đa/i), {
        target: { value: "250000" },
      });
      fireEvent.click(screen.getByRole("radio", { name: "Cấu hình riêng" }));
      fireEvent.click(screen.getByRole("button", { name: /Dán JSON/i }));
      fireEvent.change(screen.getByLabelText(/Dán mảng JSON suggestionGroups/i), {
        target: { value: pendingJson },
      });
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));

      expect(mockCreateMutateAsync).not.toHaveBeenCalled();
      expect(screen.getAllByText(/chưa bấm "Áp dụng JSON"/i).length).toBeGreaterThanOrEqual(1);

      fireEvent.click(screen.getByRole("radio", { name: "Mặc định danh mục" }));
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));

      await waitFor(() => {
        expect(mockCreateMutateAsync).toHaveBeenCalledTimes(1);
      });
      expect(mockCreateMutateAsync.mock.calls[0][0].suggestionGroups).toBeNull();
    });

    it("syncs latest own suggestionGroups from serviceDetailQuery without losing dirty user edits, and blocks initial detail error/loading (P2-02)", async () => {
      const listServiceA: ServiceItem = {
        ...configuredService,
        suggestionGroups: [
          {
            key: "issue",
            label: "Nhóm từ list A",
            selectionMode: "single",
            options: ["Chip A"],
          },
        ],
      };
      const serverDetailB: ServiceItem = {
        ...configuredService,
        name: "Sửa máy lạnh (server mới)",
        suggestionGroups: [
          {
            key: "issue",
            label: "Nhóm từ detail B",
            selectionMode: "multiple",
            options: ["Chip B1", "Chip B2"],
          },
        ],
      };

      // 1. Initial detail error blocks submit on stale list A and provides retry
      const refetchDetail = vi.fn();
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isError: true,
        dataUpdatedAt: 0,
        data: undefined,
        refetch: refetchDetail,
      });

      const { unmount } = renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={vi.fn()}
          service={listServiceA}
          categories={categories}
        />,
      );

      expect(
        screen.getByText(/Không thể tải dữ liệu dịch vụ mới nhất từ hệ thống/i),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
      expect(refetchDetail).toHaveBeenCalledTimes(1);
      unmount();

      // 2. Fresh detail B syncs unedited form state (replacing list A) so PATCH diffs against B
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isError: false,
        dataUpdatedAt: 3000,
        data: serverDetailB,
      });
      mockUpdateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });

      const onCloseSynced = vi.fn();
      const { unmount: unmount2 } = renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onCloseSynced}
          service={listServiceA}
          categories={categories}
        />,
      );

      await waitFor(() => {
        expect(screen.getByDisplayValue("Nhóm từ detail B")).toBeInTheDocument();
      });
      expect(screen.getByText("Chip B1")).toBeInTheDocument();
      expect(screen.queryByDisplayValue("Nhóm từ list A")).not.toBeInTheDocument();

      // Edit only service name -> suggestionGroups matches B so minimal PATCH sends only name
      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), {
        target: { value: "Sửa máy lạnh inverter V2" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
      });
      expect(mockUpdateMutateAsync.mock.calls[0][0].body).toEqual({
        name: "Sửa máy lạnh inverter V2",
      });
      unmount2();

      // 3. If user already edited name/suggestions before late detail B arrives, dirty edits are preserved
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isError: false,
        dataUpdatedAt: 0,
        data: undefined,
      });

      const { rerender } = renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={vi.fn()}
          service={listServiceA}
          categories={categories}
        />,
      );

      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), {
        target: { value: "Tên admin đang gõ" },
      });
      fireEvent.change(screen.getByLabelText(/Danh sách lựa chọn/i), {
        target: { value: "Chip admin đang nhập" },
      });

      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isError: false,
        dataUpdatedAt: 4000,
        data: serverDetailB,
      });
      rerender(
        <QueryClientProvider client={new QueryClient()}>
          <EditServiceModal
            isOpen
            onClose={vi.fn()}
            service={listServiceA}
            categories={categories}
          />
        </QueryClientProvider>,
      );

      expect(screen.getByLabelText(/Tên dịch vụ/i)).toHaveValue(
        "Tên admin đang gõ",
      );
      expect(screen.getByLabelText(/Danh sách lựa chọn/i)).toHaveValue(
        "Chip admin đang nhập",
      );
      // Still keeps listA draft since user had pending chip edits
      expect(screen.getByDisplayValue("Nhóm từ list A")).toBeInTheDocument();
    });

    it("locks EditServiceModal while stale cache A is refetching, stays locked if initial refresh errors even with cache A, keeps confirmed session unlocked during background refetch, and resets on reopen/service switch (P2-02)", () => {
      const cachedA: ServiceItem = {
        ...configuredService,
        suggestionGroups: [
          {
            key: "issue",
            label: "Tình trạng A",
            selectionMode: "single",
            options: ["Không lạnh", "Kêu to"],
          },
        ],
      };
      const freshB: ServiceItem = {
        ...configuredService,
        suggestionGroups: [
          {
            key: "issue",
            label: "Tình trạng B",
            selectionMode: "single",
            options: ["Không lạnh", "Kêu to", "Chảy nước"],
          },
        ],
      };

      const refetchMock = vi.fn();

      // 1. Cached A + isFetching=true -> locks inputs and Save button, shows loading, no PATCH
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isFetching: true,
        isError: false,
        dataUpdatedAt: 1000,
        data: cachedA,
        refetch: refetchMock,
      });

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      });
      const { rerender } = render(
        <QueryClientProvider client={queryClient}>
          <EditServiceModal
            isOpen
            onClose={vi.fn()}
            service={configuredService}
            categories={categories}
          />
        </QueryClientProvider>,
      );

      expect(mockUseServiceDetailQuery).toHaveBeenCalledWith(
        configuredService.id,
        true,
        { refetchOnMount: "always" },
      );
      expect(
        screen.getByText(/Đang đồng bộ dữ liệu dịch vụ mới nhất từ hệ thống/i),
      ).toBeInTheDocument();
      expect(screen.getByLabelText(/Tên dịch vụ/i)).toBeDisabled();
      expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
      fireEvent.submit(
        screen.getByRole("button", { name: "Lưu thay đổi" }).closest("form")!,
      );
      expect(mockUpdateMutateAsync).not.toHaveBeenCalled();

      // 2. Initial refresh errors while cache A is still present -> stay locked, show error + Retry
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isFetching: false,
        isError: true,
        dataUpdatedAt: 1000,
        data: cachedA,
        refetch: refetchMock,
      });
      rerender(
        <QueryClientProvider client={queryClient}>
          <EditServiceModal
            isOpen
            onClose={vi.fn()}
            service={configuredService}
            categories={categories}
          />
        </QueryClientProvider>,
      );

      expect(
        screen.getByText(/Không thể tải dữ liệu dịch vụ mới nhất từ hệ thống/i),
      ).toBeInTheDocument();
      expect(screen.getByLabelText(/Tên dịch vụ/i)).toBeDisabled();
      expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
      expect(refetchMock).toHaveBeenCalledTimes(1);

      // 3. Retry in progress (isFetching=true) -> loading & still locked
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isFetching: true,
        isError: false,
        dataUpdatedAt: 1000,
        data: cachedA,
        refetch: refetchMock,
      });
      rerender(
        <QueryClientProvider client={queryClient}>
          <EditServiceModal
            isOpen
            onClose={vi.fn()}
            service={configuredService}
            categories={categories}
          />
        </QueryClientProvider>,
      );
      expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
      expect(
        screen.getByText(/Đang đồng bộ dữ liệu dịch vụ mới nhất từ hệ thống/i),
      ).toBeInTheDocument();

      // 4. Retry succeeds with fresh B -> unlocks form and shows B
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isFetching: false,
        isError: false,
        dataUpdatedAt: 2000,
        data: freshB,
        refetch: refetchMock,
      });
      rerender(
        <QueryClientProvider client={queryClient}>
          <EditServiceModal
            isOpen
            onClose={vi.fn()}
            service={configuredService}
            categories={categories}
          />
        </QueryClientProvider>,
      );

      expect(screen.getByLabelText(/Tên dịch vụ/i)).toBeEnabled();
      expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeEnabled();
      expect(screen.getByDisplayValue("Tình trạng B")).toBeInTheDocument();
      expect(screen.getByText("Chảy nước")).toBeInTheDocument();

      // 5. User edits name; later background refetch (isFetching=true) must NOT lock or overwrite draft
      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), {
        target: { value: "Tên đang chỉnh sửa" },
      });

      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isFetching: true,
        isError: false,
        dataUpdatedAt: 2000,
        data: freshB,
        refetch: refetchMock,
      });
      rerender(
        <QueryClientProvider client={queryClient}>
          <EditServiceModal
            isOpen
            onClose={vi.fn()}
            service={configuredService}
            categories={categories}
          />
        </QueryClientProvider>,
      );

      expect(screen.getByLabelText(/Tên dịch vụ/i)).toBeEnabled();
      expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeEnabled();
      expect(screen.getByLabelText(/Tên dịch vụ/i)).toHaveValue(
        "Tên đang chỉnh sửa",
      );

      // 6. Close and reopen modal -> confirmation resets, so fetching again locks form
      rerender(
        <QueryClientProvider client={queryClient}>
          <EditServiceModal
            isOpen={false}
            onClose={vi.fn()}
            service={configuredService}
            categories={categories}
          />
        </QueryClientProvider>,
      );
      rerender(
        <QueryClientProvider client={queryClient}>
          <EditServiceModal
            isOpen
            onClose={vi.fn()}
            service={configuredService}
            categories={categories}
          />
        </QueryClientProvider>,
      );

      expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
      expect(
        screen.getByText(/Đang đồng bộ dữ liệu dịch vụ mới nhất từ hệ thống/i),
      ).toBeInTheDocument();

      // 7. Switching to another service id while confirmed also requires fresh confirmation
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isFetching: false,
        isError: false,
        dataUpdatedAt: 2000,
        data: freshB,
        refetch: refetchMock,
      });
      rerender(
        <QueryClientProvider client={queryClient}>
          <EditServiceModal
            isOpen
            onClose={vi.fn()}
            service={configuredService}
            categories={categories}
          />
        </QueryClientProvider>,
      );
      expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeEnabled();

      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isFetching: true,
        isError: false,
        dataUpdatedAt: 1000,
        data: legacyDisabledService,
        refetch: refetchMock,
      });
      rerender(
        <QueryClientProvider client={queryClient}>
          <EditServiceModal
            isOpen
            onClose={vi.fn()}
            service={legacyDisabledService}
            categories={categories}
          />
        </QueryClientProvider>,
      );
      expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
    });

    it("distinguishes loading/error states vs explicit null for inherited preview (P3-01) and shows selectionMode in preview (P3-02)", () => {
      const refetchParent = vi.fn();
      const categoriesWithoutGroups: ServiceCategory[] = [
        { id: "cat-1", name: "Điện lạnh" },
      ];

      // Loading state -> does NOT falsely show "Danh mục cha chưa cấu hình"
      mockUseCategoryDetailQuery.mockReturnValue({
        isPending: true,
        isError: false,
        dataUpdatedAt: 0,
        data: undefined,
        refetch: refetchParent,
      });

      const { unmount } = renderWithQueryClient(
        <AddServiceModal
          isOpen
          onClose={vi.fn()}
          categories={categoriesWithoutGroups}
        />,
      );

      fireEvent.change(screen.getByRole("combobox", { name: /Danh mục/i }), {
        target: { value: "cat-1" },
      });
      expect(
        screen.getByText(/Đang tải bộ gợi ý mặc định từ danh mục cha/i),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("Danh mục cha chưa cấu hình bộ gợi ý mặc định."),
      ).not.toBeInTheDocument();
      unmount();

      // Error state -> shows error + retry button
      mockUseCategoryDetailQuery.mockReturnValue({
        isPending: false,
        isError: true,
        dataUpdatedAt: 0,
        data: undefined,
        refetch: refetchParent,
      });

      const { unmount: unmount2 } = renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={vi.fn()}
          service={configuredService}
          categories={categoriesWithoutGroups}
        />,
      );

      expect(
        screen.getByText(/Không thể tải bộ gợi ý mặc định từ danh mục cha/i),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
      expect(refetchParent).toHaveBeenCalledTimes(1);
      unmount2();

      // P3-02: preview shows selectionMode badge (Chọn một & Chọn nhiều)
      mockUseServiceDetailQuery.mockReturnValue({
        isPending: false,
        isError: false,
        dataUpdatedAt: 2000,
        data: {
          ...configuredService,
          suggestionGroups: [
            {
              key: "issue",
              label: "Tình trạng",
              options: ["Không lạnh"],
            },
            {
              key: "severity",
              label: "Mức độ",
              selectionMode: "multiple",
              options: ["Khẩn cấp"],
            },
          ],
        },
      });

      renderWithQueryClient(
        <DetailServiceModal
          isOpen
          onClose={vi.fn()}
          service={configuredService}
          categories={categories}
          onEdit={vi.fn()}
        />,
      );

      expect(screen.getByText("Chọn một")).toBeInTheDocument();
      expect(screen.getByText("Chọn nhiều")).toBeInTheDocument();
    });
  });
  describe("HG-111 Admin inspection fee UI", () => {
    it("creates service with explicit zero, and validates invalid fee before upload", async () => {
      mockCreateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });
      renderWithQueryClient(<AddServiceModal isOpen onClose={vi.fn()} categories={categories} />);
      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), { target: { value: "Khảo sát miễn phí" } });
      fireEvent.change(screen.getByRole("combobox", { name: /Danh mục/i }), { target: { value: "cat-1" } });
      fireEvent.change(screen.getByLabelText(/Giá báo tối thiểu/i), { target: { value: "150000" } });
      fireEvent.change(screen.getByLabelText(/Giá tham khảo tối đa/i), { target: { value: "450000" } });
      const fee = screen.getByLabelText("Phí khảo sát (VND)");
      fireEvent.change(fee, { target: { value: "-1" } });
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));
      expect(mockCreateMutateAsync).not.toHaveBeenCalled();
      expect(mockUploadMutateAsync).not.toHaveBeenCalled();
      expect(screen.getByText(/Phí khảo sát phải là số nguyên/)).toBeInTheDocument();
      fireEvent.change(fee, { target: { value: "0" } });
      expect(screen.getByText("Hiển thị: 0 ₫ (khảo sát miễn phí)")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));
      await waitFor(() => expect(mockCreateMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ inspectionFee: 0 })));
    });

    it("loads current zero fee and PATCHes only changed value", async () => {
      const service = { ...configuredService, inspectionFee: "0" };
      mockUpdateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });
      renderWithQueryClient(<EditServiceModal isOpen onClose={vi.fn()} service={service} categories={categories} />);
      const fee = screen.getByLabelText("Phí khảo sát (VND)");
      expect(fee).toHaveValue("0");
      fireEvent.change(fee, { target: { value: "" } });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
      expect(mockUpdateMutateAsync).not.toHaveBeenCalled();
      expect(screen.getByText(/Không thể xóa phí đã cấu hình/)).toBeInTheDocument();
      fireEvent.change(fee, { target: { value: "50000" } });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
      await waitFor(() => expect(mockUpdateMutateAsync).toHaveBeenCalledWith({ id: service.id, body: { inspectionFee: 50000 } }));
    });

    it("refreshes fee on conflict, preserves edited field and requires acknowledgment", async () => {
      const service = { ...configuredService, inspectionFee: "0" };
      const latest = { ...service, inspectionFee: "70000" };
      mockUpdateMutateAsync.mockRejectedValueOnce(new HttpError({ status: 409, payload: { code: "CONFLICT", message: "Dịch vụ vừa được cập nhật." } }));
      mockDetailApi.mockResolvedValueOnce({ payload: { data: latest } });
      mockUpdateMutateAsync.mockResolvedValueOnce({ payload: { data: {} } });
      renderWithQueryClient(<EditServiceModal isOpen onClose={vi.fn()} service={service} categories={categories} />);
      const fee = screen.getByLabelText("Phí khảo sát (VND)");
      fireEvent.change(fee, { target: { value: "50000" } });
      const save = screen.getByRole("button", { name: "Lưu thay đổi" });
      fireEvent.click(save);
      expect(await screen.findByText("70.000 ₫")).toBeInTheDocument();
      expect(fee).toHaveValue("50000");
      expect(save).toBeDisabled();
      fireEvent.click(screen.getByLabelText(/Tôi đã xem dữ liệu mới nhất trên hệ thống và xác nhận lưu/i));
      fireEvent.click(save);
      await waitFor(() => expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(2));
      expect(mockUpdateMutateAsync.mock.calls[1][0]).toEqual({ id: service.id, body: { inspectionFee: 50000 } });
    });

    it("renders zero as free rather than legacy or invalid on service detail", () => {
      const service = { ...configuredService, inspectionFee: "0" };
      renderWithQueryClient(<DetailServiceModal isOpen onClose={vi.fn()} service={service} categories={categories} onEdit={vi.fn()} />);
      expect(screen.getByText("0 ₫ (khảo sát miễn phí)")).toBeInTheDocument();
    });

    it("displays inspection fee status across service table rows and mobile cards", () => {
      mockUseServiceListQuery.mockReturnValue({
        isPending: false,
        isError: false,
        data: {
          data: [
            { ...configuredService, inspectionFee: "50000" },
            { ...legacyDisabledService, inspectionFee: "0" },
            { ...invalidLegacyPriceService, inspectionFee: null },
          ],
          meta: { page: 1, limit: 10, total: 3, totalPages: 1 },
        },
      });
      renderWithQueryClient(<ServiceTable />);
      expect(screen.getByRole("columnheader", { name: "Phí khảo sát" })).toBeInTheDocument();
      expect(screen.getAllByText("50.000 ₫").length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText("0 ₫ (khảo sát miễn phí)").length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText("Chưa áp dụng khảo sát").length).toBeGreaterThanOrEqual(2);
    });
  });

});
