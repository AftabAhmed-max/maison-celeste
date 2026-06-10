# Maison Celeste Audit Report

Audit date: 2026-06-09
Project: Next.js 16.2.5 hotel reservation system

## Executive Summary

This system is not production ready for real reservations or payments. The public marketing pages are mostly functional, but the reservation, admin, payment, and data-access architecture has serious security and integrity gaps.

The highest risk is that booking and admin mutations rely heavily on browser-side Supabase access and client-supplied payment/booking data. Razorpay signatures are checked, but the server does not independently verify the order amount, booking price, availability, room capacity, payment status, or idempotency before inserting a confirmed booking.

## Scores

- Production Readiness Score: 3/10
- Security Score: 2/10
- Performance Score: 5/10

## Verification Performed

- Read local Next.js 16.2.5 docs under `node_modules/next/dist/docs/`, including authentication, route handlers, data security, CSP, backend-for-frontend, environment variables, and production checklist guidance.
- Reviewed authentication, authorization, admin access, Supabase access, Razorpay payment flow, booking flow, API routes, security headers, performance patterns, and Playwright tests.
- Ran `npm run lint`: failed with 31 errors and 5 warnings.
- Ran `node_modules\.bin\tsc.cmd --noEmit --incremental false`: passed.
- Ran `npm audit --json`: failed status because vulnerabilities were found.
- Did not run `next build` or Playwright tests because they write `.next`, `playwright-report`, and/or `test-results` artifacts, and the request said not to modify files other than this report.

## Top 10 Issues Before Production Launch

1. Replace the unsigned `admin_session=1` cookie with real signed/encrypted admin sessions and role checks.
2. Move admin booking reads and cancellations out of browser-side Supabase and into authenticated server routes.
3. Rebuild Razorpay order creation so amount, currency, room, dates, guests, and price are computed on the server.
4. Rebuild Razorpay verification so it verifies order amount/status with Razorpay and matches a server-created pending booking.
5. Add server-side transactional availability checks and database constraints to prevent overbooking.
6. Add Supabase schema, RLS policies, constraints, and a server-only service-role data access layer.
7. Upgrade Next.js from `16.2.5` to at least `16.2.7` to address the high-severity proxy bypass advisory.
8. Add rate limiting, schema validation, content-type checks, and request-size limits to all public API routes.
9. Fix CSP/security headers, especially `frame-ancestors *`, missing HSTS, and third-party script policy.
10. Add real Playwright coverage for booking, payment mocks, admin auth, account authorization, and API abuse cases.

## Detailed Findings

### 1. Critical - Admin session is a forgeable static cookie

- Filename: `src/app/api/admin/login/route.ts`, `src/app/api/admin/check/route.ts`, `src/proxy.ts`
- Exact code location: `src/app/api/admin/login/route.ts:12-19`, `src/app/api/admin/check/route.ts:3-8`, `src/proxy.ts:6-10`
- Why it is a problem: A successful login sets `admin_session` to the literal value `1`, and every later check only compares the cookie to `1`. There is no signature, encryption, session id, rotation, database session, role, expiry validation beyond client cookie metadata, or binding to an admin identity. Anyone who can set that cookie in their browser can satisfy the admin API check.
- Recommended fix: Use a signed/encrypted session cookie, for example with `jose` or a vetted auth library. Store a session id server-side or sign a minimal JWT with `sub`, `role`, `iat`, and `exp`. Verify it inside every admin route and mutation, not only in proxy.

### 2. Critical - Admin dashboard reads and mutates bookings directly from the browser

- Filename: `src/app/admin/page.tsx`
- Exact code location: `src/app/admin/page.tsx:5`, `src/app/admin/page.tsx:241-248`, `src/app/admin/page.tsx:273-278`
- Why it is a problem: The admin page imports the public Supabase client and queries/cancels bookings from client-side code. If Supabase RLS allows this, any user with the anon key can read guest PII and cancel bookings outside the dashboard. If RLS blocks it, the admin dashboard cannot work reliably.
- Recommended fix: Remove direct Supabase admin access from client components. Create server-only admin route handlers or server actions that verify an admin role, use a server-side Supabase service client, return minimal DTOs, and perform audited mutations.

### 3. High - Admin UI is only protected by client state

