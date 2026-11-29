import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/services/route";
import { PATCH } from "@/app/api/services/[id]/route";
import { PATCH as PATCHStatus } from "@/app/api/services/[id]/status/route";
import serviceApiRequest from "../api/service.api";
import AddServiceModal from "../components/add-service";
import EditServiceModal from "../components/edit-service";
import type { ServiceItem } from "../types";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "admin-token" }) }),
}));

const category = { id: "category-1", name: "Điện lạnh" };
const service: ServiceItem = {
  id: "service-1",
  categoryId: category.id,
  name: "Sửa máy lạnh",
  description: null,
  iconUrl: null,
  isActive: true,
  createdAt: "",
  updatedAt: "",
};
const endpoint = "https://gateway.example/api/v1";
const catalog = vi.fn();
const minimum = () => screen.getByLabelText("Giá báo tối thiểu (VNĐ)");
const maximum = () => screen.getByLabelText("Giá tham khảo tối đa (VNĐ)");

function renderForm(form: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  render(<QueryClientProvider client={client}>{form}</QueryClientProvider>);
}

function renderAdd() {
  renderForm(<AddServiceModal isOpen onClose={vi.fn()} categories={[category]} />);
  fireEvent.change(screen.getByPlaceholderText("Nhập tên dịch vụ..."), { target: { value: service.name } });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: category.id } });
}

function fillPrices(min: string, max: string) {
  fireEvent.change(minimum(), { target: { value: min } });
  fireEvent.change(maximum(), { target: { value: max } });
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_ENDPOINT", endpoint);
  catalog.mockReset().mockImplementation(async () => Response.json({ data: service }));
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    if (!url.startsWith("/api/services")) return catalog(url, init);
    const { method, headers, body } = init;
    const request = new NextRequest(new URL(url, "https://admin.example"), { method, headers, body });
    if (method === "POST") return POST(request);
    const context = { params: Promise.resolve({ id: service.id }) };
    return request.nextUrl.pathname.endsWith("/status")
      ? PATCHStatus(request, context)
      : PATCH(request, context);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("service price forms", () => {
  it.each([
    [true, "150000", "9999999999", { basePriceMin: 150000, basePriceMax: 9_999_999_999 }],
    [false, "", "", {}],
  ])("sends an active=%s service to Catalog with the corresponding prices", async (isActive, min, max, prices) => {
    renderAdd();
    if (!isActive) fireEvent.click(screen.getByRole("radio", { name: "Disabled" }));
    fillPrices(min, max);
    fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));

    await waitFor(() => expect(catalog).toHaveBeenCalledWith(
      `${endpoint}/services`,
      expect.objectContaining({
        method: "POST",
        body: expect.any(String),
      }),
    ));
    expect(JSON.parse(catalog.mock.calls[0][1].body)).toEqual({
      name: service.name, categoryId: category.id, description: null, iconUrl: null, isActive, ...prices,
    });
  });

  it.each([
    [true, "", "", true, true],
    [false, "150000", "", false, true],
    [false, "", "400000", true, false],
    [true, "150000", "150000", false, true],
    [true, "400000", "150000", false, true],
    [true, "150000.50", "400000", true, false],
    [true, "0", "10000000000", true, true],
  ])("rejects active=%s prices %s and %s with field errors", (isActive, min, max, minInvalid, maxInvalid) => {
    renderAdd();
    if (!isActive) fireEvent.click(screen.getByRole("radio", { name: "Disabled" }));
    fillPrices(min, max);
    fireEvent.click(screen.getByRole("button", { name: "Thêm dịch vụ" }));

    expect(minimum()).toHaveAttribute("aria-invalid", String(minInvalid));
    expect(maximum()).toHaveAttribute("aria-invalid", String(maxInvalid));
    expect(screen.getAllByRole("alert")).toHaveLength(Number(minInvalid) + Number(maxInvalid));
    expect(catalog).not.toHaveBeenCalled();
  });

  it("prefills stored string prices and sends the edited range as numbers", async () => {
    renderForm(<EditServiceModal isOpen onClose={vi.fn()} categories={[category]}
      service={{ ...service, basePriceMin: "150000.00", basePriceMax: "400000" }}
    />);
    expect(minimum()).toHaveValue("150000.00");
    expect(maximum()).toHaveValue("400000");
    fireEvent.change(maximum(), { target: { value: "450000" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    await waitFor(() => expect(catalog).toHaveBeenCalledTimes(1));
    expect(catalog.mock.calls[0][0]).toBe(`${endpoint}/services/${service.id}`);
    expect(JSON.parse(catalog.mock.calls[0][1].body)).toEqual({
      name: service.name, categoryId: category.id, description: null, iconUrl: null,
      basePriceMin: 150000, basePriceMax: 450000,
    });
  });

  it("edits an active legacy service without sending unchanged prices or status", async () => {
    renderForm(<EditServiceModal isOpen onClose={vi.fn()} categories={[category]}
      service={{ ...service, basePriceMin: "150000", basePriceMax: null }}
    />);
    fireEvent.change(screen.getByDisplayValue(service.name), { target: { value: "Tên mới" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    await waitFor(() => expect(catalog).toHaveBeenCalledTimes(1));
    expect(JSON.parse(catalog.mock.calls[0][1].body)).toEqual({
      name: "Tên mới", categoryId: category.id, description: null, iconUrl: null,
    });
  });

  it("requires a range for activation and saves it before using the status toggle", async () => {
    renderForm(<EditServiceModal isOpen onClose={vi.fn()} categories={[category]}
      service={{ ...service, isActive: false }}
    />);
    fireEvent.click(screen.getByRole("radio", { name: "Active" }));
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    expect(minimum()).toHaveAttribute("aria-invalid", "true");
    expect(maximum()).toHaveAttribute("aria-invalid", "true");
    expect(catalog).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("radio", { name: "Disabled" }));
    fillPrices("150000", "400000");
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(catalog).toHaveBeenCalledTimes(1));
    expect(JSON.parse(catalog.mock.calls[0][1].body)).toEqual({
      name: service.name, categoryId: category.id, description: null, iconUrl: null,
      basePriceMin: 150000, basePriceMax: 400000,
    });
    await serviceApiRequest.updateStatus(service.id, true);
    expect(catalog).toHaveBeenLastCalledWith(
      `${endpoint}/services/${service.id}/status?isActive=true`,
      expect.objectContaining({ method: "PATCH" }),
    );
  });
});
