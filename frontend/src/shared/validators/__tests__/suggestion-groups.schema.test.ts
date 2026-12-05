import { describe, expect, it } from "vitest";
import {
  MAX_SUGGESTION_GROUPS,
  MAX_SUGGESTION_OPTIONS,
  areSuggestionGroupsEqual,
  parseSuggestionGroupsJson,
  validateAndNormalizeSuggestionGroups,
} from "../suggestion-groups.schema";

describe("suggestion-groups.schema", () => {
  it("normalizes empty array to null and never returns []", () => {
    const res = validateAndNormalizeSuggestionGroups([]);
    expect(res).toEqual({ success: true, groups: null });
  });

  it("validates key pattern, duplicates, group max (6), and options max (15)", () => {
    const invalidKey = validateAndNormalizeSuggestionGroups([
      {
        key: "Invalid Key!",
        label: "Tình trạng",
        descriptionPrefix: "",
        selectionMode: "single",
        options: ["Hư hỏng"],
      },
    ]);
    expect(invalidKey.success).toBe(false);
    if (!invalidKey.success) {
      expect(invalidKey.groupErrors[0]?.key).toBeTruthy();
    }

    const dupKey = validateAndNormalizeSuggestionGroups([
      {
        key: "issue",
        label: "Nhóm 1",
        descriptionPrefix: "",
        selectionMode: "single",
        options: ["A"],
      },
      {
        key: "issue",
        label: "Nhóm 2",
        descriptionPrefix: "",
        selectionMode: "single",
        options: ["B"],
      },
    ]);
    expect(dupKey.success).toBe(false);
    if (!dupKey.success) {
      expect(dupKey.groupErrors[1]?.key).toContain("trùng");
    }

    const tooManyGroups = validateAndNormalizeSuggestionGroups(
      Array.from({ length: MAX_SUGGESTION_GROUPS + 1 }, (_, i) => ({
        key: `group_${i}`,
        label: `Nhóm ${i}`,
        descriptionPrefix: "",
        selectionMode: "single" as const,
        options: ["Chip 1"],
      })),
    );
    expect(tooManyGroups.success).toBe(false);

    const tooManyOptions = validateAndNormalizeSuggestionGroups([
      {
        key: "issue",
        label: "Tình trạng",
        descriptionPrefix: "",
        selectionMode: "multiple",
        options: Array.from(
          { length: MAX_SUGGESTION_OPTIONS + 1 },
          (_, i) => `Opt ${i}`,
        ),
      },
    ]);
    expect(tooManyOptions.success).toBe(false);
    if (!tooManyOptions.success) {
      expect(tooManyOptions.groupErrors[0]?.options).toBeTruthy();
    }
  });

  it("parses valid sample JSON and rejects [] or invalid selectionMode", () => {
    const sampleJson = JSON.stringify([
      {
        key: "issue",
        label: "Tình trạng thiết bị",
        descriptionPrefix: "Tình trạng",
        selectionMode: "single",
        options: ["Không lạnh / yếu lạnh", "Chảy nước", "Chưa rõ"],
      },
      {
        key: "severity",
        label: "Mức độ",
        descriptionPrefix: "Mức độ",
        selectionMode: "multiple",
        options: ["Bình thường", "Khẩn cấp"],
      },
    ]);

    const parsed = parseSuggestionGroupsJson(sampleJson);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.groups).toHaveLength(2);
      expect(parsed.groups[0].key).toBe("issue");
      expect(parsed.groups[1].selectionMode).toBe("multiple");
    }

    expect(parseSuggestionGroupsJson("[]").success).toBe(false);
    expect(parseSuggestionGroupsJson("{bad").success).toBe(false);
    expect(
      parseSuggestionGroupsJson(
        JSON.stringify([
          {
            key: "issue",
            label: "Tình trạng",
            selectionMode: "invalid_mode",
            options: ["A"],
          },
        ]),
      ).success,
    ).toBe(false);
  });

  it("compares normalized suggestionGroups equality accurately", () => {
    expect(areSuggestionGroupsEqual(null, [])).toBe(true);
    expect(areSuggestionGroupsEqual(null, undefined)).toBe(true);
    expect(
      areSuggestionGroupsEqual(
        [
          {
            key: "issue",
            label: "Tình trạng",
            selectionMode: "single",
            options: ["A", "B"],
          },
        ],
        [
          {
            key: "issue",
            label: "Tình trạng",
            options: ["A", "B"],
          },
        ],
      ),
    ).toBe(true);
  });
});
