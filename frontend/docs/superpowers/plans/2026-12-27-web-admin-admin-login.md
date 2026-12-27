# Web Admin Admin Login Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop non-Admin accounts from creating or retaining a Web Admin session and let denied users switch accounts safely.

**Architecture:** Add a shared Admin-role predicate, enforce it in login/refresh Route Handlers before cookie writes, and make both auth guards share a no-loop access-denied flow. Reuse existing logout and refresh-cache helpers for account switching.

**Tech Stack:** Next.js 16 Route Handlers, React 19, TypeScript, TanStack Query, Vitest, Testing Library

**Spec:** `docs/superpowers/specs/2026-12-27-web-admin-admin-login-design.md`

## Global Constraints
- Keep the current Web Admin UI unchanged except for the necessary access-denied account-switch action.
- Do not modify Mobile App, Public Web, or backend authorization.
- Do not store tokens in localStorage.
- Return 403 for non-Admin login/refresh and do not set auth cookies.
- Revoke newly issued non-Admin refresh tokens when possible.
- Preserve existing form values and show the login form again after 403.

## Review Focus
- Non-Admin login with valid credentials: test 403, no cookie mutation, refresh token revoked, login form remains.
- Old non-Admin session: test Login guard and Dashboard guard show forbidden UI instead of redirect loop.
- Admin login/refresh/logout: test successful redirects, refresh cookies, and logout cleanup.
- Role normalization: test `admin`, `ROLE_ADMIN`, `ROLE-ADMIN`, and mixed case.
- Cleanup failure: test account-switch button exposes retryable error and never redirects.

---

### Task 1: Shared Admin-role validation

**Files:**
- Create: `src/feature/auth/utils/auth-role.ts`
- Modify: `src/feature/auth/hook/use-auto-refresh-token.ts`
- Test: `src/feature/auth/__tests__/auth-role.test.ts`

**Interfaces:**
- Consumes: `AuthUserType.roles`
- Produces: `export function isAdminUser(user: Pick<AuthUserType, "roles"> | null | undefined): boolean`

- [ ] **Step 1: Write the failing test**

Add cases asserting `admin`, `ADMIN`, `ROLE_ADMIN`, and `ROLE-ADMIN` are accepted and `customer`, `worker`, missing roles, and missing user are rejected.

- [ ] **Step 2: Run test and verify it fails**

Run: `npm test -- src/feature/auth/__tests__/auth-role.test.ts`
Expected: FAIL because `auth-role.ts` does not exist.

- [ ] **Step 3: Implement shared role helper**

Create `isAdminUser` with normalized role checks and replace the duplicate inline role check in `use-auto-refresh-token.ts`.

- [ ] **Step 4: Run test and verify it passes**

Run: `npm test -- src/feature/auth/__tests__/auth-role.test.ts`
Expected: PASS.

### Task 2: Reject non-Admin login and revoke issued session

**Files:**
- Modify: `src/app/api/auth/login/route.ts`
- Test: `src/feature/auth/__tests__/admin-login-route.test.ts`

**Interfaces:**
- Consumes: `AuthUserType` and `authApiRequest.sLogout`
- Produces: 403 JSON response for non-Admin login and no `Set-Cookie` auth cookies

- [ ] **Step 1: Write failing route tests**

Test Admin login sets access/refresh cookies and returns user data. Test non-Admin login returns 403, calls backend logout with the returned refresh token, and returns no auth cookies.

- [ ] **Step 2: Run test and verify it fails**

Run: `npm test -- src/feature/auth/__tests__/admin-login-route.test.ts`
Expected: FAIL with non-Admin login still setting cookies.

- [ ] **Step 3: Implement login guard**

Validate token fields and `isAdminUser(user)` before constructing the success response. For non-Admin users call `sLogout({ refreshToken })`; revoke failure must not change the 403 outcome.

- [ ] **Step 4: Run test and verify it passes**

Run: `npm test -- src/feature/auth/__tests__/admin-login-route.test.ts`
Expected: PASS.

### Task 3: Reject old non-Admin refresh sessions

**Files:**
- Modify: `src/app/api/auth/refresh-token/route.ts`
- Test: `src/feature/auth/__tests__/admin-refresh-route.test.ts`

