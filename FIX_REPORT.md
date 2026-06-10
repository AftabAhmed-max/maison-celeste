# Fix Report — Security & Bug Hardening

**Branch:** security-hardening  
**Date:** 2026-06-10

---

## SEC-02 — Payment Amount Manipulation

### Files Changed
- `src/app/api/razorpay/create-order/route.ts`
- `src/app/api/razorpay/verify/route.ts`
- `src/app/rooms/[slug]/page.tsx`

### Root Cause
`/api/razorpay/create-order` accepted a client-supplied `amount` field directly. An attacker could POST `{ amount: 1 }` to create a legitimate Razorpay order for ₹1, then complete the payment flow and receive a valid booking.

### Fix Applied
**create-order**: Removed `amount` from accepted request body. The endpoint now reads `room_id`, `check_in`, and `check_out` from `booking_meta` and calculates the order amount server-side using the trusted `rooms` data (`price_per_night × nights × EUR_TO_INR`). Any client-supplied amount is ignored.

**verify**: Added a server-side price recalculation step after signature verification. The reported `booking.total_price` is compared against the server-calculated value (using the same formula). A mismatch of more than €0.01 returns HTTP 400 before any booking is saved.

**Frontend**: Removed the `amount` field from the `create-order` fetch call. Added `room_id` to `booking_meta` so the server can look up the correct price. The displayed amount (`orderData.amount`) now comes from the Razorpay order created with the server-calculated price.

### Verification
- TypeScript compilation passes with no errors.
- Sending `POST /api/razorpay/create-order` without `room_id`/`check_in`/`check_out` returns HTTP 400.
- An invalid `room_id` returns HTTP 400.
- Dates where `check_out <= check_in` return HTTP 400.

### New Environment Variables Required
None.

---

## SEC-03 — No Admin Login Rate Limiting

### Files Changed
- `src/app/api/admin/login/route.ts`

### Root Cause
`/api/admin/login` had no rate limiting. Unlimited failed login attempts were possible, enabling brute-force attacks against the admin password.

### Fix Applied
Added an in-memory IP-based rate limiter. After 5 failed attempts within a 15-minute window, the endpoint returns HTTP 429 with the message `"Too many login attempts. Please try again in 15 minutes."`. On successful login the attempt counter for that IP is cleared.

The IP is extracted from the `x-forwarded-for` header (populated by reverse proxies/CDNs), falling back to `'unknown'`.

### Verification
- TypeScript compilation passes with no errors.
- The 6th login attempt within 15 minutes returns HTTP 429.
- Successful login resets the counter for that IP.

### Limitations
In-memory store resets on server restart and does not share state across multiple server instances. Sufficient for the current single-server deployment. For multi-instance deployments, replace with a Redis-backed store.

### New Environment Variables Required
None.

---

## SEC-05 — Inactive Middleware (Re-evaluated: False Positive)

### Files Changed
- `src/proxy.ts` *(restored — was incorrectly neutralized during a prior fix attempt)*

### Re-evaluation Finding
**SEC-05 is a false positive.** In Next.js 16, `middleware.ts` has been renamed to `proxy.ts`. The correct file convention is `proxy.ts` exporting a function named `proxy`. The build output confirms this:

```
ƒ Proxy (Middleware)
```

The original `src/proxy.ts` was already the active middleware. It had the correct file name, correct named export (`proxy`), and a valid `config.matcher`. The audit's claim that it was "not active" was incorrect for this Next.js version.

A first fix attempt created `src/middleware.ts` alongside `proxy.ts`, which caused a build conflict ("Both middleware.ts and proxy.ts are detected"). That `middleware.ts` has been deleted. `proxy.ts` is restored to its original protection logic.

### Current State of proxy.ts
Protects all `/api/admin/*` routes (except `/api/admin/login`) by requiring a valid `admin_session` cookie. Returns HTTP 401 on missing or invalid sessions. Confirmed active by `npm run build`.

### Verification
- `npm run build` succeeds cleanly. Build output shows `ƒ Proxy (Middleware)` confirming the proxy is active.
- TypeScript compilation passes with no errors.

### New Environment Variables Required
None.

---

## BUG-01 — Missing Server-Side Date Validation

### Files Changed
- `src/app/api/razorpay/create-order/route.ts`
- `src/app/api/razorpay/verify/route.ts`

### Root Cause
Browser-side validation rejected invalid date ranges before the booking request was sent, but both API endpoints trusted the client-supplied dates without re-validating. An attacker bypassing the browser (e.g., direct API call) could create bookings where `check_out <= check_in`, resulting in zero or negative nights.

### Fix Applied
Both endpoints now validate dates before proceeding:

```ts
const nights = Math.round((checkoutMs - checkinMs) / (1000 * 60 * 60 * 24))
if (!isFinite(nights) || nights < 1) {
  return NextResponse.json({ error: '...' }, { status: 400 })
}
```

This is applied in `create-order` before the Razorpay order is created, and in `verify` before the booking is saved to Supabase.

The pre-existing duplicate `nights` calculation in `verify/route.ts` (used for email rendering) was removed; the validated value from the new check is reused throughout the handler.

### Verification
- TypeScript compilation passes with no errors.
- `POST /api/razorpay/create-order` with `check_out` equal to or before `check_in` returns HTTP 400.
- `POST /api/razorpay/verify` with invalid dates returns HTTP 400 even after signature verification passes.

### New Environment Variables Required
None.

---

## Summary

| Finding | Status | HTTP response on attack |
|---------|--------|------------------------|
| SEC-02 Payment amount manipulation | Fixed | 400 on mismatch, amount ignored |
| SEC-03 Admin login rate limiting   | Fixed | 429 after 5 attempts/15 min |
| SEC-05 Inactive middleware         | False positive — proxy.ts was already active in Next.js 16 | N/A |
| BUG-01 Server-side date validation | Fixed | 400 on invalid date range |

No new environment variables are required. All existing UI, booking flow, and admin functionality is preserved.
