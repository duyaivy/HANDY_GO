import { describe, expect, it, vi } from "vitest";
import { HttpError } from "@/shared/api/http";
import { ServiceItem } from "../types";
import {
  INVALID_PRICE_LABEL,
  MAX_SERVICE_PRICE,
  UNCONFIGURED_PRICE_LABEL,
  extractServiceApiError,
  formatServicePriceVnd,
  hasServiceBaselineChanged,
  hasValidConfiguredPricePair,
  parseServicePriceInput,
  resolveCachedImageUpload,
  resolveConflictBaselineState,
  validateAndBuildCreateServiceBody,
  validateAndBuildEditServiceBody,
} from "../utils/service-price";

const baseLegacyService: ServiceItem = {
  id: "svc-legacy-1",
  categoryId: "cat-1",
  name: "Vệ sinh tủ lạnh",
  description: "Mô tả cũ",
  iconUrl: null,
  isActive: true,
  basePriceMin: null,
  basePriceMax: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const configuredService: ServiceItem = {
  ...baseLegacyService,
  id: "svc-configured-1",
  iconUrl: "https://cdn.example.com/old-icon.png",
  basePriceMin: "150000",
  basePriceMax: "450000",
};

describe("service-price utilities", () => {
  describe("formatServicePriceVnd (P3-01)", () => {
    it("formats valid integer string and number prices in VND", () => {
      expect(formatServicePriceVnd("150000")).toBe("150.000 ₫");
      expect(formatServicePriceVnd("0150000")).toBe("150.000 ₫");
      expect(formatServicePriceVnd(1)).toBe("1 ₫");
      expect(formatServicePriceVnd(450000)).toBe("450.000 ₫");
      expect(formatServicePriceVnd("9999999999")).toBe("9.999.999.999 ₫");
    });

    it("returns Chưa cấu hình for null/undefined/empty and Giá không hợp lệ for 0, negative, decimal, or out-of-range values", () => {
      expect(formatServicePriceVnd(null)).toBe(UNCONFIGURED_PRICE_LABEL);
      expect(formatServicePriceVnd(undefined)).toBe(UNCONFIGURED_PRICE_LABEL);
      expect(formatServicePriceVnd("")).toBe(UNCONFIGURED_PRICE_LABEL);
      expect(formatServicePriceVnd("   ")).toBe(UNCONFIGURED_PRICE_LABEL);

      expect(formatServicePriceVnd("0")).toBe(INVALID_PRICE_LABEL);
      expect(formatServicePriceVnd(0)).toBe(INVALID_PRICE_LABEL);
      expect(formatServicePriceVnd("-100")).toBe(INVALID_PRICE_LABEL);
      expect(formatServicePriceVnd("10000000000")).toBe(INVALID_PRICE_LABEL);
      expect(formatServicePriceVnd("150000.5")).toBe(INVALID_PRICE_LABEL);
      expect(formatServicePriceVnd("abc")).toBe(INVALID_PRICE_LABEL);
    });
  });

  describe("parseServicePriceInput", () => {
    it("accepts boundary integers 1 and 9999999999", () => {
      expect(parseServicePriceInput("1")).toEqual({ isEmpty: false, value: 1 });
      expect(parseServicePriceInput(String(MAX_SERVICE_PRICE))).toEqual({
        isEmpty: false,
        value: MAX_SERVICE_PRICE,
      });
    });

    it("rejects zero, negative, oversized, decimal, and non-numeric inputs", () => {
      expect("error" in parseServicePriceInput("0")).toBe(true);
      expect("error" in parseServicePriceInput("-500")).toBe(true);
      expect("error" in parseServicePriceInput("10000000000")).toBe(true);
      expect("error" in parseServicePriceInput("150000.5")).toBe(true);
      expect("error" in parseServicePriceInput("150,000")).toBe(true);
      expect("error" in parseServicePriceInput("abc")).toBe(true);
    });
  });

  describe("validateAndBuildCreateServiceBody", () => {
    it("requires both prices when active", () => {
      const res = validateAndBuildCreateServiceBody({
        name: "Sửa máy lạnh",
        categoryId: "cat-1",
        description: "",
        iconUrl: null,
        isActive: true,
        basePriceMinInput: "",
        basePriceMaxInput: "",
      });

      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.fieldErrors.basePriceMin).toBeTruthy();
        expect(res.fieldErrors.basePriceMax).toBeTruthy();
      }
    });

    it("allows empty prices when inactive and omits both price keys", () => {
      const res = validateAndBuildCreateServiceBody({
        name: "Sửa máy giặt",
        categoryId: "cat-1",
        description: "  Kiểm tra tổng quát  ",
        iconUrl: null,
        isActive: false,
        basePriceMinInput: "",
        basePriceMaxInput: "",
      });

      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.body).toEqual({
          name: "Sửa máy giặt",
          categoryId: "cat-1",
          description: "Kiểm tra tổng quát",
          iconUrl: null,
          isActive: false,
        });
        expect("basePriceMin" in res.body).toBe(false);
        expect("basePriceMax" in res.body).toBe(false);
      }
    });

    it("rejects single-sided price when inactive and rejects min >= max", () => {
      const single = validateAndBuildCreateServiceBody({
        name: "Sửa máy giặt",
        categoryId: "cat-1",
        description: "",
        iconUrl: null,
        isActive: false,
        basePriceMinInput: "100000",
        basePriceMaxInput: "",
      });
      expect(single.success).toBe(false);
      if (!single.success) {
        expect(single.fieldErrors.basePriceMax).toBeTruthy();
      }

      const equal = validateAndBuildCreateServiceBody({
        name: "Sửa máy giặt",
        categoryId: "cat-1",
        description: "",
        iconUrl: null,
        isActive: true,
        basePriceMinInput: "200000",
        basePriceMaxInput: "200000",
      });
      expect(equal.success).toBe(false);
      if (!equal.success) {
        expect(equal.fieldErrors.basePriceMax).toBeTruthy();
      }
    });

    it("builds numeric integer fields on valid active create", () => {
      const res = validateAndBuildCreateServiceBody({
        name: "Sửa máy lạnh",
        categoryId: "cat-1",
        description: "",
        iconUrl: null,
        isActive: true,
        basePriceMinInput: "150000",
        basePriceMaxInput: "450000",
      });

      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.body.basePriceMin).toBe(150000);
        expect(res.body.basePriceMax).toBe(450000);
      }
    });
  });

  describe("validateAndBuildEditServiceBody (P2-02 & P2-03 minimal PATCH)", () => {
    it("omits prices, metadata, iconUrl, and isActive when unchanged; sends only basePriceMin when only Min changed", () => {
      const res = validateAndBuildEditServiceBody({
        service: configuredService,
        name: configuredService.name,
        categoryId: configuredService.categoryId,
        description: configuredService.description ?? "",
        iconUrl: configuredService.iconUrl,
        iconChanged: false,
        isActive: configuredService.isActive,
        basePriceMinInput: "200000",
        basePriceMaxInput: "450000",
      });

      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.hasChanges).toBe(true);
        expect(res.body).toEqual({ basePriceMin: 200000 });
        expect("basePriceMax" in res.body).toBe(false);
        expect("name" in res.body).toBe(false);
        expect("categoryId" in res.body).toBe(false);
        expect("description" in res.body).toBe(false);
        expect("iconUrl" in res.body).toBe(false);
        expect("isActive" in res.body).toBe(false);
      }
    });

    it("sends only basePriceMax when only Max changed", () => {
      const res = validateAndBuildEditServiceBody({
        service: configuredService,
        name: configuredService.name,
        categoryId: configuredService.categoryId,
        description: configuredService.description ?? "",
        iconUrl: configuredService.iconUrl,
        iconChanged: false,
        isActive: configuredService.isActive,
        basePriceMinInput: "150000",
        basePriceMaxInput: "550000",
      });

      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.hasChanges).toBe(true);
        expect(res.body).toEqual({ basePriceMax: 550000 });
        expect("basePriceMin" in res.body).toBe(false);
      }
    });

    it("sends both basePriceMin and basePriceMax when both changed", () => {
      const res = validateAndBuildEditServiceBody({
        service: configuredService,
        name: configuredService.name,
        categoryId: configuredService.categoryId,
        description: configuredService.description ?? "",
        iconUrl: configuredService.iconUrl,
        iconChanged: false,
        isActive: configuredService.isActive,
        basePriceMinInput: "180000",
        basePriceMaxInput: "520000",
      });

      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.hasChanges).toBe(true);
        expect(res.body).toEqual({
          basePriceMin: 180000,
          basePriceMax: 520000,
        });
      }
    });

    it("does not send price fields when formatted string differs (leading zeros/spaces) but numeric value is unchanged", () => {
      const zeroPaddedService: ServiceItem = {
        ...configuredService,
        basePriceMin: "0150000",
        basePriceMax: "0450000",
      };

      const res = validateAndBuildEditServiceBody({
        service: zeroPaddedService,
        name: "Tên mới",
        categoryId: zeroPaddedService.categoryId,
        description: zeroPaddedService.description ?? "",
        iconUrl: zeroPaddedService.iconUrl,
        iconChanged: false,
        isActive: zeroPaddedService.isActive,
        basePriceMinInput: " 150000 ",
        basePriceMaxInput: "450000",
      });

      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.hasChanges).toBe(true);
        expect(res.body).toEqual({ name: "Tên mới" });
        expect("basePriceMin" in res.body).toBe(false);
        expect("basePriceMax" in res.body).toBe(false);
      }
    });

    it("sets hasChanges=false when nothing changed in the form", () => {
      const res = validateAndBuildEditServiceBody({
        service: configuredService,
        name: ` ${configuredService.name} `,
        categoryId: configuredService.categoryId,
        description: configuredService.description ?? "",
        iconUrl: configuredService.iconUrl,
        iconChanged: false,
        isActive: configuredService.isActive,
        basePriceMinInput: "150000",
        basePriceMaxInput: "450000",
      });

      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.hasChanges).toBe(false);
        expect(res.body).toEqual({});
      }
    });

    it("sends complete valid pair when reconfiguring legacy record with missing or invalid price range", () => {
      const halfLegacy: ServiceItem = {
        ...baseLegacyService,
        isActive: false,
        basePriceMin: "150000",
        basePriceMax: null,
      };
      const halfFixed = validateAndBuildEditServiceBody({
        service: halfLegacy,
        name: halfLegacy.name,
        categoryId: halfLegacy.categoryId,
        description: halfLegacy.description ?? "",
        iconUrl: null,
        iconChanged: false,
        isActive: halfLegacy.isActive,
        basePriceMinInput: "150000",
        basePriceMaxInput: "450000",
      });
      expect(halfFixed.success).toBe(true);
      if (halfFixed.success) {
        expect(halfFixed.body).toEqual({
          basePriceMin: 150000,
          basePriceMax: 450000,
        });
      }

      const invalidLegacyRange: ServiceItem = {
        ...baseLegacyService,
        basePriceMin: "500000",
        basePriceMax: "400000",
      };
      const rangeFixed = validateAndBuildEditServiceBody({
        service: invalidLegacyRange,
        name: invalidLegacyRange.name,
        categoryId: invalidLegacyRange.categoryId,
        description: invalidLegacyRange.description ?? "",
        iconUrl: null,
        iconChanged: false,
        isActive: invalidLegacyRange.isActive,
        basePriceMinInput: "500000",
        basePriceMaxInput: "650000",
      });
      expect(rangeFixed.success).toBe(true);
      if (rangeFixed.success) {
        expect(rangeFixed.body).toEqual({
          basePriceMin: 500000,
          basePriceMax: 650000,
        });
      }
    });

    it("omits prices, unchanged metadata, iconUrl, and isActive when editing name on legacy service missing prices", () => {
      const res = validateAndBuildEditServiceBody({
        service: baseLegacyService,
        name: "Vệ sinh tủ lạnh mới",
        categoryId: baseLegacyService.categoryId,
        description: baseLegacyService.description ?? "",
        iconUrl: null,
        iconChanged: false,
        isActive: baseLegacyService.isActive,
        basePriceMinInput: "",
        basePriceMaxInput: "",
      });

      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.body).toEqual({ name: "Vệ sinh tủ lạnh mới" });
        expect("basePriceMin" in res.body).toBe(false);
        expect("basePriceMax" in res.body).toBe(false);
        expect("isActive" in res.body).toBe(false);
        expect("iconUrl" in res.body).toBe(false);
      }
    });

    it("blocks activating an inactive legacy service without a valid price pair", () => {
      const inactiveLegacy: ServiceItem = {
        ...baseLegacyService,
        isActive: false,
      };

      const res = validateAndBuildEditServiceBody({
        service: inactiveLegacy,
        name: inactiveLegacy.name,
        categoryId: inactiveLegacy.categoryId,
        description: "",
        iconUrl: null,
        iconChanged: false,
        isActive: true,
        basePriceMinInput: "",
        basePriceMaxInput: "",
      });

      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.fieldErrors.basePriceMin).toBeTruthy();
        expect(res.fieldErrors.basePriceMax).toBeTruthy();
      }
    });

    it("blocks clearing previously configured prices", () => {
      const res = validateAndBuildEditServiceBody({
        service: configuredService,
        name: configuredService.name,
        categoryId: configuredService.categoryId,
        description: configuredService.description ?? "",
        iconUrl: configuredService.iconUrl,
        iconChanged: false,
        isActive: configuredService.isActive,
        basePriceMinInput: "",
        basePriceMaxInput: "",
      });

      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.fieldErrors.basePriceMin).toBeTruthy();
        expect(res.fieldErrors.basePriceMax).toBeTruthy();
      }
    });
  });

  describe("resolveConflictBaselineState (P2-01)", () => {
    it("keeps user-edited Min, syncs untouched Max/name from latest server data, and validates combined range", () => {
      const latestServer: ServiceItem = {
        ...configuredService,
        name: "Sửa máy lạnh Pro",
        basePriceMin: "150000",
        basePriceMax: "600000",
      };

      const merged = resolveConflictBaselineState({
        previousBaseline: configuredService,
        latestService: latestServer,
        currentForm: {
          name: configuredService.name,
          categoryId: configuredService.categoryId,
          description: configuredService.description ?? "",
          isActive: configuredService.isActive,
          basePriceMinInput: "250000",
          basePriceMaxInput: "450000",
        },
      });

      expect(merged.dirtyFields.basePriceMin).toBe(true);
      expect(merged.dirtyFields.basePriceMax).toBe(false);
      expect(merged.dirtyFields.name).toBe(false);
      expect(merged.nextForm.basePriceMinInput).toBe("250000");
      expect(merged.nextForm.basePriceMaxInput).toBe("600000");
      expect(merged.nextForm.name).toBe("Sửa máy lạnh Pro");
      expect(merged.fieldErrors).toEqual({});

      // If Admin B lowered basePriceMax below Admin A's edited min -> immediate range error
      const loweredServer: ServiceItem = {
        ...configuredService,
        basePriceMax: "200000",
      };
      const invalidMerged = resolveConflictBaselineState({
        previousBaseline: configuredService,
        latestService: loweredServer,
        currentForm: {
          name: configuredService.name,
          categoryId: configuredService.categoryId,
          description: configuredService.description ?? "",
          isActive: configuredService.isActive,
          basePriceMinInput: "250000",
          basePriceMaxInput: "450000",
        },
      });
      expect(invalidMerged.nextForm.basePriceMaxInput).toBe("200000");
      expect(invalidMerged.fieldErrors.basePriceMax).toBeTruthy();
    });
  });

  describe("extractServiceApiError", () => {
    it("distinguishes 409 duplicate name vs 409 concurrent price/update conflict", () => {
      const dupErr = new HttpError({
        status: 409,
        payload: {
          code: "CONFLICT",
          message: "Tên dịch vụ đã tồn tại trong danh mục",
        },
      });
      const dupParsed = extractServiceApiError(dupErr, "Fallback");
      expect(dupParsed.conflictType).toBe("duplicate_name");
      expect(dupParsed.shouldRefresh).toBe(false);
      expect(dupParsed.fieldErrors.name).toBe(
        "Tên dịch vụ đã tồn tại trong danh mục",
      );

      const priceConflictErr = new HttpError({
        status: 409,
        payload: {
          code: "CONFLICT",
          message: "Dịch vụ đã bị cập nhật bởi quản trị viên khác",
        },
      });
      const conflictParsed = extractServiceApiError(
        priceConflictErr,
        "Fallback",
      );
      expect(conflictParsed.conflictType).toBe("concurrent_update");
      expect(conflictParsed.shouldRefresh).toBe(true);
    });

    it("recognizes exact backend duplicate name message as duplicate_name instead of concurrent conflict", () => {
      const backendDupErr = new HttpError({
        status: 409,
        payload: {
          statusCode: 409,
          code: "CONFLICT",
          message: "Service 'Sửa máy lạnh' already exists in this category",
        },
      });

      const parsed = extractServiceApiError(backendDupErr, "Fallback");
      expect(parsed.conflictType).toBe("duplicate_name");
      expect(parsed.shouldRefresh).toBe(false);
      expect(parsed.fieldErrors.name).toBe(
        "Service 'Sửa máy lạnh' already exists in this category",
      );
    });

    it("maps 400 INVALID_CATALOG_PRICE_RANGE to basePriceMax inline error with shouldRefresh=true (P2-02)", () => {
      const rangeErr = new HttpError({
        status: 400,
        payload: {
          code: "INVALID_CATALOG_PRICE_RANGE",
          message: "Khoảng giá không hợp lệ",
        },
      });
      const rangeParsed = extractServiceApiError(rangeErr, "Fallback");
      expect(rangeParsed.fieldErrors.basePriceMax).toBe(
        "Khoảng giá không hợp lệ",
      );
      expect(rangeParsed.shouldRefresh).toBe(true);
      expect(rangeParsed.isPriceRangeError).toBe(true);
    });

    it("maps 400 INVALID_INSPECTION_FEE to inspectionFee inline error", () => {
      const feeErr = new HttpError({
        status: 400,
        payload: {
          code: "INVALID_INSPECTION_FEE",
          message: "Phí khảo sát không hợp lệ",
        },
      });
      const feeParsed = extractServiceApiError(feeErr, "Fallback");
      expect(feeParsed.fieldErrors.inspectionFee).toBe(
        "Phí khảo sát không hợp lệ",
      );
      expect(feeParsed.shouldRefresh).toBe(false);
    });

    it("detects baseline changes accurately via hasServiceBaselineChanged", () => {
      expect(
        hasServiceBaselineChanged(configuredService, {
          ...configuredService,
          basePriceMin: "0150000",
        }),
      ).toBe(false);
      expect(
        hasServiceBaselineChanged(configuredService, {
          ...configuredService,
          basePriceMax: "300000",
        }),
      ).toBe(true);
      expect(
        hasServiceBaselineChanged(baseLegacyService, {
          ...baseLegacyService,
          basePriceMin: "0",
        }),
      ).toBe(true);
    });

    it("maps 400 VALIDATION_ERROR fieldErrors for all fields", () => {
      const err = new HttpError({
        status: 400,
        payload: {
          code: "VALIDATION_ERROR",
          message: "Dữ liệu không hợp lệ",
          data: {
            fieldErrors: {
              description: ["Mô tả quá dài"],
              isActive: "Không thể kích hoạt dịch vụ này",
              basePriceMin: ["Giá tối thiểu phải >= 1"],
              basePriceMax: "Giá tối đa không hợp lệ",
            },
          },
        },
      });

      const extracted = extractServiceApiError(err, "Fallback");
      expect(extracted.fieldErrors).toEqual({
        description: "Mô tả quá dài",
        isActive: "Không thể kích hoạt dịch vụ này",
        basePriceMin: "Giá tối thiểu phải >= 1",
        basePriceMax: "Giá tối đa không hợp lệ",
      });
      expect(extracted.shouldRefresh).toBe(false);
    });

    it("checks hasValidConfiguredPricePair accurately", () => {
      expect(
        hasValidConfiguredPricePair({
          basePriceMin: "150000",
          basePriceMax: "450000",
        }),
      ).toBe(true);
      expect(
        hasValidConfiguredPricePair({
          basePriceMin: "0",
          basePriceMax: "450000",
        }),
      ).toBe(false);
      expect(
        hasValidConfiguredPricePair({
          basePriceMin: "450000",
          basePriceMax: "150000",
        }),
      ).toBe(false);
    });
  });

  describe("resolveCachedImageUpload (P3-01)", () => {
    it("reuses cached URL for identical File and calls upload again for new File", async () => {
      const fileA = new File(["a"], "a.png", { type: "image/png" });
      const fileB = new File(["b"], "b.png", { type: "image/png" });
      const upload = vi
        .fn()
        .mockResolvedValueOnce({
          payload: { data: { url: "https://cdn.example.com/a.png" } },
        })
        .mockResolvedValueOnce({
          payload: { data: { url: "https://cdn.example.com/b.png" } },
        });

      const first = await resolveCachedImageUpload({
        selectedFile: fileA,
        cache: null,
        upload,
      });
      expect(first.url).toBe("https://cdn.example.com/a.png");
      expect(upload).toHaveBeenCalledTimes(1);

      const retry = await resolveCachedImageUpload({
        selectedFile: fileA,
        cache: first.nextCache,
        upload,
      });
      expect(retry.url).toBe("https://cdn.example.com/a.png");
      expect(upload).toHaveBeenCalledTimes(1);

      const changed = await resolveCachedImageUpload({
        selectedFile: fileB,
        cache: first.nextCache,
        upload,
      });
      expect(changed.url).toBe("https://cdn.example.com/b.png");
      expect(upload).toHaveBeenCalledTimes(2);
    });
  });
});

