import { test, expect, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues } from './helpers/axe'

/**
 * Patients confirm sign-out in the same accessible dialog as the other portals: it opens over the
 * page (not inside the blurred sidebar), starts on "No, stay", closes with Escape and speaks German
 * in the German interface. Synthetic data only.
 */
async function prepare(context: BrowserContext) {
  const identity = await seedPortalSession(context, 'patient')
  const calls = { logout: 0 }
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/auth/logout')) { calls.logout += 1; return route.fulfill({ json: { message: 'Signed out.' } }) }
    if (path.endsWith('/patient/settings')) return route.fulfill({ json: { first_name: 'Synthetic', last_name: 'Patient' } })
    if (path.endsWith('/patient/appointments')) return route.fulfill({ json: [] })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  return calls
}

test('the patient sidebar asks before signing out, and "No, stay" or Escape keeps the session', async ({ page, context }) => {
  const calls = await prepare(context)
  await page.setViewportSize({ width: 1280, height: 860 })
  await page.goto('/patient/appointments')
  const trigger = page.locator('.pps-sidebar').getByRole('button', { name: 'Logout', exact: true })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: 'Sign out?' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Unsaved changes will be discarded when you sign out.')
  await expect(dialog.getByRole('button', { name: 'No, stay', exact: true })).toBeFocused()
  // The dialog is a child of the page, not of the blurred sidebar, so it covers the viewport.
  expect(await dialog.evaluate(element => element.closest('.pps-sidebar') === null)).toBe(true)
  const box = await page.locator('.portal-dialog-backdrop').boundingBox()
  expect(box?.width).toBeGreaterThanOrEqual(1270)
  await expectNoSeriousA11yIssues(page)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await trigger.click()
  await dialog.getByRole('button', { name: 'No, stay', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(calls.logout).toBe(0)
  await trigger.click()
  await dialog.getByRole('button', { name: 'Yes, sign out', exact: true }).click()
  await expect(page).toHaveURL(/\/auth\/sign-in$/)
  expect(calls.logout).toBe(1)
})

test('the patient mobile menu confirms sign-out in German', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  const calls = await prepare(context)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/patient/appointments')
  await page.locator('button[aria-controls="pmn-drawer"]').click()
  await page.locator('#pmn-drawer').getByRole('button', { name: 'Abmelden', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Abmelden?' })
  await expect(dialog).toBeVisible()
  await expect(dialog).not.toContainText('Are you sure')
  await expect(dialog.getByRole('button', { name: 'Nein, angemeldet bleiben', exact: true })).toBeFocused()
  await dialog.getByRole('button', { name: 'Ja, abmelden', exact: true }).click()
  await expect(page).toHaveURL(/\/auth\/sign-in$/)
  expect(calls.logout).toBe(1)
})
