import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("accessToken")?.value;

  if (!accessToken) {
    return NextResponse.json(
      { message: "Bạn chưa đăng nhập" },
      { status: 401 },
    );
  }

  const apiEndpoint = process.env.NEXT_PUBLIC_API_ENDPOINT;

  if (!apiEndpoint) {
    return NextResponse.json(
      { message: "Chưa cấu hình Backend API" },
      { status: 500 },
    );
  }

  try {
    // Lấy query params từ frontend
    const { searchParams } = new URL(request.url);

    const queryParams = new URLSearchParams();

    for (const status of searchParams.getAll("status")) {
      if (status) queryParams.append("status", status);
    }

    for (const key of ["page", "limit", "search", "sortBy"] as const) {
      const value = searchParams.get(key);
      if (value) queryParams.set(key, value);
    }

    const queryString = queryParams.toString();

    const backendUrl =
      `${apiEndpoint.replace(/\/$/, "")}/admin/kyc-cases` +
      (queryString ? `?${queryString}` : "");

    // Gọi Backend với Bearer Token
    const response = await fetch(backendUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      cache: "no-store",
    });

    const rawText = await response.text();
    const result = rawText ? JSON.parse(rawText) : null;

    return NextResponse.json(result, {
      status: response.status,
    });
  } catch (error) {
    console.error("[GET /api/kyc-cases]", error);

    return NextResponse.json(
      { message: "Không thể lấy danh sách hồ sơ KYC" },
      { status: 500 },
    );
  }
}