- Filename: `src/app/admin/page.tsx`
- Exact code location: `src/app/admin/page.tsx:223-239`, `src/app/admin/page.tsx:297-319`
- Why it is a problem: `/admin` itself is publicly rendered and only flips `authed` after `/api/admin/check` returns OK. The admin implementation, Supabase table names, selected fields, and cancellation logic are shipped to every visitor.
- Recommended fix: Move admin to a server component route that verifies the admin session before rendering sensitive UI, or redirect unauthenticated users before sending admin code/data. Keep all privileged data access server-side.

### 4. High - Admin login has no rate limit or lockout

- Filename: `src/app/api/admin/login/route.ts`
- Exact code location: `src/app/api/admin/login/route.ts:3-9`
- Why it is a problem: A single shared admin password can be brute-forced because every POST is processed with no per-IP, per-account, or global throttling.
- Recommended fix: Add host-level and app-level rate limits, failed-attempt tracking, lockouts, audit logs, and MFA. Prefer named admin users with role-based access over a single shared password.

### 5. Critical - Guest booking cancellation is an IDOR risk

- Filename: `src/app/account/page.tsx`
- Exact code location: `src/app/account/page.tsx:198-203`, `src/app/account/page.tsx:209-213`
- Why it is a problem: The browser selects bookings by `guest_email` and cancels by `id` with the public Supabase client. Unless strict RLS exists in the database, a user can update any booking id. The repository does not include RLS policies to prove ownership checks are enforced.
- Recommended fix: Move cancellation to a server-side endpoint that authenticates the Supabase user, checks ownership by immutable user id or verified email, checks cancellation rules, and then updates the booking. Also enforce the same ownership in Supabase RLS.

### 6. Critical - Razorpay order amount and currency are client-controlled

- Filename: `src/app/rooms/[slug]/page.tsx`, `src/app/api/razorpay/create-order/route.ts`
- Exact code location: `src/app/rooms/[slug]/page.tsx:158-172`, `src/app/api/razorpay/create-order/route.ts:6-17`
- Why it is a problem: The browser sends `amount` and `currency`; the API blindly creates an order for that amount. An attacker can request a lower amount, different currency, or invalid value.
- Recommended fix: The server should accept only room id, dates, guests, and guest metadata. Look up the room server-side, validate dates/capacity, compute the authoritative price and currency, and create the Razorpay order from that server value.

### 7. Critical - Razorpay verification trusts client-supplied booking details

- Filename: `src/app/rooms/[slug]/page.tsx`, `src/app/api/razorpay/verify/route.ts`
- Exact code location: `src/app/rooms/[slug]/page.tsx:204-223`, `src/app/api/razorpay/verify/route.ts:34-65`
- Why it is a problem: After signature verification, the server inserts `booking.guest_name`, `booking.room_id`, `booking.check_in`, `booking.guests`, and `booking.total_price` from the browser. The client can tamper with room, price, dates, and guest count before calling verify.
- Recommended fix: Store a server-created pending booking/order record before payment. During verification, load that pending record by Razorpay order id and use only server-stored values for insert/confirmation.

### 8. High - Payment verification does not verify Razorpay order amount, currency, capture status, or idempotency

- Filename: `src/app/api/razorpay/verify/route.ts`
- Exact code location: `src/app/api/razorpay/verify/route.ts:41-65`
- Why it is a problem: HMAC verification proves the payment id/order id/signature tuple came from Razorpay checkout, but it does not prove the expected amount was paid, that the payment is captured, or that the payment has not already been processed. Repeated verify calls can create duplicate bookings if the database lacks unique constraints.
- Recommended fix: Fetch the order/payment from Razorpay server-side, validate `amount`, `currency`, `status`, and `order_id`, and enforce unique constraints on `payment_id` and `payment_order_id`. Make verification idempotent.

### 9. High - No Razorpay webhook reconciliation

- Filename: `src/app/rooms/[slug]/page.tsx`, `src/app/api/razorpay`
- Exact code location: `src/app/rooms/[slug]/page.tsx:200-237`, missing route under `src/app/api/razorpay/*webhook*/route.ts`
- Why it is a problem: Booking confirmation depends on the browser callback calling `/api/razorpay/verify`. If the user closes the tab, loses network, or the API fails after payment, Razorpay may have a payment without a confirmed booking.
- Recommended fix: Add a Razorpay webhook route with signature verification. Reconcile `payment.captured` or relevant events against pending bookings and make confirmation idempotent.

### 10. High - Availability check and booking insert are not atomic

