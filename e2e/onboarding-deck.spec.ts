import { test, expect } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'

/** Each onboarding step shows the profile deck with finished steps ticked and its own card current. */
const STEPS = [
  ['/auth/profile-setup/personal-information', 'Personal details', 0],
  ['/auth/profile-setup/contact-information', 'Contact', 1],
  ['/auth/profile-setup/medical-history-allergies', 'Health history', 2],
  ['/auth/profile-setup/insurance-privacy-consent', 'Insurance and consent', 3],
] as const

for (const [path, label, done] of STEPS) {
  test(`the onboarding deck marks "${label}" as the current step`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const identity = await seedPortalSession(context, 'patient')
    await context.route('**/api/v1/**', route => {
      const p = new URL(route.request().url()).pathname
      if (p.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
      if (p.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
      return route.fulfill({ json: {} })
    })
    const page = await context.newPage()
    await page.goto(path)
    const current = page.locator('[data-state="current"]')
    await expect(current).toHaveCount(1)
    await expect(current).toContainText(label)
    await expect(page.locator('[data-state="done"]')).toHaveCount(done)
    // Decorative: the page states the step in text, so the deck stays out of the accessibility tree.
    await expect(current.locator('xpath=ancestor::*[@aria-hidden="true"]').first()).toHaveCount(1)
    await context.close()
  })
}
