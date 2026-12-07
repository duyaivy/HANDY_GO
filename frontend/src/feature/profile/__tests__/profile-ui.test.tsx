import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "@/shared/api/http";
import ProfileDialog from "../components/ProfileDialog";
import ProfileAccountMenu from "../components/ProfileAccountMenu";
import { AccountInformation, UploadAvatarResponse, UserProfile } from "../types/type";

const {
  mockGetAccount,
  mockGetProfile,
  mockUpdateProfile,
  mockUploadAvatar,
  mockRemoveAvatar,
  mockToastSuccess,
  mockToastError,
  mockUsePathname,
} = vi.hoisted(() => ({
  mockGetAccount: vi.fn(),
  mockGetProfile: vi.fn(),
  mockUpdateProfile: vi.fn(),
  mockUploadAvatar: vi.fn(),
  mockRemoveAvatar: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
  mockUsePathname: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: mockUsePathname,
}));

vi.mock("sonner", () => ({
  toast: {
    success: mockToastSuccess,
    error: mockToastError,
  },
}));

vi.mock("@/feature/auth/component/auth-session", () => ({
  useAuthUser: () => ({
    id: "admin-1",
    email: "admin@handygo.vn",
    phone: "0909123456",
    roles: ["ADMIN"],
  }),
}));

vi.mock("../api/profile.api", () => ({
  default: {
    getAccount: mockGetAccount,
    getProfile: mockGetProfile,
    updateProfile: mockUpdateProfile,
    uploadAvatar: mockUploadAvatar,
    removeAvatar: mockRemoveAvatar,
  },
}));

const sampleAccount: AccountInformation = {
  id: "admin-1",
  email: "admin@handygo.vn",
  phone: "0909123456",
  roles: ["ADMIN"],
  permissions: ["*"],
  status: "ACTIVE",
  isVerified: true,
  createdAt: "2026-01-01T00:00:00.000Z",
};

