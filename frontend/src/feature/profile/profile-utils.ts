import { HttpError } from "@/shared/api/http";

export function getInitials(name?: string | null) {
    const value = name?.trim();

    if (!value) return "AD";

    const words = value.split(/\s+/);

    if (words.length === 1) {
        return words[0].slice(0, 2).toUpperCase();
    }

    return (
        words[0][0] +
        words[words.length - 1][0]
    ).toUpperCase();
}

export function formatProfileDate(
    value?: string | null,
) {
    if (!value) return "—";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "—";
    }

    return new Intl.DateTimeFormat("vi-VN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "Asia/Ho_Chi_Minh",
    }).format(date);
}

const ROLE_LABELS: Record<string, string> = {
    admin: "Quản trị viên",
    customer: "Khách hàng",
    worker: "Thợ",
};

export function formatRoles(roles: string[]) {
    if (!roles.length) return "—";

    return roles
        .map((role) => {
            const key = role
                .replace(/^role[_-]?/i, "")
                .toLowerCase();

            return ROLE_LABELS[key] || role;
        })
        .join(", ");
}

export function getAccountStatus(status: string) {
    switch (status.toLowerCase()) {
        case "active":
            return {
                label: "Đang hoạt động",
                className: "bg-emerald-50 text-emerald-700",
            };

        case "pending":
            return {
                label: "Đang chờ xử lý",
                className: "bg-amber-50 text-amber-700",
            };

        case "suspended":
            return {
                label: "Tạm đình chỉ",
                className: "bg-amber-50 text-amber-700",
            };

        case "locked":
            return {
                label: "Đã khóa",
                className: "bg-rose-50 text-rose-700",
            };

        case "inactive":
            return {
                label: "Không hoạt động",
                className: "bg-slate-100 text-slate-600",
            };

        case "deleted":
            return {
                label: "Đã xóa",
                className: "bg-rose-50 text-rose-700",
            };

        default:
            return {
                label: status || "Không xác định",
                className: "bg-slate-100 text-slate-600",
            };
    }
}

export function getProfileErrorMessage(
    error: unknown,
    fallback = "Đã xảy ra lỗi. Vui lòng thử lại.",
) {
    if (error instanceof HttpError) {
        if (typeof error.payload.message === "string") {
            return error.payload.message;
        }
    }

    return fallback;
}