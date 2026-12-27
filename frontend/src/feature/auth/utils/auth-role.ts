import type { AuthUserType } from "../schemas/auth.schema";

export function isAdminUser(
  user: Pick<AuthUserType, "roles"> | null | undefined,
): boolean {
  if (!Array.isArray(user?.roles)) return false;

  return user.roles.some(
    (role) =>
      typeof role === "string" &&
      role.trim().toLowerCase().replace(/^role[_-]?/, "") === "admin",
  );
}
