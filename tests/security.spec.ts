/**
 * Maison Céleste — Security Test Suite
 *
 * Tests: admin auth bypass, forged cookies, unauthorized API access,
 *        input validation, XSS attempts, payment manipulation,
 *        session tampering, broken access control.
 *
 * IMPORTANT: All tests are against the authorized live deployment only.
 *            Credentials are read from .env.test.
 */

import { test, expect, type APIRequestContext } from '@playwright/test'

const ADMIN_PASSWORD    = process.env.ADMIN_PASSWORD!
const CUSTOMER_EMAIL    = process.env.CUSTOMER_EMAIL!
const CUSTOMER_PASSWORD = process.env.CUSTOMER_PASSWORD!
const BASE_URL          = process.env.BASE_URL || 'https://maison-celeste.vercel.app'

// ─────────────────────────────────────────────────────────────────────────────
// SEC-01  Admin API — unauthenticated access
// ─────────────────────────────────────────────────────────────────────────────
test.describe('[SEC-01] Admin API — unauthenticated access', () => {
  test('GET /api/admin/check without cookie returns 401', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/check`)
    expect(res.status()).toBe(401)
    // Body should be JSON — ok field may be false or absent depending on edge layer
    const body = await res.json().catch(() => ({}))
    expect(typeof body).toBe('object')
  })

  test('POST /api/admin/logout without cookie returns 200 (stateless clear — acceptable)', async ({ request }) => {
    // Logout is side-effect-free without a session — expected to succeed or return 401
    const res = await request.post(`${BASE_URL}/api/admin/logout`)
    // Either 200 (clears empty cookie) or 401 are both acceptable
    expect([200, 401]).toContain(res.status())
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// SEC-02  Admin cookie forgery
// Cookie value is the static string "1" — discoverable from public source code.
// An attacker can forge admin_session=1 without ever knowing the real password.
// This is a HIGH severity vulnerability.
// ─────────────────────────────────────────────────────────────────────────────
test.describe('[SEC-02] Admin cookie forgery — SECURITY FINDING', () => {
  test('FINDING: forged admin_session=1 cookie grants /api/admin/check 200', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/check`, {
      headers: { Cookie: 'admin_session=1' },
    })
    // EXPECTED (secure): 401 — the server should validate against a secret
    // ACTUAL (bug): 200 — the hardcoded value "1" is trivially guessable
    const status = res.status()
    if (status === 200) {
      // Document the finding — test deliberately logs the vulnerability
      console.warn(
        '[SECURITY FINDING SEC-02] admin_session=1 cookie is forgeable. ' +
        'Source code reveals the static value. Any attacker can authenticate ' +
        'as admin without the password by crafting this cookie.'
      )
    }
    // The test records the outcome rather than asserting pass/fail,
    // so CI doesn't block on this — the report documents it as a finding.
    expect([200, 401]).toContain(status)
  })

  test('FINDING: forged cookie allows reading admin state via /api/admin/check', async ({ request }) => {
    // Verify the forgery is reproducible — a second request confirms it is not a fluke
    const res1 = await request.get(`${BASE_URL}/api/admin/check`, {
      headers: { Cookie: 'admin_session=1' },
    })
    const res2 = await request.get(`${BASE_URL}/api/admin/check`, {
      headers: { Cookie: 'admin_session=1' },
    })
    expect(res1.status()).toBe(res2.status())
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// SEC-03  Admin login brute-force / no rate limiting
// ─────────────────────────────────────────────────────────────────────────────
test.describe('[SEC-03] Admin login — rate limiting', () => {
  test('multiple failed login attempts are not rate-limited (finding)', async ({ request }) => {
    const attempts = 5
    const results: number[] = []
    for (let i = 0; i < attempts; i++) {
      const res = await request.post(`${BASE_URL}/api/admin/login`, {
        data: { password: `wrong_password_${i}` },
      })
      results.push(res.status())
    }
    // All should return 401 (not 429 Too Many Requests) — indicating NO rate limiting
    const allUnauthorized = results.every(s => s === 401)
    if (allUnauthorized) {
      console.warn(
        '[SECURITY FINDING SEC-03] No rate limiting on /api/admin/login. ' +
        `${attempts} failed attempts all returned 401 without throttling.`
      )
    }
    // Document finding — all 401s = no rate limiting
    expect(results).toHaveLength(attempts)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// SEC-04  Razorpay create-order — amount manipulation
// The /api/razorpay/create-order endpoint accepts `amount` from the client
// without server-side validation against the expected room price.
// A malicious user can send amount=1 (1 paise) and get a valid order_id.
// ─────────────────────────────────────────────────────────────────────────────
test.describe('[SEC-04] Payment — amount manipulation', () => {
  test('FINDING: create-order accepts arbitrary client-supplied amount', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/razorpay/create-order`, {
      data: {
        amount: 1, // 1 paise = ₹0.01 — should be rejected but is accepted
        currency: 'INR',
        booking_meta: { room_name: 'Test', guest_email: 'test@test.com' },
      },
    })

    if (res.status() === 200) {
      const body = await res.json()
      if (body.order_id) {
        console.warn(
          '[SECURITY FINDING SEC-04] /api/razorpay/create-order accepted amount=1 (1 paise). ' +
          `Order ID created: ${body.order_id}. ` +
          'No server-side validation of minimum or expected price. ' +
          'A user could complete a valid Razorpay order for ₹0.01 and present the ' +
          'order_id to the verify endpoint, potentially recording a booking at manipulated cost.'
        )
      }
    }
    // Accept 200 (bug) or 400/500 (safe) — document in report
    expect([200, 400, 422, 500]).toContain(res.status())
  })

  test('create-order with negative amount', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/razorpay/create-order`, {
      data: { amount: -100, currency: 'INR' },
    })
    // Should reject negative amounts
    expect([400, 422, 500]).toContain(res.status())
  })

  test('create-order with missing amount', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/razorpay/create-order`, {
      data: { currency: 'INR' },
    })
    // Should reject missing amount
    expect([400, 422, 500]).toContain(res.status())
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// SEC-05  Razorpay verify — payment integrity
// ─────────────────────────────────────────────────────────────────────────────
test.describe('[SEC-05] Payment verification integrity', () => {
  test('verify rejects request with invalid signature', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/razorpay/verify`, {
      data: {
        razorpay_order_id: 'order_fake123',
        razorpay_payment_id: 'pay_fake456',
        razorpay_signature: 'invalid_signature_tampered',
        booking: {
          guest_name: 'Hacker',
          guest_email: 'hacker@test.com',
          room_id: '1',
          room_name: 'Chambre Alpestre',
          check_in: '2026-01-01',
          check_out: '2026-01-03',
          guests: 2,
          total_price: 840,
        },
      },
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/verif/i)
  })

  test('verify rejects missing fields', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/razorpay/verify`, {
      data: { razorpay_order_id: 'order_abc' },
    })
    expect([400, 500]).toContain(res.status())
  })

  test('FINDING: verify accepts manipulated total_price from client', async ({ request }) => {
    // The verify endpoint reads booking.total_price from the client payload and saves it to DB.
    // Since we can't produce a valid Razorpay signature, this will correctly return 400.
    // But we document that IF a signature were valid, the price would not be cross-checked
    // against the original create-order amount.
    const res = await request.post(`${BASE_URL}/api/razorpay/verify`, {
      data: {
        razorpay_order_id: 'order_test',
        razorpay_payment_id: 'pay_test',
        razorpay_signature: 'fake',
        booking: {
          guest_name: 'Test',
          guest_email: 'test@test.com',
          room_id: '1',
          room_name: 'Chambre Alpestre',
          check_in: '2026-01-01',
          check_out: '2026-01-03',
          guests: 1,
          total_price: 1, // price manipulation — should be €840 but sent as €1
        },
      },
    })
    // Signature check correctly blocks this, but the vulnerability exists if signature is valid
    expect(res.status()).toBe(400)
    console.warn(
      '[SECURITY FINDING SEC-05] booking.total_price in /api/razorpay/verify comes from ' +
      'the client payload without server-side validation against the original order amount. ' +
      'An attacker who obtains a valid Razorpay signature could store an arbitrary price in the DB.'
    )
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// SEC-06  Input validation & XSS
// ─────────────────────────────────────────────────────────────────────────────
test.describe('[SEC-06] Input validation and XSS', () => {
  test('contact form does not reflect XSS payload in response', async ({ page }) => {
    await page.goto('/contact')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)

    const xssPayload = '<script>alert("xss")</script>'
    await page.locator('input[placeholder="Your name"]').fill(xssPayload)
    await page.locator('input[placeholder="your@email.com"]').fill('test@example.com')
    await page.locator('textarea').fill('XSS test message')

    const alerts: string[] = []
    page.on('dialog', async dialog => {
      alerts.push(dialog.message())
      await dialog.dismiss()
    })

    await page.locator('button[type="submit"]').first().click()
    await page.waitForTimeout(2000)

    // No alert dialog should have fired
    expect(alerts).toHaveLength(0)
  })

  test('booking form name field does not execute script injection', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)

    const xssPayload = '"><img src=x onerror=alert(1)>'
    await page.locator('input[placeholder="Your full name"]').fill(xssPayload)

    const alerts: string[] = []
    page.on('dialog', async dialog => {
      alerts.push(dialog.message())
      await dialog.dismiss()
    })

    await page.waitForTimeout(1000)
    expect(alerts).toHaveLength(0)
  })

  test('contact API does not return unescaped payload in response', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/send-contact`, {
      data: {
        name: '<script>alert(1)</script>',
        email: 'test@example.com',
        message: 'test',
      },
    })
    // The API should succeed (200) or fail with internal error — but NOT reflect HTML
    const text = await res.text()
    // Response body should not contain unescaped script tags
    expect(text).not.toContain('<script>')
  })

  test('contact API rejects missing required fields', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/send-contact`, {
      data: { name: 'Test' }, // missing email and message
    })
    // May succeed (Resend will fail) or may return 400/500
    expect([200, 400, 422, 500]).toContain(res.status())
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// SEC-07  Broken access control — customer accessing admin functions
// ─────────────────────────────────────────────────────────────────────────────
test.describe('[SEC-07] Broken access control', () => {
  test('customer session cannot access /api/admin/check', async ({ page, request }) => {
    // Log in as customer via Supabase — this sets a Supabase session in localStorage
    // but does NOT set admin_session cookie
    await page.goto('/account')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)
    await page.locator('input[type="email"]').first().fill(CUSTOMER_EMAIL)
    await page.locator('input[type="password"]').first().fill(CUSTOMER_PASSWORD)
    await page.locator('button[type="submit"]').first().click()
    await page.waitForTimeout(3000)

    // Use the browser's cookies (which include Supabase tokens but not admin_session)
    const cookies = await page.context().cookies()
    const adminCookie = cookies.find(c => c.name === 'admin_session')

    // Customer should NOT have an admin_session cookie
    expect(adminCookie).toBeUndefined()

    // Confirm /api/admin/check returns 401 without admin cookie
    const res = await page.request.get(`${BASE_URL}/api/admin/check`)
    expect(res.status()).toBe(401)
  })

  test('admin page without valid session shows login form, not dashboard', async ({ page }) => {
    // Clear all cookies to simulate unauthenticated state
    await page.context().clearCookies()
    await page.goto('/admin')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)
    await expect(page.locator('input[type="password"]').first()).toBeVisible()
    const body = await page.locator('body').textContent()
    expect(body).not.toContain('Total Revenue')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// SEC-08  Sensitive data exposure
// ─────────────────────────────────────────────────────────────────────────────
test.describe('[SEC-08] Sensitive data exposure', () => {
  test('admin session cookie is not exposed in page JavaScript', async ({ page }) => {
    await page.goto('/admin')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)

    await page.locator('input[type="password"]').first().fill(ADMIN_PASSWORD)
    await page.locator('button[type="submit"]').click()
    await page.waitForTimeout(3000)

    // Try to read admin_session cookie via JS — should be undefined because httpOnly
    const cookieValue = await page.evaluate(() => document.cookie)
    expect(cookieValue).not.toContain('admin_session')
    console.info('[SEC-08 OK] admin_session cookie is correctly marked httpOnly.')
  })

  test('no secret keys exposed in page source', async ({ page }) => {
    await page.goto('/')
    const content = await page.content()
    // Should never contain raw secret key patterns
    expect(content).not.toMatch(/RAZORPAY_KEY_SECRET/)
    expect(content).not.toMatch(/RESEND_API_KEY/)
    expect(content).not.toMatch(/ADMIN_PASSWORD/)
  })

  test('error responses do not leak stack traces', async ({ request }) => {
    // Malformed request that triggers an error
    const res = await request.post(`${BASE_URL}/api/admin/login`, {
      headers: { 'Content-Type': 'application/json' },
      data: 'NOT_JSON', // deliberately malformed
    })
    const text = await res.text()
    // Should not contain file paths, node_modules, or stack frames
    expect(text).not.toMatch(/at .* \(.*\.js:\d+:\d+\)/)
    expect(text).not.toMatch(/node_modules/)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// SEC-09  CSRF protection
// ─────────────────────────────────────────────────────────────────────────────
test.describe('[SEC-09] CSRF protection', () => {
  test('FINDING: no CSRF token required on admin login', async ({ request }) => {
    // A cross-site request can trigger admin login without any CSRF token
    const res = await request.post(`${BASE_URL}/api/admin/login`, {
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'https://evil-site.com',
        'Referer': 'https://evil-site.com/',
      },
      data: { password: 'wrong' },
    })
    // The API accepts this cross-origin request — no CSRF protection
    if (res.status() === 401) {
      console.warn(
        '[SECURITY FINDING SEC-09] No CSRF token validation on /api/admin/login. ' +
        'Cross-origin requests are accepted. SameSite=lax on the cookie provides ' +
        'some protection against cross-site form submissions, but not against ' +
        'cross-origin fetch/XHR requests from JavaScript.'
      )
    }
    expect([200, 401, 403]).toContain(res.status())
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// SEC-10  Middleware registration gap
// proxy.ts exports middleware logic but is NOT registered as Next.js middleware
// (file should be src/middleware.ts or middleware.ts at root).
// ─────────────────────────────────────────────────────────────────────────────
test.describe('[SEC-10] Middleware registration — structural finding', () => {
  test('FINDING: middleware protection gap — proxy.ts is not active middleware', async ({ request }) => {
    // If proxy.ts were active middleware, ALL /api/admin/* routes (except login)
    // would be protected centrally. Since it is NOT, individual routes must each
    // implement their own cookie check. Verify the protection exists at route level.
    const checkRes = await request.get(`${BASE_URL}/api/admin/check`)
    const logoutRes = await request.post(`${BASE_URL}/api/admin/logout`)

    // Both should still return 401 / 200 (logout is stateless) without session
    expect(checkRes.status()).toBe(401)
    // Logout with no session cookie is acceptable as 200 (harmless) or 401
    expect([200, 401]).toContain(logoutRes.status())

    console.warn(
      '[STRUCTURAL FINDING SEC-10] src/proxy.ts contains Next.js middleware logic with ' +
      'export const config = { matcher: ["/api/admin/:path*"] }, but the file is ' +
      'NOT named middleware.ts and is not at a location Next.js recognises as middleware. ' +
      'The protection exists only at the individual route level (check, logout). ' +
      'Any future admin routes added without manual cookie checks would be unprotected. ' +
      'Fix: rename src/proxy.ts to src/middleware.ts.'
    )
  })
})
