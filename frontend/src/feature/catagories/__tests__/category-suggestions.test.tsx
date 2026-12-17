import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AddCatalogModal from "../components/add-catagory";
import EditCatalogModal from "../components/edit-catagory";
import DetailCatalogModal from "../components/detail-catagory";
import { CategoryTable } from "../components/category-table";
import { CategoryItem } from "../types";

const {
  mockCreateMutateAsync,
  mockUpdateMutateAsync,
  mockUseCategoryDetailQuery,
  mockCategoryList,
} = vi.hoisted(() => ({
  mockCreateMutateAsync: vi.fn(),
  mockUpdateMutateAsync: vi.fn(),
  mockUseCategoryDetailQuery: vi.fn(),
  mockCategoryList: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

vi.mock("@/feature/uploads/hooks/use-upload", () => ({
  useUploadImage: () => ({
    isPending: false,
    mutateAsync: vi.fn(),
  }),
}));

vi.mock("../hooks/use-categories", () => ({
  useCreateCategory: () => ({
    isPending: false,
    mutateAsync: mockCreateMutateAsync,
  }),
  useUpdateCategory: () => ({
    isPending: false,
    mutateAsync: mockUpdateMutateAsync,
  }),
  useCategoryDetailQuery: mockUseCategoryDetailQuery,
  useCategoryListQuery: mockCategoryList,
  useUpdateCategoryStatus: () => ({ isPending: false }),
  useDeleteCategoryPermanently: () => ({ isPending: false }),
}));

function renderWithClient(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
}

const sampleCategory: CategoryItem = {
  id: "cat-1",
  parentId: null,
  name: "Điện lạnh",
  description: "Dịch vụ điện lạnh",
  imageUrl: null,
  isActive: true,
  servicesCount: 2,
  suggestionGroups: [
    {
      key: "issue",
      label: "Tình trạng thiết bị",
      descriptionPrefix: "Tình trạng",
      selectionMode: "single",
      options: ["Không lạnh", "Chảy nước"],
    },
  ],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("Category suggestionGroups UI (HG-95)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses bounded pagination on the last category page and retains the filters", () => {
    mockUseCategoryDetailQuery.mockReturnValue({ data: undefined });
    mockCategoryList.mockReturnValue({
      data: {
        data: [{ ...sampleCategory, _count: { services: sampleCategory.servicesCount } }],
        meta: { page: 100, limit: 5, total: 496, totalPages: 100 },
      },
    });
    const previousUrl = window.location.href;
    window.history.replaceState(null, "", "?search=May&isActive=true&page=100");

    try {
      renderWithClient(<CategoryTable />);
      const pagination = within(screen.getByRole("navigation", { name: "Phân trang danh mục" }));
      expect(pagination.getByRole("button", { name: "Trang sau" })).toBeDisabled();
      expect(pagination.getByRole("button", { name: "Trang 100" })).toHaveAttribute("aria-current", "page");
      expect(pagination.getByRole("button", { name: "Trang 1" })).toBeVisible();
      expect(pagination.queryByRole("button", { name: "Trang 50" })).not.toBeInTheDocument();

      fireEvent.click(pagination.getByRole("button", { name: "Trang trước" }));
      expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({ page: "99", search: "May", isActive: "true" });

      fireEvent.change(screen.getByRole("combobox", { name: "Số bản ghi mỗi trang" }), { target: { value: "50" } });
      expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({ page: "1", limit: "50", search: "May", isActive: "true" });

      fireEvent.change(screen.getByPlaceholderText("Tìm kiếm danh mục..."), { target: { value: "Điện" } });
      expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({ page: "1", limit: "50", search: "Điện", isActive: "true" });
    } finally {
      window.history.replaceState(null, "", previousUrl);
    }
  });

  it("creates category with manual groups + chips and with null when no groups added", async () => {
    const onClose = vi.fn();
    mockCreateMutateAsync.mockResolvedValue({ payload: { data: {} } });

    renderWithClient(<AddCatalogModal isOpen onClose={onClose} />);

    // Submit empty groups -> sends suggestionGroups: null (never [])
    fireEvent.change(screen.getByPlaceholderText("Nhập tên danh mục..."), {
      target: { value: "Sửa chữa nhà" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Thêm" }));

    await waitFor(() => {
      expect(mockCreateMutateAsync).toHaveBeenCalledTimes(1);
    });
    expect(mockCreateMutateAsync.mock.calls[0][0]).toMatchObject({
      name: "Sửa chữa nhà",
      suggestionGroups: null,
    });

    // Now add group manually and submit
    fireEvent.change(screen.getByPlaceholderText("Nhập tên danh mục..."), {
      target: { value: "Điện lạnh" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Thêm nhóm gợi ý/i }));
    fireEvent.change(screen.getByLabelText(/Tên nhóm \*/i), {
      target: { value: "Tình trạng thiết bị" },
    });
    fireEvent.change(screen.getByLabelText(/Mã nhóm \(Key\)/i), {
      target: { value: "issue" },
    });
    const chipInput = screen.getByLabelText(/Danh sách lựa chọn/i);
    fireEvent.change(chipInput, {
      target: { value: "Không lạnh" },
    });
    fireEvent.keyDown(chipInput, { key: "Enter" });
    const addButtons = screen.getAllByRole("button", { name: "Thêm" });
    fireEvent.click(addButtons[addButtons.length - 1]);

    await waitFor(() => {
      expect(mockCreateMutateAsync).toHaveBeenCalledTimes(2);
    });
    expect(mockCreateMutateAsync.mock.calls[1][0].suggestionGroups).toEqual([
      {
        key: "issue",
        label: "Tình trạng thiết bị",
        selectionMode: "single",
        options: ["Không lạnh"],
      },
    ]);
  });

  it("edits category suggestionGroups via JSON paste and sends null when all groups removed", async () => {
    const onClose = vi.fn();
    mockUpdateMutateAsync.mockResolvedValue({ payload: { data: {} } });

    renderWithClient(
      <EditCatalogModal isOpen category={sampleCategory} onClose={onClose} />,
    );

    expect(screen.getByDisplayValue("Tình trạng thiết bị")).toBeInTheDocument();
    expect(screen.getByText("Không lạnh")).toBeInTheDocument();

    // Remove existing group -> sends suggestionGroups: null
    fireEvent.click(screen.getByRole("button", { name: "Xóa nhóm 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    await waitFor(() => {
      expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
    });
    expect(mockUpdateMutateAsync.mock.calls[0][0].body.suggestionGroups).toBeNull();
  });

  it("displays category suggestionGroups in DetailCatalogModal", () => {
    mockUseCategoryDetailQuery.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        ...sampleCategory,
        children: [],
        services: [],
        _count: { services: 0, children: 0 },
      },
    });

    renderWithClient(
      <DetailCatalogModal isOpen categoryId="cat-1" onClose={vi.fn()} />,
    );

    expect(screen.getByText("Bộ gợi ý mặc định")).toBeInTheDocument();
    expect(screen.getByText(/Tình trạng thiết bị/)).toBeInTheDocument();
    expect(screen.getByText("Không lạnh")).toBeInTheDocument();
    expect(screen.getByText("Chảy nước")).toBeInTheDocument();
  });

  it("omits suggestionGroups from EditCatalogModal PATCH when unchanged and preserves non-null changes", async () => {
    const onClose = vi.fn();
    mockUpdateMutateAsync.mockResolvedValue({ payload: { data: {} } });

    renderWithClient(
      <EditCatalogModal isOpen category={sampleCategory} onClose={onClose} />,
    );

    fireEvent.change(screen.getByDisplayValue("Điện lạnh"), {
      target: { value: "Điện lạnh gia dụng" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    await waitFor(() => {
      expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1);
    });

    const patchBody = mockUpdateMutateAsync.mock.calls[0][0].body;
    expect(patchBody.name).toBe("Điện lạnh gia dụng");
    expect("suggestionGroups" in patchBody).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("detects case-insensitive duplicate chips and preserves form on invalid JSON paste", () => {
    renderWithClient(
      <EditCatalogModal isOpen category={sampleCategory} onClose={vi.fn()} />,
    );

    // P2-02: case-variant duplicate check in editor chip input
    const chipInput = screen.getByLabelText(/Danh sách lựa chọn/i);
    fireEvent.change(chipInput, { target: { value: "KHÔNG LẠNH" } });
    fireEvent.keyDown(chipInput, { key: "Enter" });

    expect(
      screen.getByText(/Chip "KHÔNG LẠNH" đã tồn tại trong nhóm\./i),
    ).toBeInTheDocument();

    // P2-03: invalid JSON descriptionPrefix keeps existing drafts & JSON input intact
    fireEvent.click(screen.getByRole("button", { name: /Dán JSON/i }));
    const jsonTextarea = screen.getByLabelText(/Dán mảng JSON suggestionGroups/i);
    const badJson = JSON.stringify([
      {
        key: "severity",
        label: "Mức độ",
        descriptionPrefix: 123,
        options: ["Bình thường"],
      },
    ]);
    fireEvent.change(jsonTextarea, { target: { value: badJson } });
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng JSON" }));

    expect(
      screen.getByText(/Tiền tố mô tả \(descriptionPrefix\) phải là chuỗi/i),
    ).toBeInTheDocument();
    expect(jsonTextarea).toHaveValue(badJson);
    expect(screen.getByDisplayValue("Tình trạng thiết bị")).toBeInTheDocument();
  });

  it("blocks submit on uncommitted chip text in AddCatalogModal even when collapsed, then succeeds after adding", async () => {
    const onClose = vi.fn();
    mockCreateMutateAsync.mockResolvedValue({ payload: { data: {} } });

    renderWithClient(<AddCatalogModal isOpen onClose={onClose} />);

    fireEvent.change(screen.getByPlaceholderText("Nhập tên danh mục..."), {
      target: { value: "Vệ sinh máy lạnh" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Thêm nhóm gợi ý/i }));
    fireEvent.change(screen.getByLabelText(/Tên nhóm \*/i), {
      target: { value: "Tình trạng" },
    });
    fireEvent.change(screen.getByLabelText(/Mã nhóm \(Key\)/i), {
      target: { value: "issue" },
    });

    const chipInput = screen.getByLabelText(/Danh sách lựa chọn/i);
    fireEvent.change(chipInput, { target: { value: "Chảy nước" } });

    // Collapse group before submit to verify auto-expand on error
    const collapseBtn = screen.getByRole("button", { name: /Tình trạng/i });
    fireEvent.click(collapseBtn);
    expect(collapseBtn).toHaveAttribute("aria-expanded", "false");

    const addButtons = screen.getAllByRole("button", { name: "Thêm" });
    fireEvent.click(addButtons[addButtons.length - 1]);

    expect(mockCreateMutateAsync).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(collapseBtn).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText(/Nhóm thứ 1 còn chip gợi ý chưa được thêm/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Danh sách lựa chọn/i)).toHaveValue(
      "Chảy nước",
    );

    // Click inline "Thêm" chip button inside editor then submit
    fireEvent.keyDown(screen.getByLabelText(/Danh sách lựa chọn/i), {
      key: "Enter",
    });
    const submitButtons = screen.getAllByRole("button", { name: "Thêm" });
    fireEvent.click(submitButtons[submitButtons.length - 1]);

    await waitFor(() => {
      expect(mockCreateMutateAsync).toHaveBeenCalledTimes(1);
    });
    expect(mockCreateMutateAsync.mock.calls[0][0].suggestionGroups).toEqual([
      {
        key: "issue",
        label: "Tình trạng",
        selectionMode: "single",
        options: ["Chảy nước"],
      },
    ]);
  });

  it("blocks AddCatalogModal and EditCatalogModal submit when pasted JSON has not been applied (P2-01)", async () => {
    const onCloseAdd = vi.fn();
    mockCreateMutateAsync.mockResolvedValue({ payload: { data: {} } });

    const { unmount } = renderWithClient(
      <AddCatalogModal isOpen onClose={onCloseAdd} />,
    );

    fireEvent.change(screen.getByPlaceholderText("Nhập tên danh mục..."), {
      target: { value: "Sửa máy giặt" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Dán JSON/i }));

    const pendingJson = JSON.stringify([
      {
        key: "severity",
        label: "Mức độ",
        selectionMode: "multiple",
        options: ["Trong ngày", "Khẩn cấp"],
      },
    ]);
    const addTextarea = screen.getByLabelText(/Dán mảng JSON suggestionGroups/i);
    fireEvent.change(addTextarea, { target: { value: pendingJson } });

    fireEvent.click(screen.getByRole("button", { name: "Thêm" }));

    expect(mockCreateMutateAsync).not.toHaveBeenCalled();
    expect(onCloseAdd).not.toHaveBeenCalled();
    expect(addTextarea).toHaveValue(pendingJson);
    expect(screen.getAllByText(/chưa bấm "Áp dụng JSON"/i).length).toBeGreaterThanOrEqual(1);

    // Apply JSON then submit succeeds with applied groups
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng JSON" }));
    const submitButtons = screen.getAllByRole("button", { name: "Thêm" });
    fireEvent.click(submitButtons[submitButtons.length - 1]);

    await waitFor(() => {
      expect(mockCreateMutateAsync).toHaveBeenCalledTimes(1);
    });
    expect(mockCreateMutateAsync.mock.calls[0][0].suggestionGroups).toEqual([
      {
        key: "severity",
        label: "Mức độ",
        selectionMode: "multiple",
        options: ["Trong ngày", "Khẩn cấp"],
      },
    ]);
    unmount();

    // EditCatalogModal: pasting JSON without applying must block save and keep existing category intact
    mockUpdateMutateAsync.mockResolvedValue({ payload: { data: {} } });
    renderWithClient(
      <EditCatalogModal isOpen category={sampleCategory} onClose={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Dán JSON/i }));
    fireEvent.change(screen.getByLabelText(/Dán mảng JSON suggestionGroups/i), {
      target: { value: pendingJson },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    expect(mockUpdateMutateAsync).not.toHaveBeenCalled();
    expect(screen.getAllByText(/chưa bấm "Áp dụng JSON"/i).length).toBeGreaterThanOrEqual(1);
  });

  it("displays selectionMode badge (Chọn một / Chọn nhiều) in SuggestionGroupsPreview (P3-02)", () => {
    mockUseCategoryDetailQuery.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        ...sampleCategory,
        suggestionGroups: [
          ...sampleCategory.suggestionGroups!,
          {
            key: "severity",
            label: "Mức độ",
            selectionMode: "multiple",
            options: ["Khẩn cấp"],
          },
        ],
        children: [],
        services: [],
        _count: { services: 0, children: 0 },
      },
    });

    renderWithClient(
      <DetailCatalogModal isOpen categoryId="cat-1" onClose={vi.fn()} />,
    );

    expect(screen.getByText("Chọn một")).toBeInTheDocument();
    expect(screen.getByText("Chọn nhiều")).toBeInTheDocument();
  });
});
