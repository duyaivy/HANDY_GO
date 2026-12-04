import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  mockUseServiceListQuery,
  mockUseServiceDetailQuery,
  mockToastError,
  mockRouterReplace,
} = vi.hoisted(() => ({
  mockCreateMutateAsync: vi.fn(),
  mockUpdateMutateAsync: vi.fn(),
  mockUpdateStatusMutateAsync: vi.fn(),
  mockDeleteMutateAsync: vi.fn(),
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
    search: "",
  }),
}));

vi.mock("@/feature/catagories/hooks/use-categories", () => ({
  useCategoryListQuery: () => ({
    isPending: false,
    data: {
      data: [
        { id: "cat-1", name: "Điện lạnh" },
        { id: "cat-2", name: "Điện nước" },
      ],
    },
  }),
}));

vi.mock("@/feature/uploads/hooks/use-upload", () => ({
  useUploadImage: () => ({
    isPending: false,
    mutateAsync: vi.fn(),
  }),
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
  { id: "cat-1", name: "Điện lạnh" },
  { id: "cat-2", name: "Điện nước" },
];

const configuredService: ServiceItem = {
  id: "svc-1",
  categoryId: "cat-1",
  name: "Sửa máy lạnh",
  description: "Kiểm tra và sửa máy lạnh",
  iconUrl: null,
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

describe("Web Admin Services Pricing UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseServiceListQuery.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        data: [configuredService, legacyDisabledService],
        meta: { total: 2, page: 1, limit: 10, totalPages: 1 },
      },
    });
    mockUseServiceDetailQuery.mockReturnValue({
      isPending: false,
      isError: false,
      data: undefined,
    });
  });

  describe("ServiceTable & DetailServiceModal display", () => {
    it("displays VND formatted prices and 'Chưa cấu hình' across desktop table and mobile cards", () => {
      renderWithQueryClient(<ServiceTable />);

      // Both desktop table row and mobile card render formatted prices & fallback
      expect(screen.getAllByText("150.000 ₫").length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText("450.000 ₫").length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText("Chưa cấu hình").length).toBeGreaterThanOrEqual(4);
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
        data: legacyDisabledService,
      });

      rerender(
        <QueryClientProvider client={new QueryClient()}>
          <DetailServiceModal
            isOpen
            onClose={vi.fn()}
            service={legacyDisabledService}
            categories={categories}
            onEdit={vi.fn()}
          />
        </QueryClientProvider>,
      );

      expect(screen.getAllByText("Chưa cấu hình")).toHaveLength(2);
    });
  });

  describe("AddServiceModal", () => {
    it("requires both prices for active service and blocks decimal / invalid range", () => {
      renderWithQueryClient(
        <AddServiceModal isOpen onClose={vi.fn()} categories={categories} />,
      );

      fireEvent.change(screen.getByLabelText(/Tên dịch vụ/i), {
        target: { value: "Sửa máy lạnh" },
      });
      fireEvent.change(screen.getByLabelText(/Danh mục/i), {
        target: { value: "cat-1" },
      });

      // Submit active without prices
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));
      expect(mockCreateMutateAsync).not.toHaveBeenCalled();
      expect(
        screen.getByText("Vui lòng nhập giá báo tối thiểu."),
      ).toBeInTheDocument();
      expect(
        screen.getByText("Vui lòng nhập giá tham khảo tối đa."),
      ).toBeInTheDocument();

      // Decimal value blocked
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

      // min >= max blocked
      fireEvent.change(screen.getByLabelText(/Giá báo tối thiểu/i), {
        target: { value: "500000" },
      });
      fireEvent.change(screen.getByLabelText(/Giá tham khảo tối đa/i), {
        target: { value: "450000" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));
      expect(mockCreateMutateAsync).not.toHaveBeenCalled();
      expect(
        screen.getByText("Giá tham khảo tối đa phải lớn hơn giá báo tối thiểu."),
      ).toBeInTheDocument();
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
      fireEvent.change(screen.getByLabelText(/Danh mục/i), {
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
      });
      expect("basePriceMin" in sentPayload).toBe(false);
      expect("basePriceMax" in sentPayload).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("submits numeric prices on valid active create and preserves input on 400 VALIDATION_ERROR", async () => {
      const onClose = vi.fn();
      mockCreateMutateAsync.mockRejectedValueOnce(
        new HttpError({
          status: 400,
          payload: {
            code: "VALIDATION_ERROR",
            message: "Dữ liệu không hợp lệ",
            data: {
              fieldErrors: {
                basePriceMax: "Vượt mức trần danh mục",
              },
            },
          },
        }),
      );

      renderWithQueryClient(
        <AddServiceModal isOpen onClose={onClose} categories={categories} />,
      );

      const nameInput = screen.getByLabelText(/Tên dịch vụ/i) as HTMLInputElement;
      const minInput = screen.getByLabelText(
        /Giá báo tối thiểu/i,
      ) as HTMLInputElement;
      const maxInput = screen.getByLabelText(
        /Giá tham khảo tối đa/i,
      ) as HTMLInputElement;

      fireEvent.change(nameInput, { target: { value: "Sửa điều hòa" } });
      fireEvent.change(screen.getByLabelText(/Danh mục/i), {
        target: { value: "cat-1" },
      });
      fireEvent.change(minInput, { target: { value: "150000" } });
      fireEvent.change(maxInput, { target: { value: "450000" } });
      fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));

      await waitFor(() => {
        expect(
          screen.getByText("Vượt mức trần danh mục"),
        ).toBeInTheDocument();
      });

      // Modal stays open and user inputs are preserved
      expect(onClose).not.toHaveBeenCalled();
      expect(nameInput.value).toBe("Sửa điều hòa");
      expect(minInput.value).toBe("150000");
      expect(maxInput.value).toBe("450000");
    });
  });

  describe("EditServiceModal", () => {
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
      expect(callArg.id).toBe(activeLegacy.id);
      expect(callArg.body).toEqual({
        name: "Thông tắc cống cập nhật",
        categoryId: "cat-2",
        description: "Dịch vụ cũ chưa có giá",
        iconUrl: null,
      });
      expect("basePriceMin" in callArg.body).toBe(false);
      expect("basePriceMax" in callArg.body).toBe(false);
      expect("isActive" in callArg.body).toBe(false);
      expect(onClose).toHaveBeenCalledTimes(1);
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

      // Toggle Active without prices -> blocked
      fireEvent.click(screen.getByLabelText("Active"));
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      expect(mockUpdateMutateAsync).not.toHaveBeenCalled();
      expect(
        screen.getByText("Vui lòng nhập giá báo tối thiểu."),
      ).toBeInTheDocument();

      // Fill valid pair and save -> sends numbers + isActive: true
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

      expect(mockUpdateMutateAsync.mock.calls[0][0].body).toMatchObject({
        isActive: true,
        basePriceMin: 120000,
        basePriceMax: 350000,
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("keeps entered prices and invalidates queries on 409 CONFLICT", async () => {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      });
      const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
      const onClose = vi.fn();

      mockUpdateMutateAsync.mockRejectedValueOnce(
        new HttpError({
          status: 409,
          payload: {
            code: "CONFLICT",
            message: "Dịch vụ đã bị cập nhật bởi quản trị viên khác.",
          },
        }),
      );

      renderWithQueryClient(
        <EditServiceModal
          isOpen
          onClose={onClose}
          service={configuredService}
          categories={categories}
        />,
        queryClient,
      );

      const minInput = screen.getByLabelText(
        /Giá báo tối thiểu/i,
      ) as HTMLInputElement;
      const maxInput = screen.getByLabelText(
        /Giá tham khảo tối đa/i,
      ) as HTMLInputElement;

      expect(minInput.value).toBe("150000");
      expect(maxInput.value).toBe("450000");

      fireEvent.change(maxInput, { target: { value: "500000" } });
      fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

      await waitFor(() => {
        expect(
          screen.getByText("Dịch vụ đã bị cập nhật bởi quản trị viên khác."),
        ).toBeInTheDocument();
      });

      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["services"] });
      expect(onClose).not.toHaveBeenCalled();
      expect(minInput.value).toBe("150000");
      expect(maxInput.value).toBe("500000");
    });
  });
});