- Filename: `src/app/rooms/[slug]/page.tsx`, `src/app/api/razorpay/verify/route.ts`, `src/lib/supabase.ts`
- Exact code location: `src/app/rooms/[slug]/page.tsx:146-156`, `src/app/api/razorpay/verify/route.ts:52-65`, `src/lib/supabase.ts:41-66`
- Why it is a problem: Availability is checked in the browser before payment, then booking is inserted later in a separate server request. Two users can pass the check and pay at the same time, overbooking limited room inventory.
- Recommended fix: Enforce availability in the database or a server transaction at confirmation time. Use exclusion constraints, advisory locks, or a transactional stored procedure that checks overlapping confirmed bookings and inserts only when capacity remains.

### 11. High - Availability errors are treated as rooms being available

- Filename: `src/lib/supabase.ts`
- Exact code location: `src/lib/supabase.ts:46-55`
- Why it is a problem: `getBookedUnitsForDates` returns `0` on query error. A Supabase outage, RLS denial, bad key, or schema error makes every room appear available.
- Recommended fix: Return an error state and block booking when availability cannot be verified. Log the error server-side and show a retry/contact message.

### 12. High - Supabase schema and RLS policies are missing from the repository

- Filename: `README.md`, project root
- Exact code location: `README.md:63-67`, missing `supabase/schema.sql`
- Why it is a problem: README says `/supabase/schema.sql` contains the table SQL, but no `supabase` directory exists. The audit cannot verify RLS, indexes, date constraints, foreign keys, unique payment constraints, or capacity enforcement.
- Recommended fix: Add versioned migrations or `supabase/schema.sql` with tables, indexes, RLS enabled, policies, constraints, and seed data. Include policies for guests, admins, public reads, and server-only inserts.

### 13. High - Server routes use the public Supabase anon client for privileged inserts

- Filename: `src/lib/supabase.ts`, `src/app/api/razorpay/verify/route.ts`
- Exact code location: `src/lib/supabase.ts:3-6`, `src/app/api/razorpay/verify/route.ts:3`, `src/app/api/razorpay/verify/route.ts:52-65`
- Why it is a problem: The verify route imports the same anon-key client used by browser code. To insert confirmed bookings from this route, Supabase policies may need to allow anonymous inserts, which expands the attack surface.
- Recommended fix: Create a `server-only` Supabase service client for trusted route handlers. Keep anon client only for public reads/auth. Never expose service-role keys to the browser.

### 14. Medium - Request bodies are not schema validated

- Filename: `src/app/api/admin/login/route.ts`, `src/app/api/razorpay/create-order/route.ts`, `src/app/api/razorpay/verify/route.ts`, `src/app/api/send-contact/route.ts`
- Exact code location: `src/app/api/admin/login/route.ts:5`, `src/app/api/razorpay/create-order/route.ts:6`, `src/app/api/razorpay/verify/route.ts:34-39`, `src/app/api/send-contact/route.ts:29-30`
- Why it is a problem: Route handlers parse arbitrary JSON and trust shape, type, size, and semantic validity. Bad data can trigger exceptions, invalid bookings, email abuse, and noisy logs.
- Recommended fix: Validate `Content-Type`, request size, and schema with Zod or equivalent. Reject unknown fields and validate dates, email, guest count, room id, amount, and string length.

### 15. Medium - Public contact endpoint can be abused for spam

- Filename: `src/app/api/send-contact/route.ts`
- Exact code location: `src/app/api/send-contact/route.ts:26-36`
- Why it is a problem: Anyone can POST unlimited messages that trigger Resend emails to the owner. There is no CAPTCHA, honeypot, rate limit, denylist, or email validation.
- Recommended fix: Add IP/user-agent rate limiting, CAPTCHA or a low-friction challenge, input length limits, and owner-side spam tagging.

### 16. Medium - Contact email uses unvalidated `replyTo` and subject values

- Filename: `src/app/api/send-contact/route.ts`
- Exact code location: `src/app/api/send-contact/route.ts:30-36`
- Why it is a problem: `email` is passed to `replyTo` and `name` to `subject` without validation. The provider may reject unsafe values, but the application should validate before calling the email API.
- Recommended fix: Validate email with a strict parser, normalize names, enforce length limits, and use a safe fallback subject.

### 17. High - Current dependency audit includes a high Next.js vulnerability

- Filename: `package.json`, `package-lock.json`, `src/proxy.ts`
- Exact code location: `package.json:18`, `src/proxy.ts:17-19`
- Why it is a problem: `npm audit` reports `next@16.2.5` affected by GHSA-26hh-7cqf-hhc6, a high-severity Middleware/Proxy bypass in App Router segment-prefetch routes. This app relies on `proxy.ts` for admin API gating.
- Recommended fix: Upgrade `next` and `eslint-config-next` to at least `16.2.7`, run the full test suite, and avoid relying on proxy alone for authorization.

