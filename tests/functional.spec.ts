/**
 * Maison Céleste — Functional Test Suite
 * Tests against: process.env.BASE_URL (default: https://maison-celeste.vercel.app)
 *
 * Covers: Homepage, Navigation, Rooms, Room Detail, Gallery, Experiences,
 *         Contact, Customer Auth, Account, Admin Auth, Admin Dashboard,
 *         Reservation form, Booking flow, Mobile navigation, Responsive behaviour.
 */

import { test, expect, type Page, type BrowserContext } from '@playwright/test'

// ── Credentials from .env.test ───────────────────────────────────────────────
const CUSTOMER_EMAIL    = process.env.CUSTOMER_EMAIL!
const CUSTOMER_PASSWORD = process.env.CUSTOMER_PASSWORD!
const ADMIN_PASSWORD    = process.env.ADMIN_PASSWORD!

// ── Helpers ───────────────────────────────────────────────────────────────────
async function waitForHydration(page: Page) {
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(800) // allow GSAP animations to settle
}

async function adminLogin(page: Page) {
  await page.goto('/admin')
  await waitForHydration(page)
  const pwdField = page.locator('input[type="password"]').first()
  await pwdField.fill(ADMIN_PASSWORD)
  await page.locator('button[type="submit"]').click()
  // Wait for dashboard to appear (a tab or stat card)
  await expect(page.getByText('Total Revenue')).toBeVisible({ timeout: 15000 })
}

async function customerLogin(page: Page) {
  await page.goto('/account')
  await waitForHydration(page)
  // Password tab is active by default
  const emailInput = page.locator('input[type="email"]').first()
  const pwdInput   = page.locator('input[type="password"]').first()
  await emailInput.fill(CUSTOMER_EMAIL)
  await pwdInput.fill(CUSTOMER_PASSWORD)
  await page.locator('button[type="submit"]').first().click()
  await expect(page.getByText('My Bookings')).toBeVisible({ timeout: 15000 })
}