describe("HG-111 inspection fee", () => {
  const form = {
    name: configuredService.name, categoryId: configuredService.categoryId,
    description: configuredService.description ?? "", iconUrl: configuredService.iconUrl,
    isActive: true, basePriceMinInput: "150000", basePriceMaxInput: "450000",
  };

  it.each(["0", "50000", "9999999999"])("creates numeric fee %s", (fee) => {
    const result = validateAndBuildCreateServiceBody({ ...form, inspectionFeeInput: fee });
    expect(result).toMatchObject({ success: true, body: { inspectionFee: Number(fee) } });
  });
  it.each(["-1", "1.5", "50,000", "10000000000", "abc"])("rejects invalid fee %s", (fee) => {
    expect(validateAndBuildCreateServiceBody({ ...form, inspectionFeeInput: fee })).toMatchObject({
      success: false, fieldErrors: { inspectionFee: expect.any(String) },
    });
  });
  it("omits absent fee and leaves unchanged zero out of PATCH", () => {
    const create = validateAndBuildCreateServiceBody({ ...form, inspectionFeeInput: "" });
    expect(create.success && create.body).not.toHaveProperty("inspectionFee");
    const edit = validateAndBuildEditServiceBody({ ...form, service: { ...configuredService, inspectionFee: "0" }, inspectionFeeInput: "00" });
    expect(edit).toEqual({ success: true, hasChanges: false, body: {} });
  });
  it("sets zero from legacy; blocks clearing configured fee because API does not accept null", () => {
    expect(validateAndBuildEditServiceBody({ ...form, service: configuredService, inspectionFeeInput: "0" }))
      .toEqual({ success: true, hasChanges: true, body: { inspectionFee: 0 } });
    expect(validateAndBuildEditServiceBody({ ...form, service: { ...configuredService, inspectionFee: "50000" }, inspectionFeeInput: "" }))
      .toMatchObject({ success: false, fieldErrors: { inspectionFee: expect.any(String) } });
  });
  it("recognizes server fee change and merges untouched fee without overwriting it", () => {
    const previousBaseline = { ...configuredService, inspectionFee: "0" };
    const latestService = { ...configuredService, inspectionFee: "70000" };
    expect(hasServiceBaselineChanged(previousBaseline, latestService)).toBe(true);
    const merged = resolveConflictBaselineState({ previousBaseline, latestService, currentForm: { ...form, inspectionFeeInput: "0" } });
    expect(merged.dirtyFields.inspectionFee).toBe(false);
    expect(merged.nextForm.inspectionFeeInput).toBe("70000");
    const dirty = resolveConflictBaselineState({ previousBaseline, latestService, currentForm: { ...form, inspectionFeeInput: "50000" } });
    expect(dirty.nextForm.inspectionFeeInput).toBe("50000");
  });
});
