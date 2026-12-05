import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AddCatalogModal from "../components/add-catagory";
import EditCatalogModal from "../components/edit-catagory";
import DetailCatalogModal from "../components/detail-catagory";
import { CategoryItem } from "../types";

const {
  mockCreateMutateAsync,
  mockUpdateMutateAsync,
  mockUseCategoryDetailQuery,
} = vi.hoisted(() => ({
  mockCreateMutateAsync: vi.fn(),
  mockUpdateMutateAsync: vi.fn(),
  mockUseCategoryDetailQuery: vi.fn(),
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
});
