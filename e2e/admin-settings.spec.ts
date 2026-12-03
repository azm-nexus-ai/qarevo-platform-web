import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

/**
 * An administrator's own settings: theme and language, password and devices, a summary of two-factor
 * authentication that leads to its page, and where notifications and the privacy notice are. Synthetic data only.
 */
const emailOnly = { enabled: false, confirmed_at: null, recovery_codes_remaining: 0, required: false, required_by: null, setup_required: false }

const main = (page: Page) => page.getByRole('main')

async function prepare(context: BrowserContext) {
  const identity = await seedPortalSession(context, 'admin')
  const state = { twoFactorFails: false }
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === '/api/v1/security') return route.fulfill({ json: { password_change_available: true,
      mfa: { available: false, enabled: false, method: null, message: 'Server text that the page no longer shows.' },
      sessions: [], sessions_total: 0 } })
    if (path === '/api/v1/admin/security/two-factor') return state.twoFactorFails
      ? route.fulfill({ status: 503, json: { detail: 'Synthetic security service unavailable.' } })
      : route.fulfill({ json: emailOnly })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  return state
}

test('settings change the theme and language and lead to two-factor set-up, notifications and privacy', async ({ page, context }) => {
  await prepare(context)
  await page.goto('/admin/settings')
  await expect(page.getByRole('heading', { name: 'Admin settings', level: 1 })).toBeVisible()
  await expect(page.getByText('Server text that the page no longer shows.')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /unavailable/i })).toHaveCount(0)

  const twoFactor = page.getByRole('region', { name: 'Two-factor authentication' })
  await expect(twoFactor).toContainText('Email code')
  await expect(twoFactor).toContainText('Every sign-in asks for a one-time code sent to your email.')
  await expect(twoFactor.getByRole('link', { name: 'Set up an authenticator app' })).toHaveAttribute('href', '/admin/security')
  await expect(main(page).getByRole('region', { name: 'Notifications' }).getByRole('link', { name: 'Open notifications' })).toHaveAttribute('href', '/admin/notifications')
  await expect(main(page).getByRole('region', { name: 'Your data' }).getByRole('link', { name: 'Read the privacy notice' })).toHaveAttribute('href', '/privacy')

  await main(page).getByRole('combobox', { name: 'Theme' }).selectOption('dark')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  await main(page).getByRole('combobox', { name: 'Language' }).selectOption('de')
  await expect(page.getByRole('heading', { name: 'Administrator-Einstellungen', level: 1 })).toBeVisible()
  await expect(main(page).getByRole('combobox', { name: 'Sprache' })).toHaveValue('de')
  expect((await context.cookies()).find(cookie => cookie.name === 'qarevo_locale')?.value).toBe('de')
  await expect(page.getByRole('region', { name: 'Zwei-Faktor-Authentifizierung' }).getByRole('link', { name: 'Authenticator-App einrichten' })).toBeVisible()
})

test('a two-factor status outage is said plainly and can be retried', async ({ page, context }) => {
  const state = await prepare(context)
  state.twoFactorFails = true
  await page.goto('/admin/settings')
  const twoFactor = page.getByRole('region', { name: 'Two-factor authentication' })
  await expect(twoFactor.getByRole('alert')).toContainText('Two-factor authentication could not be checked.')
  state.twoFactorFails = false
  await twoFactor.getByRole('button', { name: 'Try again' }).click()
  await expect(twoFactor.getByRole('link', { name: 'Set up an authenticator app' })).toBeVisible()
  await expect(twoFactor.getByRole('alert')).toHaveCount(0)
})

test('settings read in German and fit a 320px phone', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await prepare(context)
  await page.setViewportSize({ width: 320, height: 900 })
  await page.goto('/admin/settings')
  await expect(page.getByRole('heading', { name: 'Darstellung und Sprache' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Datenschutzerklärung lesen' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
})

for (const theme of ['light', 'dark'] as const) {
  test(`settings have no serious accessibility issues (${theme})`, async ({ page, context }) => {
    await presetTheme(context, theme)
    await prepare(context)
    await page.goto('/admin/settings')
    await expect(page.getByRole('region', { name: 'Two-factor authentication' }).getByRole('link', { name: 'Set up an authenticator app' })).toBeVisible()
    await expectNoSeriousA11yIssues(page, theme)
  })
}
