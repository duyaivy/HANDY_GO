import { describe, expect, it } from "vitest";
import { HttpError } from "@/shared/api/http";
import { ServiceItem } from "../types";
import {
  MAX_SERVICE_PRICE,
  UNCONFIGURED_PRICE_LABEL,
  extractServiceApiError,
  formatServicePriceVnd,
  hasValidConfiguredPricePair,
  parseServicePriceInput,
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

describe("service-price utilities", () => {
  describe("formatServicePriceVnd", () => {
    it("formats valid integer string and number prices in VND", () => {
      expect(formatServicePriceVnd("150000")).toBe("150.000 ₫");
      expect(formatServicePriceVnd(450000)).toBe("450.000 ₫");
      expect(formatServicePriceVnd("9999999999")).toBe("9.999.999.999 ₫");
    });

    it("returns Chưa cấu hình for null, undefined, empty, or invalid values", () => {
      expect(formatServicePriceVnd(null)).toBe(UNCONFIGURED_PRICE_LABEL);
      expect(formatServicePriceVnd(undefined)).toBe(UNCONFIGURED_PRICE_LABEL);
      expect(formatServicePriceVnd("")).toBe(UNCONFIGURED_PRICE_LABEL);
      expect(formatServicePriceVnd("150000.5")).toBe(UNCONFIGURED_PRICE_LABEL);
      expect(formatServicePriceVnd("-100")).toBe(UNCONFIGURED_PRICE_LABEL);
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

  describe("validateAndBuildEditServiceBody", () => {
    it("omits prices and isActive when editing metadata on a legacy service missing prices", () => {
      const res = validateAndBuildEditServiceBody({
        service: baseLegacyService,
        name: "Vệ sinh tủ lạnh mới",
        categoryId: "cat-1",
        description: "Mô tả cập nhật",
        iconUrl: null,
        isActive: true,
        basePriceMinInput: "",
        basePriceMaxInput: "",
      });

      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.body).toEqual({
          name: "Vệ sinh tủ lạnh mới",
          categoryId: "cat-1",
          description: "Mô tả cập nhật",
          iconUrl: null,
        });
        expect("basePriceMin" in res.body).toBe(false);
        expect("basePriceMax" in res.body).toBe(false);
        expect("isActive" in res.body).toBe(false);
      }
    });

    it("sends complete valid pair when finishing configuration of half-configured legacy service", () => {
      const halfLegacy: ServiceItem = {
        ...baseLegacyService,
        isActive: false,
        basePriceMin: "150000",
        basePriceMax: null,
      };

      const res = validateAndBuildEditServiceBody({
        service: halfLegacy,
        name: halfLegacy.name,
        categoryId: halfLegacy.categoryId,
        description: halfLegacy.description ?? "",
        iconUrl: null,
        isActive: true,
        basePriceMinInput: "150000",
        basePriceMaxInput: "450000",
      });

      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.body.basePriceMin).toBe(150000);
        expect(res.body.basePriceMax).toBe(450000);
        expect(res.body.isActive).toBe(true);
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
      const configured: ServiceItem = {
        ...baseLegacyService,
        basePriceMin: "150000",
        basePriceMax: "450000",
      };

      const res = validateAndBuildEditServiceBody({
        service: configured,
        name: configured.name,
        categoryId: configured.categoryId,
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

    it("checks hasValidConfiguredPricePair accurately", () => {
      expect(
        hasValidConfiguredPricePair({
          basePriceMin: "150000",
          basePriceMax: "450000",
        }),
      ).toBe(true);
      expect(
        hasValidConfiguredPricePair({
          basePriceMin: "450000",
          basePriceMax: "150000",
        }),
      ).toBe(false);
      expect(
        hasValidConfiguredPricePair({
          basePriceMin: null,
          basePriceMax: "450000",
        }),
      ).toBe(false);
    });
  });

  describe("extractServiceApiError", () => {
    it("maps 400 VALIDATION_ERROR fieldErrors", () => {
      const err = new HttpError({
        status: 400,
        payload: {
          code: "VALIDATION_ERROR",
          message: "Dữ liệu không hợp lệ",
          data: {
            fieldErrors: {
              basePriceMin: ["Giá tối thiểu phải >= 1"],
              basePriceMax: "Giá tối đa không hợp lệ",
            },
          },
        },
      });

      const extracted = extractServiceApiError(err, "Fallback");
      expect(extracted.fieldErrors.basePriceMin).toBe("Giá tối thiểu phải >= 1");
      expect(extracted.fieldErrors.basePriceMax).toBe("Giá tối đa không hợp lệ");
      expect(extracted.shouldRefresh).toBe(false);
    });

    it("maps 400 INVALID_CATALOG_PRICE_RANGE and 409 CONFLICT", () => {
      const rangeErr = new HttpError({
        status: 400,
        payload: {
          code: "INVALID_CATALOG_PRICE_RANGE",
          message: "Khoảng giá không hợp lệ",
        },
      });
      const rangeParsed = extractServiceApiError(rangeErr, "Fallback");
      expect(rangeParsed.fieldErrors.basePriceMax).toBe("Khoảng giá không hợp lệ");

      const conflictErr = new HttpError({
        status: 409,
        payload: {
          code: "CONFLICT",
          message: "Dịch vụ đã bị cập nhật bởi quản trị viên khác",
        },
      });
      const conflictParsed = extractServiceApiError(conflictErr, "Fallback");
      expect(conflictParsed.shouldRefresh).toBe(true);
      expect(conflictParsed.formError).toBe(
        "Dịch vụ đã bị cập nhật bởi quản trị viên khác",
      );
    });
  });
});
