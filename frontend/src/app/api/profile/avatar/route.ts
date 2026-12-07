import { NextResponse } from "next/server";
import { proxyProfileRequest, validateProfileOrigin } from "../proxy";
import {
    MAX_AVATAR_SIZE,
    avatarSchema,
} from "@/feature/profile/schema/profile.schema";

const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
const MAX_AVATAR_REQUEST_BYTES =
    MAX_AVATAR_SIZE + MULTIPART_OVERHEAD_BYTES;

function payloadTooLargeResponse() {
    return NextResponse.json(
        { message: "Dung lượng ảnh không được vượt quá 4 MB" },
        { status: 413 },
    );
}

async function readBoundedFormData(
    request: Request,
): Promise<FormData | NextResponse> {
    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader !== null) {
        const declaredBytes = Number(contentLengthHeader);
        if (
            Number.isFinite(declaredBytes) &&
            declaredBytes > MAX_AVATAR_REQUEST_BYTES
        ) {
            return payloadTooLargeResponse();
        }
    }

    if (!request.body) {
        return request.formData();
    }

    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
            totalBytes += value.byteLength;
            if (totalBytes > MAX_AVATAR_REQUEST_BYTES) {
                void reader.cancel().catch(() => {});
                reader.releaseLock();
                return payloadTooLargeResponse();
            }
            chunks.push(value);
        }
    }

    const buffer = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        buffer.set(chunk, offset);
        offset += chunk.byteLength;
    }

    return new Response(buffer, {
        headers: request.headers,
    }).formData();
}

export async function POST(request: Request) {
    if (!validateProfileOrigin(request)) {
        return NextResponse.json(
            { message: "Origin không hợp lệ" },
            { status: 403 },
        );
    }

    let parsed: FormData | NextResponse;

    try {
        parsed = await readBoundedFormData(request);
    } catch {
        return NextResponse.json(
            { message: "Dữ liệu ảnh không hợp lệ" },
            { status: 400 },
        );
    }

    if (parsed instanceof NextResponse) {
        return parsed;
    }

    const file = parsed.get("file");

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
        signal: request.signal,
    });
}