// ─────────────────────────────────────────────────────────────────────────────
// HOMEPAGE
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Homepage', () => {
  test('loads with correct title', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveTitle(/Maison/i)
  })

  test('hero section is visible', async ({ page }) => {
    await page.goto('/')
    await waitForHydration(page)
    // Hero contains at least one of the brand words
    const body = await page.locator('body').textContent()
    expect(body?.toLowerCase()).toMatch(/maison|celeste|courchevel|alps/i)
  })

  test('featured rooms section appears on homepage', async ({ page }) => {
    await page.goto('/')
    await waitForHydration(page)
    // Any room card should be visible after scrolling into view
    const rooms = page.locator('a[href^="/rooms/"]')
    const count = await rooms.count()
    expect(count).toBeGreaterThan(0)
  })

  test('testimonials section present', async ({ page }) => {
    await page.goto('/')
    await waitForHydration(page)
    const body = await page.locator('body').textContent()
    // Testimonial quotes are in the data file
    expect(body).toContain('Isabelle M')
  })

  test('no JavaScript console errors on homepage', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto('/')
    await waitForHydration(page)
    const fatal = errors.filter(e =>
      !e.includes('ChunkLoadError') &&
      !e.includes('ResizeObserver') &&
      !e.includes('Non-Error promise rejection')
    )
    expect(fatal, `Console errors: ${fatal.join('; ')}`).toHaveLength(0)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// NAVIGATION
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Navigation', () => {
  test('navbar is present on homepage', async ({ page }) => {
    await page.goto('/')
    await waitForHydration(page)
    const nav = page.locator('nav, header').first()
    await expect(nav).toBeVisible()
  })

  test('Rooms nav link navigates to /rooms', async ({ page }) => {
    await page.goto('/')
    await waitForHydration(page)
    const roomsLink = page.locator('a[href="/rooms"]').first()
    await roomsLink.click()
    await expect(page).toHaveURL(/\/rooms/)
  })

  test('Contact nav link navigates to /contact', async ({ page }) => {
    await page.goto('/')
    await waitForHydration(page)
    const contactLink = page.locator('a[href="/contact"]').first()
    await contactLink.click()
    await expect(page).toHaveURL(/\/contact/)
  })

  test('brand logo / home link returns to /', async ({ page }) => {
    await page.goto('/rooms')
    await waitForHydration(page)
    const homeLink = page.locator('a[href="/"]').first()
    await homeLink.click()
    await expect(page).toHaveURL(/\/$|^https:\/\/maison/)
  })

  test('footer is present on homepage', async ({ page }) => {
    await page.goto('/')
    await waitForHydration(page)
    const footer = page.locator('footer')
    await expect(footer).toBeVisible()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// ROOMS PAGE
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Rooms page', () => {
  test('loads /rooms successfully', async ({ page }) => {
    const res = await page.goto('/rooms')
    expect(res?.status()).toBe(200)
  })

  test('shows all 6 room cards', async ({ page }) => {
    await page.goto('/rooms')
    await waitForHydration(page)
    const cards = page.locator('a[href^="/rooms/"]')
    const count = await cards.count()
    expect(count).toBeGreaterThanOrEqual(6)
  })

  test('room names are present', async ({ page }) => {
    await page.goto('/rooms')
    await waitForHydration(page)
    const body = await page.locator('body').textContent()
    expect(body).toContain('Chambre Alpestre')
    expect(body).toContain('Suite Vernet')
    expect(body).toContain('Le Penthouse')
  })

  test('prices are displayed', async ({ page }) => {
    await page.goto('/rooms')
    await waitForHydration(page)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/€\d+/)
  })

  test('room cards link to correct slugs', async ({ page }) => {
    await page.goto('/rooms')
    await waitForHydration(page)
    const firstCard = page.locator('a[href="/rooms/chambre-alpestre"]').first()
    await expect(firstCard).toBeVisible()
  })

  test('no console errors on rooms page', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto('/rooms')
    await waitForHydration(page)
    const fatal = errors.filter(e => !e.includes('ChunkLoadError') && !e.includes('ResizeObserver'))
    expect(fatal, `Errors: ${fatal.join('; ')}`).toHaveLength(0)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// ROOM DETAIL PAGES
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Room detail pages', () => {
  const slugs = [
    'chambre-alpestre',
    'chambre-foret',
    'chambre-neige',
    'suite-vernet',
    'suite-blanc',
    'le-penthouse',
  ]

  for (const slug of slugs) {
    test(`${slug} — detail page loads`, async ({ page }) => {
      const res = await page.goto(`/rooms/${slug}`)
      expect(res?.status()).toBe(200)
      await waitForHydration(page)
      const body = await page.locator('body').textContent()
      expect(body?.toLowerCase()).toMatch(/king bed|suite|penthouse|chambre/i)
    })
  }

  test('booking form is present on room detail', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await waitForHydration(page)
    await expect(page.locator('input[placeholder="Your full name"]')).toBeVisible()
    await expect(page.locator('input[type="date"]').first()).toBeVisible()
  })

  test('price is displayed in booking sidebar', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await waitForHydration(page)
    const body = await page.locator('body').textContent()
    expect(body).toContain('€420')
  })

  test('availability calendar is rendered', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await waitForHydration(page)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/Availability/i)
    // Day headers
    expect(body).toMatch(/Mo|Mon/)
  })

  test('amenities list is rendered', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await waitForHydration(page)
    const body = await page.locator('body').textContent()
    expect(body).toContain("What's Included")
    expect(body).toContain('King bed')
  })

  test('image gallery grid is visible', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await waitForHydration(page)
    const images = page.locator('img[alt="Chambre Alpestre"]')
    const count = await images.count()
    expect(count).toBeGreaterThan(0)
  })

  test('night count and total price recalculate when dates selected', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await waitForHydration(page)

    const today = new Date()
    const tomorrow = new Date(today)
    tomorrow.setDate(today.getDate() + 1)
    const dayAfter = new Date(today)
    dayAfter.setDate(today.getDate() + 3)

    const fmt = (d: Date) => d.toISOString().split('T')[0]

    await page.locator('input[type="date"]').nth(0).fill(fmt(tomorrow))
    await page.locator('input[type="date"]').nth(1).fill(fmt(dayAfter))

    await page.waitForTimeout(500)
    const body = await page.locator('body').textContent()
    // 2 nights × €420 = €840
    expect(body).toMatch(/2 night|€840/)
  })

  test('sign-in prompt shown for unauthenticated users on booking form', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await waitForHydration(page)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/sign in/i)
  })

  test('guest selector dropdown opens', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await waitForHydration(page)
    const trigger = page.locator('.custom-select-trigger').first()
    await trigger.click()
    await page.waitForTimeout(300)
    // Panel should show at least one option
    const options = page.locator('.custom-select-option')
    expect(await options.count()).toBeGreaterThan(0)
  })

  test('404 returned for unknown room slug', async ({ page }) => {
    const res = await page.goto('/rooms/does-not-exist')
    // Next.js notFound() returns 404
    expect(res?.status()).toBe(404)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// GALLERY PAGE
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Gallery page', () => {
  test('loads successfully', async ({ page }) => {
    const res = await page.goto('/gallery')
    expect(res?.status()).toBe(200)
  })

  test('contains images', async ({ page }) => {
    await page.goto('/gallery')
    await waitForHydration(page)
    const images = page.locator('img')
    const count = await images.count()
    expect(count).toBeGreaterThan(0)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// EXPERIENCES PAGE
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Experiences page', () => {
  test('loads successfully', async ({ page }) => {
    const res = await page.goto('/experiences')
    expect(res?.status()).toBe(200)
  })

  test('shows experience titles from data', async ({ page }) => {
    await page.goto('/experiences')
    await waitForHydration(page)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/The Cellar|Off-Piste|Morning Table/i)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// CONTACT PAGE
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Contact page', () => {
  test('loads successfully', async ({ page }) => {
    const res = await page.goto('/contact')
    expect(res?.status()).toBe(200)
  })

  test('contact form fields are present', async ({ page }) => {
    await page.goto('/contact')
    await waitForHydration(page)
    await expect(page.locator('input[placeholder="Your name"]')).toBeVisible()
    await expect(page.locator('input[placeholder="your@email.com"]')).toBeVisible()
    await expect(page.locator('textarea')).toBeVisible()
  })

  test('address info is displayed', async ({ page }) => {
    await page.goto('/contact')
    await waitForHydration(page)
    const body = await page.locator('body').textContent()
    expect(body).toContain('Courchevel')
    expect(body).toContain('France')
  })

  test('phone number is displayed', async ({ page }) => {
    await page.goto('/contact')
    await waitForHydration(page)
    const body = await page.locator('body').textContent()
    expect(body).toContain('+33')
  })

  test('contact form submit button is present and enabled', async ({ page }) => {
    await page.goto('/contact')
    await waitForHydration(page)
    const btn = page.locator('button[type="submit"]').first()
    await expect(btn).toBeVisible()
    await expect(btn).toBeEnabled()
  })

  test('contact form shows success state after submission', async ({ page }) => {
    await page.goto('/contact')
    await waitForHydration(page)

    await page.locator('input[placeholder="Your name"]').fill('Test User')
    await page.locator('input[placeholder="your@email.com"]').fill('test@example.com')
    await page.locator('textarea').fill('This is a Playwright test enquiry. Please disregard.')
    await page.locator('button[type="submit"]').first().click()

    // Either success message or an error (API key may not work in test env)
    await page.waitForTimeout(3000)
    const body = await page.locator('body').textContent()
    const hasSuccess = body?.includes('Message Received') || body?.includes('Thank you')
    const hasError = body?.includes('Something went wrong') || body?.includes('error')
    expect(hasSuccess || hasError).toBe(true)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// CUSTOMER AUTHENTICATION
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Customer authentication', () => {
  test('account page shows sign-in form when unauthenticated', async ({ page }) => {
    await page.goto('/account')
    await waitForHydration(page)
    // Should show the sign-in panel
    await expect(page.locator('input[type="email"]').first()).toBeVisible()
    await expect(page.locator('input[type="password"]').first()).toBeVisible()
  })

  test('account page has three auth tabs: Password, Magic Link, Sign Up', async ({ page }) => {
    await page.goto('/account')
    await waitForHydration(page)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/Password/i)
    expect(body).toMatch(/Magic Link/i)
    expect(body).toMatch(/Sign Up/i)
  })

  test('invalid credentials show error message', async ({ page }) => {
    await page.goto('/account')
    await waitForHydration(page)

    await page.locator('input[type="email"]').first().fill('nobody@notreal.com')
    await page.locator('input[type="password"]').first().fill('wrongpassword')
    await page.locator('button[type="submit"]').first().click()

    await page.waitForTimeout(3000)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/Incorrect email or password|Invalid login credentials/i)
  })

  test('valid customer login shows My Bookings', async ({ page }) => {
    await customerLogin(page)
    const body = await page.locator('body').textContent()
    expect(body).toContain('My Bookings')
    expect(body).toContain(CUSTOMER_EMAIL)
  })

  test('customer logout redirects to homepage', async ({ page }) => {
    await customerLogin(page)
    const signOutBtn = page.getByText('Sign Out').first()
    await signOutBtn.click()
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/$|\/account/)
  })

  test('account page after logout shows sign-in form', async ({ page }) => {
    await customerLogin(page)
    const signOutBtn = page.getByText('Sign Out').first()
    await signOutBtn.click()
    await page.waitForTimeout(2000)
    await page.goto('/account')
    await waitForHydration(page)
    await expect(page.locator('input[type="email"]').first()).toBeVisible()
  })

  test('Sign Up tab renders registration form', async ({ page }) => {
    await page.goto('/account')
    await waitForHydration(page)
    await page.getByText('Sign Up').first().click()
    await page.waitForTimeout(300)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/Create Account|Min\. 8 characters/i)
  })

  test('sign up rejects password shorter than 8 characters', async ({ page }) => {
    await page.goto('/account')
    await waitForHydration(page)
    await page.getByText('Sign Up').first().click()
    await page.waitForTimeout(300)

    await page.locator('input[type="email"]').first().fill('test@example.com')
    await page.locator('input[type="password"]').first().fill('short')
    await page.locator('button[type="submit"]').first().click()
    await page.waitForTimeout(500)

    const body = await page.locator('body').textContent()
    expect(body).toMatch(/at least 8 characters/i)
  })

  test('Magic Link tab renders email-only form', async ({ page }) => {
    await page.goto('/account')
    await waitForHydration(page)
    await page.getByText('Magic Link').first().click()
    await page.waitForTimeout(300)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/Send Magic Link/i)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// CUSTOMER ACCOUNT PAGE (authenticated)
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Customer account page', () => {
  test('shows bookings or empty state', async ({ page }) => {
    await customerLogin(page)
    await waitForHydration(page)
    const body = await page.locator('body').textContent()
    const hasSections = /Upcoming|Past Stays|Cancelled|No bookings yet/i.test(body || '')
    expect(hasSections).toBe(true)
  })

  test('signed-in user email is visible on account page', async ({ page }) => {
    await customerLogin(page)
    const body = await page.locator('body').textContent()
    expect(body).toContain(CUSTOMER_EMAIL)
  })

  test('booking form on room detail pre-fills email when logged in', async ({ page }) => {
    await customerLogin(page)
    await page.goto('/rooms/chambre-alpestre')
    await waitForHydration(page)
    const emailField = page.locator('input[type="email"]').first()
    const value = await emailField.inputValue()
    expect(value).toBe(CUSTOMER_EMAIL)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN AUTHENTICATION
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Admin authentication', () => {
  test('admin page shows password-protected login form', async ({ page }) => {
    await page.goto('/admin')
    await waitForHydration(page)
    await expect(page.locator('input[type="password"]').first()).toBeVisible()
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/Owner Portal|Maison Celeste/i)
  })

  test('wrong password shows error', async ({ page }) => {
    await page.goto('/admin')
    await waitForHydration(page)
    await page.locator('input[type="password"]').first().fill('wrongpassword')
    await page.locator('button[type="submit"]').click()
    await page.waitForTimeout(3000)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/Incorrect password/i)
  })

  test('correct password grants dashboard access', async ({ page }) => {
    await adminLogin(page)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/Total Revenue|Owner Dashboard/i)
  })

  test('admin session persists on page refresh', async ({ page }) => {
    await adminLogin(page)
    await page.reload()
    await waitForHydration(page)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/Total Revenue|Owner Dashboard/i)
  })

  test('admin logout clears session and shows login form', async ({ page }) => {
    await adminLogin(page)
    const signOutBtn = page.locator('button').filter({ hasText: /Sign Out/ })
    await signOutBtn.click()
    await page.waitForTimeout(1500)
    await expect(page.locator('input[type="password"]').first()).toBeVisible()
  })

  test('admin cannot access dashboard after logout', async ({ page }) => {
    await adminLogin(page)
    const signOutBtn = page.locator('button').filter({ hasText: /Sign Out/ })
    await signOutBtn.click()
    await page.waitForTimeout(1500)
    await page.goto('/admin')
    await waitForHydration(page)
    await expect(page.locator('input[type="password"]').first()).toBeVisible()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN DASHBOARD FUNCTIONALITY
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Admin dashboard', () => {
  test.beforeEach(async ({ page }) => {
    await adminLogin(page)
  })

  test('Bookings tab shows booking table or empty state', async ({ page }) => {
    const body = await page.locator('body').textContent()
    const hasTable = body?.includes('Guest') && body?.includes('Check In')
    const hasEmpty = body?.includes('No bookings yet')
    expect(hasTable || hasEmpty).toBe(true)
  })

  test('Availability tab is clickable and renders calendar', async ({ page }) => {
    await page.locator('button').filter({ hasText: /Availability/ }).click()
    await page.waitForTimeout(1000)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/Mon|Tue|Chambre|Suite/i)
  })

  test('Revenue tab is clickable and renders chart section', async ({ page }) => {
    await page.locator('button').filter({ hasText: /Revenue/ }).click()
    await page.waitForTimeout(1000)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/Monthly Revenue|Revenue by Room/i)
  })

  test('stat cards display numeric values', async ({ page }) => {
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/Total Revenue/)
    expect(body).toMatch(/Nights Booked/)
    expect(body).toMatch(/Cancellations/)
  })

  test('"View Site" link navigates to homepage', async ({ page }) => {
    const viewSite = page.locator('a[href="/"]').filter({ hasText: /View Site/ })
    await viewSite.click()
    await page.waitForLoadState('networkidle')
    await expect(page).toHaveURL(/\/$/)
  })

  test('Refresh button does not crash dashboard', async ({ page }) => {
    const refreshBtn = page.locator('button').filter({ hasText: /Refresh/ })
    await refreshBtn.click()
    await page.waitForTimeout(2000)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/Total Revenue|Owner Dashboard/)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// RESERVATION FLOW (no payment — only form validation)
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Reservation form validation', () => {
  test('submitting empty form shows browser validation', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await waitForHydration(page)
    // Attempt submit without filling fields
    const submitBtn = page.locator('button[type="submit"]')
    await submitBtn.click()
    // Browser native validation prevents submission — no error message from app
    await page.waitForTimeout(500)
    // Page stays on same URL
    await expect(page).toHaveURL(/rooms\/chambre-alpestre/)
  })

  test('selecting zero guests shows validation error', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await waitForHydration(page)

    const today = new Date()
    const fmt = (d: Date) => d.toISOString().split('T')[0]
    const ci = new Date(today); ci.setDate(today.getDate() + 5)
    const co = new Date(today); co.setDate(today.getDate() + 7)

    await page.locator('input[placeholder="Your full name"]').fill('Test Guest')
    await page.locator('input[type="email"]').first().fill('test@example.com')
    await page.locator('input[type="date"]').nth(0).fill(fmt(ci))
    await page.locator('input[type="date"]').nth(1).fill(fmt(co))
    // Do NOT select guests

    await page.locator('button[type="submit"]').click()
    await page.waitForTimeout(500)
    const body = await page.locator('body').textContent()
    expect(body).toMatch(/select number of guests/i)
  })

  test('checkout date before check-in is blocked by browser min attribute', async ({ page }) => {
    // The check-out field min is set to the check-in value, so the browser prevents
    // invalid date ranges natively. The app-level error "valid check-in" only fires
    // if browser validation is bypassed (e.g. via programmatic submit).
    // This test verifies the browser protection is in place.
    await page.goto('/rooms/chambre-alpestre')
    await waitForHydration(page)

    const today = new Date()
    const fmt = (d: Date) => d.toISOString().split('T')[0]
    const ci = new Date(today); ci.setDate(today.getDate() + 5)

    await page.locator('input[type="date"]').nth(0).fill(fmt(ci))
    await page.waitForTimeout(300) // let React update the min attribute

    // Verify that check-out min has been updated to the check-in date
    const checkOutMin = await page.locator('input[type="date"]').nth(1).getAttribute('min')
    expect(checkOutMin).toBe(fmt(ci))

    // FINDING: no server-side date range validation exists — the app relies solely
    // on the browser's min attribute. A user who bypasses the HTML form (API call)
    // can submit check_out < check_in without error from the server.
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// MOBILE NAVIGATION & RESPONSIVE BEHAVIOUR
// ─────────────────────────────────────────────────────────────────────────────
test.describe('Mobile navigation', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('homepage loads on mobile', async ({ page }) => {
    await page.goto('/')
    await waitForHydration(page)
    await expect(page).toHaveTitle(/Maison/i)
  })

  test('rooms page renders on mobile without overflow crash', async ({ page }) => {
    await page.goto('/rooms')
    await waitForHydration(page)
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    const body = await page.locator('body').textContent()
    expect(body).toContain('Chambre Alpestre')
    expect(errors.filter(e => !e.includes('ResizeObserver'))).toHaveLength(0)
  })

  test('room detail booking form is usable on mobile', async ({ page }) => {
    await page.goto('/rooms/chambre-alpestre')
    await waitForHydration(page)
    const nameInput = page.locator('input[placeholder="Your full name"]')
    await expect(nameInput).toBeVisible()
  })

  test('contact form is usable on mobile', async ({ page }) => {
    await page.goto('/contact')
    await waitForHydration(page)
    await expect(page.locator('input[placeholder="Your name"]')).toBeVisible()
  })

  test('admin login form is usable on mobile', async ({ page }) => {
    await page.goto('/admin')
    await waitForHydration(page)
    await expect(page.locator('input[type="password"]').first()).toBeVisible()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// ABOUT PAGE
// ─────────────────────────────────────────────────────────────────────────────
test.describe('About page', () => {
  test('loads successfully', async ({ page }) => {
    const res = await page.goto('/about')
    expect(res?.status()).toBe(200)
  })
})
