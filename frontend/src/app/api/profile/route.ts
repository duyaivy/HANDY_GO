import { NextResponse } from "next/server";
import { z } from "zod";
import { proxyProfileRequest, validateProfileOrigin } from "./proxy";

const updateProfileSchema = z
    .object({
        fullName: z.string().trim().min(2).max(150).optional(),

        // Chỉ cho phép xóa avatar qua endpoint PATCH.
        // Upload ảnh mới sử dụng endpoint avatar riêng.
        avatarUrl: z.literal("").optional(),
    })
    .strict()
    .refine(
        (data) =>
            data.fullName !== undefined ||
            data.avatarUrl !== undefined,
        "Không có thông tin cần cập nhật",
    );

export async function GET(request: Request) {
    return proxyProfileRequest({
        method: "GET",
        backendPath: "users/me",
        signal: request.signal,
    });
}

export async function PATCH(request: Request) {
    if (!validateProfileOrigin(request)) {
        return NextResponse.json(
            { message: "Origin không hợp lệ" },
            { status: 403 },
        );
    }

    let body: unknown;

    try {
        body = await request.json();
    } catch {
        return NextResponse.json(
            { message: "Dữ liệu không hợp lệ" },
            { status: 400 },
        );
    }

    const result = updateProfileSchema.safeParse(body);

    if (!result.success) {
        return NextResponse.json(
            {
                message:
                    result.error.issues[0]?.message ||
                    "Dữ liệu không hợp lệ",
            },
            { status: 400 },
        );
    }

    return proxyProfileRequest({
        method: "PATCH",
        backendPath: "users/me",
        body: result.data,
        signal: request.signal,
    });
}