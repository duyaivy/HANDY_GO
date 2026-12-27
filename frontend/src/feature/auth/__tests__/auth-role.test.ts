import { describe, expect, it } from "vitest";
import { isAdminUser } from "../utils/auth-role";

describe("isAdminUser", () => {
  it.each(["admin", "ADMIN", "ROLE_ADMIN", "ROLE-ADMIN"])(
    "accepts the normalized Admin role %s",
    (role) => {
      expect(isAdminUser({ roles: [role] })).toBe(true);
    },
  );

  it.each([
    ["customer", ["customer"]],
    ["worker", ["worker"]],
    ["missing roles", []],
  ])("rejects %s", (_label, roles) => {
    expect(isAdminUser({ roles })).toBe(false);
  });

  it("rejects a missing user", () => {
    expect(isAdminUser(undefined)).toBe(false);
  });
});