const sampleProfile: UserProfile = {
  id: "admin-1",
  fullName: "Quản trị viên",
  avatarUrl: "https://cdn.handygo.vn/old-avatar.png",
  status: "ACTIVE",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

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

describe("ProfileDialog, AvatarUpload, ProfileEditForm & ProfileAccountMenu (P2-01, P3-03, P3-04)", () => {
  const mockCreateObjectURL = vi.fn(() => "blob:mock-preview");
  const mockRevokeObjectURL = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockUsePathname.mockReturnValue("/manager/orders");
    mockGetAccount.mockResolvedValue({ payload: { data: sampleAccount } });
    mockGetProfile.mockResolvedValue({ payload: { data: sampleProfile } });
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: mockCreateObjectURL,
      revokeObjectURL: mockRevokeObjectURL,
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("blocks closing ProfileDialog (Đóng/Escape/backdrop/onOpenChange) and cross-locks avatar actions while updateProfile is pending (P2-01)", async () => {
    const deferredUpdate = createDeferred<{ payload: { data: UserProfile } }>();
    mockUpdateProfile.mockReturnValueOnce(deferredUpdate.promise);

    const onOpenChange = vi.fn();
    renderWithQueryClient(
      <ProfileDialog open onOpenChange={onOpenChange} />,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Chỉnh sửa/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Chỉnh sửa/i }));
    const nameInput = screen.getByLabelText(/Họ và tên/i);
    fireEvent.change(nameInput, { target: { value: "Nguyễn Quản Trị" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    await waitFor(() => {
      expect(mockUpdateProfile).toHaveBeenCalledTimes(1);
    });

    // While pending: Đóng disabled, close X button removed, Escape ignored, avatar buttons disabled
    expect(screen.getByRole("button", { name: "Đóng" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Thay đổi ảnh đại diện" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Xóa ảnh" })).toBeDisabled();

    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    expect(onOpenChange).not.toHaveBeenCalled();

    // Resolve update -> form exits edit mode, toast fires, and dialog unlocks closing
    await act(async () => {
      deferredUpdate.resolve({
        payload: {
          data: { ...sampleProfile, fullName: "Nguyễn Quản Trị" },
        },
      });
    });

    await waitFor(() => {
      expect(mockToastSuccess).toHaveBeenCalledWith(
        "Cập nhật thông tin cá nhân thành công",
      );
    });
    expect(screen.getByRole("button", { name: "Đóng" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("blocks closing ProfileDialog and locks name edit while avatar upload is pending, and validates invalid MIME/size (P2-01, P3-04)", async () => {
    const deferredUpload = createDeferred<{
      payload: { data: UploadAvatarResponse };
    }>();
    mockUploadAvatar.mockReturnValueOnce(deferredUpload.promise);

    const onOpenChange = vi.fn();
    renderWithQueryClient(
      <ProfileDialog open onOpenChange={onOpenChange} />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Chọn ảnh đại diện")).toBeInTheDocument();
    });

    const fileInput = screen.getByLabelText("Chọn ảnh đại diện") as HTMLInputElement;

    // Invalid MIME -> error toast, upload not called
    fireEvent.change(fileInput, {
      target: {
        files: [new File(["gif"], "bad.gif", { type: "image/gif" })],
      },
    });
    expect(mockToastError).toHaveBeenCalledWith("Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP");
    expect(mockUploadAvatar).not.toHaveBeenCalled();

    // Oversized > 4 MB -> error toast
    const bigFile = new File([new Uint8Array(4 * 1024 * 1024 + 10)], "big.png", {
      type: "image/png",
    });
    fireEvent.change(fileInput, { target: { files: [bigFile] } });
    expect(mockToastError).toHaveBeenCalledWith(
      "Dung lượng ảnh không được vượt quá 4 MB",
    );

    // Valid PNG -> opens preview dialog -> start upload
    const validFile = new File(["ok"], "ok.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [validFile] } });
    expect(mockCreateObjectURL).toHaveBeenCalledWith(validFile);

    fireEvent.click(screen.getByRole("button", { name: "Cập nhật ảnh" }));
    await waitFor(() => {
      expect(mockUploadAvatar).toHaveBeenCalledTimes(1);
    });

    // While upload pending: parent dialog Đóng & Chỉnh sửa both disabled (parent is inert behind nested dialog)
    expect(screen.getByRole("button", { name: "Đóng", hidden: true })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Chỉnh sửa/i, hidden: true })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Đóng", hidden: true }));
    expect(onOpenChange).not.toHaveBeenCalled();

    await act(async () => {
      deferredUpload.resolve({
        payload: {
          data: {
            ...sampleProfile,
            avatarUrl: "https://cdn.handygo.vn/new-avatar.png",
          },
        },
      });
    });

    await waitFor(() => {
      expect(mockToastSuccess).toHaveBeenCalledWith(
        "Cập nhật ảnh đại diện thành công",
      );
    });
    expect(screen.getByRole("button", { name: "Đóng" })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Chỉnh sửa/i })).toBeEnabled();
  });

  it("handles updateProfile backend error and removeAvatar flow (P3-04)", async () => {
    mockUpdateProfile.mockRejectedValueOnce(
      new HttpError({ status: 400, payload: { message: "Tên không hợp lệ từ BE" } }),
    );
    mockRemoveAvatar.mockResolvedValueOnce({
      payload: { data: { ...sampleProfile, avatarUrl: null } },
    });

    renderWithQueryClient(<ProfileDialog open onOpenChange={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Chỉnh sửa/i })).toBeInTheDocument();
    });

    // Invalid short name validation locally
    fireEvent.click(screen.getByRole("button", { name: /Chỉnh sửa/i }));
    fireEvent.change(screen.getByLabelText(/Họ và tên/i), {
      target: { value: "A" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(
      screen.getByText("Họ và tên phải có ít nhất 2 ký tự"),
    ).toBeInTheDocument();
    expect(mockUpdateProfile).not.toHaveBeenCalled();

    // Valid name -> BE returns HttpError -> error toast & form remains open
    fireEvent.change(screen.getByLabelText(/Họ và tên/i), {
      target: { value: "Nguyễn Hợp Lệ" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith("Tên không hợp lệ từ BE");
    });
    expect(screen.getByLabelText(/Họ và tên/i)).toBeInTheDocument();

    // Remove avatar -> confirms dialog & clears avatarUrl
    fireEvent.click(screen.getByRole("button", { name: "Xóa ảnh" }));
    const deleteConfirmButtons = screen.getAllByRole("button", {
      name: "Xóa ảnh",
    });
    fireEvent.click(deleteConfirmButtons[deleteConfirmButtons.length - 1]);
    await waitFor(() => {
      expect(mockRemoveAvatar).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(mockToastSuccess).toHaveBeenCalledWith("Đã xóa ảnh đại diện");
    });
  });

  it("does not reopen ProfileAccountMenu after navigating A -> B -> A (P3-03)", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    mockUsePathname.mockReturnValue("/manager/orders");

    const { rerender } = renderWithQueryClient(
      <ProfileAccountMenu isLoggingOut={false} onLogout={vi.fn()} />,
      queryClient,
    );

    const trigger = screen.getByRole("button", { name: "Menu tài khoản" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    // Open menu on page A
    fireEvent.click(trigger);
    expect(screen.getByRole("button", { name: "Menu tài khoản" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    // Navigate to page B
    mockUsePathname.mockReturnValue("/manager/payments");
    rerender(
      <QueryClientProvider client={queryClient}>
        <ProfileAccountMenu isLoggingOut={false} onLogout={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("button", { name: "Menu tài khoản" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    // Return to page A -> must stay closed
    mockUsePathname.mockReturnValue("/manager/orders");
    rerender(
      <QueryClientProvider client={queryClient}>
        <ProfileAccountMenu isLoggingOut={false} onLogout={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("button", { name: "Menu tài khoản" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.queryByText("Hồ sơ cá nhân")).not.toBeInTheDocument();
  });

  it("keeps ProfileDialog mounted and preserves unsaved name draft when pathname changes", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    mockUsePathname.mockReturnValue("/manager/orders");

    const { rerender } = renderWithQueryClient(
      <ProfileAccountMenu isLoggingOut={false} onLogout={vi.fn()} />,
      queryClient,
    );

    // Open menu -> open ProfileDialog -> enter edit mode and type unsaved name
    fireEvent.click(screen.getByRole("button", { name: "Menu tài khoản" }));
    fireEvent.click(screen.getByRole("button", { name: "Hồ sơ cá nhân" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Chỉnh sửa/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Chỉnh sửa/i }));
    const nameInput = screen.getByLabelText(/Họ và tên/i);
    fireEvent.change(nameInput, { target: { value: "Tên đang nhập dở" } });

    // Navigate to another route inside /manager layout
    mockUsePathname.mockReturnValue("/manager/payments");
    rerender(
      <QueryClientProvider client={queryClient}>
        <ProfileAccountMenu isLoggingOut={false} onLogout={vi.fn()} />
      </QueryClientProvider>,
    );

    // Dialog stays mounted and preserves draft; dropdown stays closed
    expect(screen.getByLabelText(/Họ và tên/i)).toHaveValue("Tên đang nhập dở");
    expect(
      screen.getByRole("button", { name: "Menu tài khoản", hidden: true }),
    ).toHaveAttribute("aria-expanded", "false");
  });
});