### 18. Medium - Other dependency vulnerabilities are present

- Filename: `package-lock.json`
- Exact code location: `package-lock.json` dependency graph for `postcss`, `brace-expansion`, and `ws`
- Why it is a problem: `npm audit` reports 3 moderate transitive vulnerabilities: PostCSS XSS via CSS stringify, brace-expansion DoS, and ws memory disclosure.
- Recommended fix: Run a controlled dependency update. `next@16.2.7` addresses the PostCSS path reported through Next. Update dev tooling dependencies for `brace-expansion` and `ws`.

### 19. Medium - CSP allows clickjacking and does not define a real policy

- Filename: `next.config.ts`
- Exact code location: `next.config.ts:12-24`
- Why it is a problem: The only CSP directive is `frame-ancestors *`, which explicitly allows any site to frame the app. There is no `default-src`, `script-src`, `connect-src`, `img-src`, `form-action`, or `base-uri`.
- Recommended fix: Replace it with a production CSP. At minimum use `frame-ancestors 'none'` or trusted origins only, `default-src 'self'`, explicit Razorpay/Supabase/Resend/connect/script/image domains, and nonce or SRI support for scripts.

### 20. Medium - Missing common production security headers

- Filename: `next.config.ts`
- Exact code location: `next.config.ts:12-24`
- Why it is a problem: The app does not set HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, or a hardened CSP. This leaves browser-level defenses incomplete.
- Recommended fix: Add a central headers policy in `next.config.ts` or hosting config and validate it in production.

### 21. Medium - Razorpay checkout script is appended manually

- Filename: `src/app/rooms/[slug]/page.tsx`
- Exact code location: `src/app/rooms/[slug]/page.tsx:240-248`
- Why it is a problem: The script is dynamically appended without `next/script`, nonce integration, timeout handling, or CSP coordination. This will conflict with a strict CSP and makes failures harder to control.
- Recommended fix: Use `next/script` with a CSP nonce or explicitly allow `https://checkout.razorpay.com` in CSP. Add timeout/error handling and a typed Razorpay wrapper.

### 22. Medium - Environment defaults and placeholders can silently break production

- Filename: `src/lib/supabase.ts`, `src/app/api/razorpay/verify/route.ts`, `.env.local`
- Exact code location: `src/lib/supabase.ts:3-4`, `src/app/api/razorpay/verify/route.ts:6-7`, `src/app/api/razorpay/verify/route.ts:159`, `.env.local:7`, `.env.local:9-11`
- Why it is a problem: Supabase falls back to placeholder URL/key, owner email falls back to a fake address, site URL can fall back to localhost, and current local Razorpay key id values are detected as placeholder/dev. Production can fail quietly or send users to wrong links.
- Recommended fix: Fail fast at startup or route invocation when required env vars are missing or placeholder-like. Keep public keys public, secrets server-only, and set production URL/key values in the deployment platform.

### 23. High - No server-only service role key is configured

- Filename: `.env.local`, `src/lib/supabase.ts`
- Exact code location: `.env.local:14`, `src/lib/supabase.ts:1-6`
- Why it is a problem: `SUPABASE_SERVICE_ROLE_KEY` is only present as a comment, and the code has no server-only Supabase client. This encourages privileged operations through anon policies or browser-side access.
- Recommended fix: Add `SUPABASE_SERVICE_ROLE_KEY` in deployment secrets, create `src/lib/supabase-server.ts` with `import 'server-only'`, and use it only from trusted route handlers.

### 24. High - Hardcoded and client-side EUR to INR conversion

- Filename: `src/app/rooms/[slug]/page.tsx`
- Exact code location: `src/app/rooms/[slug]/page.tsx:115-118`, `src/app/rooms/[slug]/page.tsx:158-165`
- Why it is a problem: Prices are displayed/stored in EUR, but Razorpay is charged in INR using a hardcoded `EUR_TO_INR = 90` in browser code. This creates pricing drift and lets users tamper with the amount before order creation.
- Recommended fix: Keep all pricing and currency conversion on the server. Store a payment currency, display currency, conversion source, and timestamp. Prefer charging a single authoritative currency.

### 25. Medium - Payment email failure can make a paid booking look failed