**Interfaces:**
- Consumes: refresh response `user.roles`
- Produces: 403 before cookie mutation for non-Admin refresh

- [ ] **Step 1: Write failing route tests**

Test Admin refresh sets refreshed cookies. Test non-Admin refresh returns 403 and sets no auth cookies.

- [ ] **Step 2: Run test and verify it fails**

Run: `npm test -- src/feature/auth/__tests__/admin-refresh-route.test.ts`
Expected: FAIL because refresh currently accepts non-Admin.

- [ ] **Step 3: Implement refresh guard**

Validate refreshed tokens and call `isAdminUser(user)` before constructing refreshed cookies.

- [ ] **Step 4: Run test and verify it passes**

Run: `npm test -- src/feature/auth/__tests__/admin-refresh-route.test.ts`
Expected: PASS.

### Task 4: Add no-loop denied screens and account switching

**Files:**
- Modify: `src/feature/auth/component/login-session-guard.tsx`
- Modify: `src/feature/auth/component/auth-session.tsx`
- Test: `src/feature/auth/__tests__/admin-session-guard.test.tsx`

**Interfaces:**
- Consumes: existing `authApiRequest.logout`, `clearAuthSessionCookies`
- Produces: forbidden UI with button named “Đăng nhập bằng tài khoản khác”

- [ ] **Step 1: Write failing component tests**

Test login guard 403 shows forbidden UI and never redirects Dashboard. Test dashboard guard 403 shows forbidden UI and button. Test clicking the button calls logout/clear cleanup and redirects only after success; test cleanup failure keeps the UI and shows retryable error.

- [ ] **Step 2: Run test and verify it fails**

Run: `npm test -- src/feature/auth/__tests__/admin-session-guard.test.tsx`
Expected: FAIL because denied screens lack the switch-account action.

- [ ] **Step 3: Implement denied screens**

Reuse existing logout API and `clearAuthSessionCookies()`. Clear cache/cookies first, then call `window.location.replace("/login")` only on success. Keep a separate loading/error state.

- [ ] **Step 4: Run test and verify it passes**

Run: `npm test -- src/feature/auth/__tests__/admin-session-guard.test.tsx`
Expected: PASS.

### Task 5: Regression coverage for the login form

**Files:**
- Modify or create: `src/feature/auth/__tests__/admin-login-form.test.tsx`

- [ ] **Step 1: Write failing form test**

Mock login mutation to return a 403 `HttpError` and verify a role message is shown while inputs remain on the form and `/manager/dashboard` is not called.

- [ ] **Step 2: Run test and verify it fails**

Run: `npm test -- src/feature/auth/__tests__/admin-login-form.test.tsx`
Expected: FAIL if login form redirects or clears fields on 403.

- [ ] **Step 3: Implement the minimal form behavior**

Preserve existing form state and ensure existing catch handling does not redirect on 403. Add only a specific Admin-role message if needed.

- [ ] **Step 4: Run test and verify it passes**

Run: `npm test -- src/feature/auth/__tests__/admin-login-form.test.tsx`
Expected: PASS.

### Task 6: Full validation and branch preparation

- [ ] **Step 1: Run targeted auth tests**

Run: `npm test -- src/feature/auth/__tests__/auth-role.test.ts src/feature/auth/__tests__/admin-login-route.test.ts src/feature/auth/__tests__/admin-refresh-route.test.ts src/feature/auth/__tests__/admin-session-guard.test.tsx src/feature/auth/__tests__/admin-login-form.test.tsx`
Expected: all targeted tests pass.

- [ ] **Step 2: Run lint**

Run: `npm run lint`
Expected: no lint errors.

- [ ] **Step 3: Run build**

Run: `npm run build`
Expected: successful production build.

- [ ] **Step 4: Review diff**

Run: `git --no-pager diff --stat; git --no-pager diff`
Ensure only Web Admin auth files and tests/docs changed.

- [ ] **Step 5: Commit and create PR**

Run: `git add ... && git diff --cached --check && git commit -m "fix(web-admin): block non-admin login sessions" -m "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>" && git push -u origin fix/web-admin-login-session`
Then use GitHub PR tooling to create a PR with summary and test evidence.
