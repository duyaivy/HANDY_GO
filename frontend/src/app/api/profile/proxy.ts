import { cookies } from "next/headers";
import { NextResponse } from "next/server";

type ProfileProxyOptions = {
    method: "GET" | "PATCH" | "POST";
    backendPath: string;
    body?: Record<string, unknown> | FormData;
    signal?: AbortSignal;
    timeoutMs?: number;
};

const DEFAULT_TIMEOUTS_MS: Record<ProfileProxyOptions["method"], number> = {
    GET: 10_000,
    PATCH: 15_000,
    POST: 30_000,
};

export function validateProfileOrigin(request: Request) {
    const origin = request.headers.get("origin");
    const expectedOrigin = new URL(request.url).origin;

    return origin === expectedOrigin;
}

export async function proxyProfileRequest({
    method,
    backendPath,
    body,
    signal,
    timeoutMs,
}: ProfileProxyOptions) {
    if (signal?.aborted) {
        return new NextResponse(null, { status: 499 });
    }

    const accessToken = (await cookies())
        .get("accessToken")?.value;

    if (!accessToken) {
        return NextResponse.json(
            { message: "Bạn chưa đăng nhập" },
            { status: 401 },
        );
    }

    const apiEndpoint =
        process.env.NEXT_PUBLIC_API_ENDPOINT;

    if (!apiEndpoint) {
        return NextResponse.json(
            { message: "Chưa cấu hình Backend API" },
            { status: 500 },
        );
    }

    const isFormData = body instanceof FormData;
    const effectiveTimeoutMs =
        timeoutMs ?? DEFAULT_TIMEOUTS_MS[method];
    const timeoutSignal = AbortSignal.timeout(effectiveTimeoutMs);
    const requestSignal = signal
        ? AbortSignal.any([signal, timeoutSignal])
        : timeoutSignal;

    try {
        const response = await fetch(
            `${apiEndpoint.replace(/\/+$/, "")}/${backendPath}`,
            {
                method,
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    Accept: "application/json",
                    "ngrok-skip-browser-warning": "true",
                    ...(body && !isFormData
                        ? { "Content-Type": "application/json" }
                        : {}),
                },
                body:
                    body === undefined
                        ? undefined
                        : isFormData
                            ? body
                            : JSON.stringify(body),
                cache: "no-store",
                signal: requestSignal,
            },
        );

        if (response.status === 204) {
            return new Response(null, { status: 204 });
        }

        const rawText = await response.text();

        let result: unknown;

        try {
            result = JSON.parse(rawText);
        } catch {
            return NextResponse.json(
                {
                    message:
                        "Backend trả về dữ liệu không hợp lệ",
                },
                { status: 502 },
            );
        }

        return NextResponse.json(result, {
            status: response.status,
            headers: {
                "Cache-Control": "no-store",
            },
        });
    } catch (error) {
        if (signal?.aborted) {
            return new NextResponse(null, { status: 499 });
        }

        if (error instanceof Error && error.name === "TimeoutError") {
            return NextResponse.json(
                {
                    message:
                        "Backend phản hồi quá thời gian cho phép",
                },
                { status: 504 },
            );
        }

        console.error(
            `[Profile] ${method} ${backendPath}`,
            error,
        );

        return NextResponse.json(
            {
                message: "Không thể kết nối đến Backend",
            },
            { status: 502 },
        );
    }
}