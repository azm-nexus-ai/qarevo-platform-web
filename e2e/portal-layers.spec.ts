import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { test, expect, type BrowserContext, type Page } from '@playwright/test'

/**
 * The portal top bar and its menus always stay above page content (app/globals.css layer scale).
 * Regression: the patient dashboard greeting header covered the top bar when scrolled and hid the
 * notification menu.
 */
const now = () => new Date().toISOString()
const rows = Array.from({ length: 5 }, (_, n) => ({ id: `b${n}111111-1111-4111-8111-111111111111`, event_type: 'intake_received',
  title: 'Synthetische Aktualisierung', title_en: 'Synthetic care update', href: null, actor: null, is_read: false, occurrences: 1, created_at: now() }))

async function prepare(context: BrowserContext) {
  const identity = await seedPortalSession(context, 'patient', { user_id: 'synthetic-layer-patient' })
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === '/api/v1/notifications/unread-count') return route.fulfill({ json: { unread_count: rows.length, enabled: true } })
    if (path === '/api/v1/notifications') return route.fulfill({ json: { notifications: rows, unread_count: rows.length, has_more: false, next_cursor: null, enabled: true } })
    if (path === '/api/v1/patient/dashboard') return route.fulfill({ json: { patient_name: 'Synthetic Patient', upcoming_appointments: [], health_summary: {}, notifications: [] } })
    if (path === '/api/v1/patient/health-info') return route.fulfill({ json: {} })
    if (path.endsWith('/patient/settings')) return route.fulfill({ json: { first_name: 'Synthetic', last_name: 'Patient', emergency_contacts: [] } })
    if (path.endsWith('/profile-image')) return route.fulfill({ json: { image: null } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
}

/** The element painted at a point belongs to `container`. */
async function paintedInside(page: Page, x: number, y: number, selector: string) {
  return page.evaluate(([px, py, css]) => {
    const hit = document.elementFromPoint(px as number, py as number)
    return Boolean(hit && hit.closest(css as string))
  }, [x, y, selector] as const)
}

test('the notification menu is painted above the dashboard header', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await prepare(context)
  await page.goto('/patient/dashboard')
  await expect(page.locator('.pd-greeting-title')).toBeVisible()
  const bar = page.locator('nav.patient-appearance-navigation')
  await bar.getByRole('button', { name: /^Notifications/ }).click()
  const menu = page.getByRole('region', { name: 'Notifications' })
  await expect(menu).toBeVisible()
  const box = (await menu.boundingBox())!
  // Sample the menu where it overlaps the greeting header (its top part) and lower down.
  for (const y of [box.y + 12, box.y + Math.min(120, box.height / 2)])
    expect(await paintedInside(page, box.x + box.width / 2, y, '[aria-label="Notifications"]'), `menu hidden at y=${Math.round(y)}`).toBe(true)
})

test('scrolled dashboard content passes under the top bar, never over it', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await prepare(context)
  await page.goto('/patient/dashboard')
  await expect(page.locator('.pd-greeting-title')).toBeVisible()
  for (const offset of [60, 120, 400]) {
    await page.evaluate(top => window.scrollTo({ top, behavior: 'instant' as ScrollBehavior }), offset)
    const bar = (await page.locator('nav.patient-appearance-navigation').boundingBox())!
    for (const x of [bar.x + bar.width * 0.3, bar.x + bar.width * 0.6])
      expect(await paintedInside(page, x, bar.y + bar.height / 2, 'nav.patient-appearance-navigation'), `top bar covered at scroll ${offset}`).toBe(true)
  }
})

for (const width of [320, 375, 768]) {
  test(`at ${width}px the mobile top bar stays above the dashboard and nothing overflows`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 800 })
    await prepare(context)
    await page.goto('/patient/dashboard')
    await expect(page.locator('.pd-greeting-title')).toBeVisible()
    await page.evaluate(() => window.scrollTo({ top: 200, behavior: 'instant' as ScrollBehavior }))
    // Below 921px the patient portal uses the mobile top bar; at 768px it is still the mobile layout.
    const bar = page.locator('.pmn-topbar')
    await expect(bar).toBeVisible()
    const box = (await bar.boundingBox())!
    expect(box.y, 'the mobile top bar stays at the top while scrolling').toBe(0)
    for (const x of [box.x + 24, box.x + box.width / 2])
      expect(await paintedInside(page, x, box.y + box.height / 2, '.pmn-topbar'), 'mobile bar covered').toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    if (process.env.LAYER_SHOTS) await page.screenshot({ path: `${process.env.LAYER_SHOTS}/dashboard-${width}.png` })
  })
}
