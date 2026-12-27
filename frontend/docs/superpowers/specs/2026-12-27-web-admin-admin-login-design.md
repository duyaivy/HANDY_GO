# Web Admin Admin Login Fix

## Intent
Prevent non-Admin accounts from entering or remaining in the HANDY_GO Web Admin session.

## Goals
- Check Admin role in the Next.js login Route Handler before setting HttpOnly cookies.
- Return 403 for a login response without an Admin role and leave the existing login form visible.
- Revoke a newly issued non-Admin refresh token through the existing backend logout API.
- Detect old non-Admin sessions during login and dashboard session validation without creating Login/Dashboard redirect loops.
- Add “Đăng nhập bằng tài khoản khác” to the existing access-denied view. It must clear cookies and refresh-session cache, show an error if cleanup fails, and only redirect to `/login` after successful cleanup.
- Keep existing authentication/logout mechanisms and UI styling.

## Non-goals / Anti-goals
- No Mobile App, Public Web, or backend authorization changes.
- No token storage in localStorage.
- No changes to existing backend permission enforcement.

## Approach
Create one shared `isAdminUser` helper under the auth feature and reuse it in login, refresh, and session hooks. Keep role normalization consistent with the existing accepted formats (`admin`, `ROLE_ADMIN`, `ROLE-ADMIN`, and case-insensitive variants).

The login Route Handler rejects non-Admin users before cookie mutation. The refresh Route Handler also rejects non-Admin users with 403 before setting refreshed cookies. The login and dashboard guards show the access-denied UI for 403 and never redirect an Admin-ineligible session to Dashboard.

The logout cleanup for switching accounts uses `authApiRequest.logout()` when available, with `clearAuthSessionCookies()` for local/session cache cleanup; it reuses the existing logout route and cache invalidation.
