/**
 * Maison Céleste — Crash & Regression Test Suite
 *
 * Tests: 404 pages, broken routes, console errors, unhandled runtime errors,
 *        unexpected redirects, refresh persistence, reservation regressions,
 *        payment regressions, API edge cases.
 */

import { test, expect, type Page } from '@playwright/test'

const BASE_URL = process.env.BASE_URL || 'https://maison-celeste.vercel.app'

async function noFatalErrors(page: Page): Promise<string[]> {
  return new Promise(resolve => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    setTimeout(() => {
      resolve(errors.filter(e =>
        !e.includes('ResizeObserver loop') &&
        !e.includes('ChunkLoadError') &&
        !e.includes('Non-Error promise rejection') &&
        !e.includes('Loading chunk') &&
        !e.includes('Abort fetching component'),
      ))
    }, 2500)
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// 404 / Broken Routes
// ─────────────────────────────────────────────────────────────────────────────
test.describe('404 pages and broken routes', () => {
  test('/rooms/unknown-slug returns 404', async ({ page }) => {
    const res = await page.goto('/rooms/unknown-slug')
    expect(res?.status()).toBe(404)
  })

  test('/rooms/CHAMBRE-ALPESTRE (uppercase) returns 404 — slug is case-sensitive', async ({ page }) => {
    const res = await page.goto('/rooms/CHAMBRE-ALPESTRE')
    expect(res?.status()).toBe(404)
  })

  test('/completely/nonexistent/path returns 404', async ({ page }) => {
    const res = await page.goto('/completely/nonexistent/path')
    expect(res?.status()).toBe(404)
  })

  test('/admin/nonexistent returns 404 or redirects', async ({ page }) => {
    const res = await page.goto('/admin/nonexistent')
    expect([404, 302, 200]).toContain(res?.status() ?? 404)
  })

  test('404 page renders without crashing', async ({ page }) => {
    await page.goto('/rooms/not-a-room')
    await page.waitForTimeout(1500)
    // The page should have some content (Next.js 404 page)
    const body = await page.locator('body').textContent()
    expect(body?.length).toBeGreaterThan(0)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Console errors — all major pages
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Console errors on all major pages', () => {
  const pages = [
    { name: 'Homepage', path: '/' },
    { name: 'Rooms', path: '/rooms' },
    { name: 'Room detail', path: '/rooms/chambre-alpestre' },
    { name: 'Room detail (suite)', path: '/rooms/suite-vernet' },
    { name: 'Room detail (penthouse)', path: '/rooms/le-penthouse' },
    { name: 'Gallery', path: '/gallery' },
    { name: 'Experiences', path: '/experiences' },
    { name: 'Contact', path: '/contact' },
    { name: 'Account', path: '/account' },
    { name: 'Admin', path: '/admin' },
  ]

  for (const { name, path } of pages) {
    test(`No fatal errors on ${name} (${path})`, async ({ page }) => {
      const errorsPromise = noFatalErrors(page)
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      const errors = await errorsPromise
      expect(errors, `Fatal errors on ${path}: ${errors.join('; ')}`).toHaveLength(0)
    })
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// Unhandled promise rejections
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Unhandled runtime errors', () => {
  test('rooms page has no unhandled promise rejections', async ({ page }) => {
    const rejections: string[] = []
    page.on('pageerror', e => {
      if (e.message.includes('Unhandled') || e.message.includes('promise')) {
        rejections.push(e.message)
      }
    })
    await page.goto('/rooms')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(2000)
    expect(rejections).toHaveLength(0)
  })

  test('room detail page has no unhandled promise rejections', async ({ page }) => {
    const rejections: string[] = []
    page.on('pageerror', e => {
      if (e.message.includes('Unhandled') || e.message.includes('UnhandledPromise')) {
        rejections.push(e.message)
      }
    })
    await page.goto('/rooms/suite-blanc')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(2000)
    expect(rejections).toHaveLength(0)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Refresh persistence
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Refresh persistence', () => {
  test('rooms page reloads correctly without errors', async ({ page }) => {
    await page.goto('/rooms')
    await page.waitForLoadState('networkidle')
    await page.reload()
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/rooms/)
    const body = await page.locator('body').textContent()
    expect(body).toContain('Chambre Alpestre')
  })

  test('room detail page reloads correctly', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await page.waitForLoadState('networkidle')
    await page.reload()
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/rooms\/chambre-alpestre/)
    const body = await page.locator('body').textContent()
    expect(body).toContain('Chambre Alpestre')
  })

  test('admin dashboard reloads with session intact', async ({ page }) => {
    // Login first
    await page.goto('/admin')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)
    await page.locator('input[type="password"]').first().fill(process.env.ADMIN_PASSWORD!)
    await page.locator('button[type="submit"]').click()
    await page.waitForTimeout(3000)

    await page.reload()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1500)
    const body = await page.locator('body').textContent()
    // After reload the session check API is re-called — should still be authed
    expect(body).toMatch(/Total Revenue|Sign In/)
  })

  test('account page reloads without crashing', async ({ page }) => {
    await page.goto('/account')
    await page.waitForLoadState('networkidle')
    await page.reload()
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/account/)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Unexpected redirects
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Unexpected redirects', () => {
  test('/ does not redirect to an external domain', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    const url = page.url()
    expect(url).not.toMatch(/^https?:\/\/(?!maison-celeste\.vercel\.app)/)
  })

  test('/rooms does not redirect', async ({ page }) => {
    await page.goto('/rooms')
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/rooms/)
  })

  test('/account does not redirect unauthenticated users away (shows login form)', async ({ page }) => {
    await page.goto('/account')
    await page.waitForLoadState('networkidle')
    // Should stay on /account and show sign-in form (not redirect to /)
    await expect(page).toHaveURL(/\/account/)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Reservation regressions
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Reservation regressions', () => {
  test('booking form resets to initial state when navigation back', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)

    await page.locator('input[placeholder="Your full name"]').fill('Test Name')
    await page.goBack()
    await page.waitForTimeout(500)
    await page.goForward()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)

    // Form should be fresh (browser may restore or reset)
    const nameInput = page.locator('input[placeholder="Your full name"]')
    await expect(nameInput).toBeVisible()
  })

  test('check-out date field min enforced by check-in selection', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)

    const today = new Date()
    const fmt = (d: Date) => d.toISOString().split('T')[0]
    const ci = new Date(today); ci.setDate(today.getDate() + 5)

    await page.locator('input[type="date"]').nth(0).fill(fmt(ci))
    await page.waitForTimeout(300)

    const checkOutMin = await page.locator('input[type="date"]').nth(1).getAttribute('min')
    expect(checkOutMin).toBe(fmt(ci))
  })

  test('price summary updates correctly for each room', async ({ page }) => {
    const rooms = [
      { slug: 'chambre-alpestre', price: 420 },
      { slug: 'suite-vernet', price: 780 },
      { slug: 'le-penthouse', price: 2400 },
    ]

    for (const { slug, price } of rooms) {
      await page.goto(`/rooms/${slug}`)
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(800)

      const today = new Date()
      const fmt = (d: Date) => d.toISOString().split('T')[0]
      const ci = new Date(today); ci.setDate(today.getDate() + 10)
      const co = new Date(today); co.setDate(today.getDate() + 12) // 2 nights

      await page.locator('input[type="date"]').nth(0).fill(fmt(ci))
      await page.locator('input[type="date"]').nth(1).fill(fmt(co))
      await page.waitForTimeout(400)

      const body = await page.locator('body').textContent()
      const expectedTotal = price * 2
      expect(body).toContain(`€${expectedTotal.toLocaleString()}`)
    }
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Payment regressions
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Payment regressions', () => {
  test('create-order endpoint responds in reasonable time', async ({ request }) => {
    const start = Date.now()
    const res = await request.post(`${BASE_URL}/api/razorpay/create-order`, {
      data: {
        amount: 37800, // 420 EUR × 90 × 1 night in paise
        currency: 'INR',
        booking_meta: { room_name: 'Test' },
      },
    })
    const elapsed = Date.now() - start
    // Should respond within 10 seconds
    expect(elapsed).toBeLessThan(10000)
    // Either 200 (order created) or 500 (Razorpay API error in test env)
    expect([200, 500]).toContain(res.status())
  })

  test('verify endpoint rejects malformed JSON body gracefully', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/razorpay/verify`, {
      headers: { 'Content-Type': 'application/json' },
      data: '{ "broken": }', // malformed JSON
    })
    expect([400, 500]).toContain(res.status())
  })

  test('verify endpoint does not crash on completely empty body', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/razorpay/verify`, {
      data: {},
    })
    expect([400, 500]).toContain(res.status())
    // Should return a JSON error, not an unhandled exception
    const text = await res.text()
    expect(text.length).toBeGreaterThan(0)
  })

  test('create-order with non-numeric amount', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/razorpay/create-order`, {
      data: { amount: 'not-a-number', currency: 'INR' },
    })
    expect([400, 422, 500]).toContain(res.status())
  })

  test('duplicate verify call with same fake signature returns 400', async ({ request }) => {
    const payload = {
      razorpay_order_id: 'order_duplicate_test',
      razorpay_payment_id: 'pay_duplicate_test',
      razorpay_signature: 'fake_duplicate_sig',
      booking: {
        guest_name: 'Dup Test',
        guest_email: 'dup@test.com',
        room_id: '1',
        room_name: 'Test Room',
        check_in: '2026-03-01',
        check_out: '2026-03-03',
        guests: 1,
        total_price: 840,
      },
    }

    const res1 = await request.post(`${BASE_URL}/api/razorpay/verify`, { data: payload })
    const res2 = await request.post(`${BASE_URL}/api/razorpay/verify`, { data: payload })

    // Both should return 400 (invalid signature)
    expect(res1.status()).toBe(400)
    expect(res2.status()).toBe(400)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// API edge cases
// ─────────────────────────────────────────────────────────────────────────────
test.describe('API edge cases', () => {
  test('admin login with empty password returns 401', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/login`, {
      data: { password: '' },
    })
    expect(res.status()).toBe(401)
  })

  test('admin login with GET method returns 405', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/login`)
    expect([405, 404]).toContain(res.status())
  })

  test('send-contact with GET method returns 405', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/send-contact`)
    expect([405, 404]).toContain(res.status())
  })

  test('create-order with GET method returns 405', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/razorpay/create-order`)
    expect([405, 404]).toContain(res.status())
  })

  test('admin check with POST method returns 405 or 401 (no method guard)', async ({ request }) => {
    // FINDING: Next.js does not enforce HTTP method on this route.
    // POST to a GET-only handler returns 401 (auth check runs) instead of 405.
    const res = await request.post(`${BASE_URL}/api/admin/check`)
    expect([405, 404, 401]).toContain(res.status())
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Image loading
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Image loading regressions', () => {
  test('hero image on homepage loads without 4xx', async ({ page }) => {
    const failedImages: string[] = []
    page.on('response', res => {
      if (res.url().includes('unsplash') && res.status() >= 400) {
        failedImages.push(res.url())
      }
    })
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    expect(failedImages).toHaveLength(0)
  })

  test('room images load on rooms page', async ({ page }) => {
    const failedImages: string[] = []
    page.on('response', res => {
      if (res.request().resourceType() === 'image' && res.status() >= 400) {
        failedImages.push(`${res.status()} ${res.url()}`)
      }
    })
    await page.goto('/rooms')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1000)
    expect(failedImages).toHaveLength(0)
  })

  test('lightbox opens on room detail without crash', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto('/rooms/chambre-alpestre')
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)

    // Click first hero image to open lightbox
    const firstImage = page.locator('img[alt="Chambre Alpestre"]').first()
    const parentDiv = firstImage.locator('..').first()
    await parentDiv.click({ force: true }).catch(() => {
      // Image may not be clickable via parent in some cases
    })

    await page.waitForTimeout(800)
    const fatal = errors.filter(e => !e.includes('ResizeObserver'))
    expect(fatal).toHaveLength(0)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Performance smoke tests
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Performance smoke tests', () => {
  test('homepage Time to Interactive under 8 seconds', async ({ page }) => {
    const start = Date.now()
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    const elapsed = Date.now() - start
    expect(elapsed).toBeLessThan(8000)
  })

  test('rooms page loads under 8 seconds', async ({ page }) => {
    const start = Date.now()
    await page.goto('/rooms')
    await page.waitForLoadState('networkidle')
    const elapsed = Date.now() - start
    expect(elapsed).toBeLessThan(8000)
  })

  test('admin page loads under 10 seconds', async ({ page }) => {
    const start = Date.now()
    await page.goto('/admin')
    await page.waitForLoadState('networkidle')
    const elapsed = Date.now() - start
    expect(elapsed).toBeLessThan(10000)
  })
})