- Filename: `src/app/api/razorpay/verify/route.ts`
- Exact code location: `src/app/api/razorpay/verify/route.ts:52-70`, `src/app/api/razorpay/verify/route.ts:101-173`
- Why it is a problem: The booking is inserted before emails are sent. If either Resend call fails, the catch block returns a 500 "Verification failed" even though the booking may already exist. Users may retry and create duplicates.
- Recommended fix: Separate payment confirmation from email delivery. Commit booking confirmation idempotently, enqueue emails, and return success once the booking is confirmed.

### 26. Medium - Admin and account cancellations ignore Supabase errors

- Filename: `src/app/admin/page.tsx`, `src/app/account/page.tsx`
- Exact code location: `src/app/admin/page.tsx:273-278`, `src/app/account/page.tsx:209-214`
- Why it is a problem: The UI updates local state to `cancelled` regardless of whether Supabase accepted the update. Failed authorization or network errors will display false state.
- Recommended fix: Check `error` from Supabase or, preferably, call a server mutation that returns the updated booking. Only update UI after success and show an error on failure.

### 27. Medium - Admin fetch loads all bookings without pagination

- Filename: `src/app/admin/page.tsx`
- Exact code location: `src/app/admin/page.tsx:241-248`
- Why it is a problem: The dashboard queries all bookings in one client request. As booking volume grows, this increases load time, exposes more PII at once, and becomes expensive.
- Recommended fix: Add server-side pagination, search/filter parameters, field-level DTOs, and indexes on `created_at`, `room_id`, `guest_email`, and date ranges.

### 28. Medium - Whole app is mostly client-rendered

- Filename: `src/app/page.tsx`, `src/app/rooms/page.tsx`, `src/app/rooms/[slug]/page.tsx`, `src/app/about/page.tsx`, `src/app/contact/page.tsx`, `src/app/experiences/page.tsx`, `src/app/gallery/page.tsx`, `src/app/account/page.tsx`, `src/app/admin/page.tsx`
- Exact code location: line `1` in each listed page file
- Why it is a problem: Every major page starts with `'use client'`, so static marketing content, room copy, and image-heavy pages ship unnecessary JavaScript. Next's local docs recommend keeping server components by default and using client boundaries only for interactive islands.
- Recommended fix: Convert static pages and page shells to server components. Isolate GSAP, filters, booking form, auth widgets, and lightbox into smaller client components.

### 29. Medium - Root auth provider is broader than necessary

- Filename: `src/app/layout.tsx`, `src/lib/auth.tsx`
- Exact code location: `src/app/layout.tsx:38-43`, `src/lib/auth.tsx:27-45`
- Why it is a problem: The Supabase auth provider wraps the entire app, while many pages only need public marketing content. Combined with client pages, this increases client bundle and auth initialization work.
- Recommended fix: Render providers as deep as possible. Keep public pages server-rendered and mount auth context only around account/nav components that need it.

### 30. Medium - GSAP effects are not cleaned up

- Filename: `src/app/contact/page.tsx`, `src/app/rooms/page.tsx`, `src/app/page.tsx`
- Exact code location: `src/app/contact/page.tsx:16-31`, `src/app/rooms/page.tsx:17-38`, `src/app/page.tsx:31-57`
- Why it is a problem: GSAP animations and ScrollTriggers are created in effects without cleanup. Client navigation can leave stale triggers/listeners and duplicate animations.
- Recommended fix: Use `gsap.context()` and cleanup via `ctx.revert()`. Kill ScrollTriggers on unmount where needed.

### 31. Low - Remote image strategy depends on Unsplash at runtime

- Filename: `src/data/rooms.ts`, `next.config.ts`
- Exact code location: `src/data/rooms.ts:14-119`, `next.config.ts:4-13`
- Why it is a problem: Core room imagery is served from Unsplash remote URLs. Availability, rate limits, image changes, and external latency are outside the app's control.
- Recommended fix: Use owned/static production assets in `public` or a controlled CDN. Keep remotePatterns strict and add image priority only for true LCP images.

### 32. Medium - ESLint fails

- Filename: multiple files
- Exact code location: representative failures include `src/app/account/page.tsx:195`, `src/app/account/page.tsx:207`, `src/app/admin/page.tsx:251`, `src/app/admin/page.tsx:287-295`, `src/app/rooms/[slug]/page.tsx:105`, `src/app/rooms/[slug]/page.tsx:241`, `src/components/SmoothScroll.tsx:9`
- Why it is a problem: The production quality gate fails with 31 errors and 5 warnings, including React Compiler memoization issues, set-state-in-effect errors, and explicit `any` usage.
- Recommended fix: Fix lint errors before launch. Treat `npm run lint` as a required CI gate.

