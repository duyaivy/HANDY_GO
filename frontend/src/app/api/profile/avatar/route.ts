import { NextResponse } from "next/server";
import { proxyProfileRequest, validateProfileOrigin } from "../proxy";
import { avatarSchema } from "@/feature/profile/schema/profile.schema";




export async function POST(request: Request) {
    if (!validateProfileOrigin(request)) {
        return NextResponse.json(
            { message: "Origin không hợp lệ" },
            { status: 403 },
        );
    }

    let formData: FormData;

    try {
        formData = await request.formData();
    } catch {
        return NextResponse.json(
            { message: "Dữ liệu ảnh không hợp lệ" },
            { status: 400 },
        );
    }

    const file = formData.get("file");

    if (!(file instanceof File)) {
        return NextResponse.json(
            { message: "Vui lòng chọn ảnh đại diện" },
            { status: 400 },
        );
    }

    const result = avatarSchema.safeParse(file);

    if (!result.success) {
        return NextResponse.json(
            {
                message:
                    result.error.issues[0]?.message ||
                    "File ảnh không hợp lệ",
            },
            { status: 400 },
        );
    }

    const uploadData = new FormData();
    uploadData.append("file", result.data);

    return proxyProfileRequest({
        method: "POST",
        backendPath: "users/me/avatar",
        body: uploadData,
    });
}