### 33. Medium - Playwright tests are only smoke tests

- Filename: `tests/smoke.spec.ts`
- Exact code location: `tests/smoke.spec.ts:5-12`, `tests/smoke.spec.ts:14-95`
- Why it is a problem: Tests cover public page loads, navigation, images, basic contact form visibility, and mobile overflow. They do not test booking, Razorpay mocked success/failure, Supabase persistence, account ownership, admin login, admin cancellation, API validation, rate limits, or security regressions.
- Recommended fix: Add end-to-end tests for booking and account flows with mocked Razorpay/Supabase, plus API tests for tampered payloads, unauthenticated admin access, duplicate payment verification, and cancellation ownership.

### 34. Medium - Playwright config has no web server

- Filename: `playwright.config.ts`, `tests/smoke.spec.ts`
- Exact code location: `playwright.config.ts:1-10`, `tests/smoke.spec.ts:3`
- Why it is a problem: Tests assume `BASE_URL` or `http://localhost:3000` is already running. This makes CI and local runs flaky because the test runner does not start or reuse the Next server.
- Recommended fix: Add `webServer` to Playwright config, use a dedicated test port, and fail fast if the server cannot start.

### 35. Low - No npm test/e2e script integrates Playwright

- Filename: `package.json`
- Exact code location: `package.json:6-11`
- Why it is a problem: `package.json` exposes `dev`, `build`, `start`, and `lint`, but no `test`, `test:e2e`, or CI script. Playwright can be skipped accidentally.
- Recommended fix: Add `test:e2e`, `test:e2e:ui` if useful, and a CI script that runs lint, TypeScript, build, and Playwright.

### 36. Low - Playwright reports are not ignored

- Filename: `.gitignore`
- Exact code location: `.gitignore:13-18`
- Why it is a problem: `.gitignore` ignores coverage and Next build output, but not `playwright-report/` or `test-results/`. Those artifact directories exist in the repository workspace and can pollute commits.
- Recommended fix: Add `playwright-report/` and `test-results/` to `.gitignore` unless intentionally storing reports.

### 37. Low - README is stale for framework version

- Filename: `README.md`, `package.json`
- Exact code location: `README.md:49-58`, `package.json:18-19`
- Why it is a problem: README says Next.js 14, while the app uses Next.js 16.2.5 and React 19.2.4. This misleads maintainers, especially because Next 16 has changed conventions such as `proxy.ts`.
- Recommended fix: Update README and setup instructions to match the actual framework versions and required Next 16 docs.

### 38. Low - Empty `send-booking` API directory exists

- Filename: `src/app/api/send-booking`
- Exact code location: missing `src/app/api/send-booking/route.ts`
- Why it is a problem: The directory exists but has no route. This creates confusion about whether booking email logic is deprecated, incomplete, or moved into Razorpay verification.
- Recommended fix: Remove the empty directory or add the intended route with tests.

### 39. Medium - No route-level error/404 boundaries are present

- Filename: `src/app`
- Exact code location: missing `src/app/error.tsx`, `src/app/global-error.tsx`, and `src/app/not-found.tsx`
- Why it is a problem: Production users get default framework error/404 handling instead of branded, accessible recovery states. This matters for payment and booking failure paths.
- Recommended fix: Add `error.tsx`, `global-error.tsx`, and `not-found.tsx` with safe messaging and recovery actions.

### 40. Medium - Dynamic room route is a client component and invalid slugs are not statically generated

- Filename: `src/app/rooms/[slug]/page.tsx`
- Exact code location: `src/app/rooms/[slug]/page.tsx:1`, `src/app/rooms/[slug]/page.tsx:92-95`
- Why it is a problem: Room data is static, but the route is fully client-rendered and does not use `generateStaticParams`. Invalid slugs rely on a client-rendered `notFound()` path rather than a simple static/server route.
- Recommended fix: Make the route a server component, add `generateStaticParams`, validate params server-side, and move only the booking form/lightbox/calendar interactivity into client components.

## Notes On Local Artifacts

- Existing `test-results/.last-run.json` reports `"status": "passed"`, but this audit did not rerun Playwright because doing so would write artifacts.
- `git status --short` before creating this report showed only `?? project-structure.txt`; no source files were modified during the audit.
