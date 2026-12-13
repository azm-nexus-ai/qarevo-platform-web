import { test, expect } from '@playwright/test'
import { seedPortalSession, testSessionTiming, type TestPortal } from './helpers/portal-session'

/**
 * When the connection drops, people read the page's own explanation in their language, never the
 * browser's internal text such as "Failed to fetch". Synthetic data only.
 */
const CASES: { portal: TestPortal; path: string; endpoint: string; message: string }[] = [
  { portal: 'admin', path: '/admin/accounts', endpoint: '/api/v1/admin/accounts/search', message: 'Accounts could not be loaded.' },
  { portal: 'doctor', path: '/doctor/messages', endpoint: '/api/v1/doctor/messages', message: 'Unable to load conversations.' },
]

for (const { portal, path, endpoint, message } of CASES) {
  test(`${path} explains a dropped connection in its own words`, async ({ page, context }) => {
    const identity = await seedPortalSession(context, portal)
    await context.route('**/api/v1/**', route => {
      const url = new URL(route.request().url()).pathname
      if (url.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
      if (url.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
      if (url === endpoint) return route.abort('internetdisconnected')
      return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
    })
    await page.goto(path)
    await expect(page.getByText(message).first()).toBeVisible()
    await expect(page.getByText(/Failed to fetch|NetworkError|Load failed/)).toHaveCount(0)
  })
}

test('the German interface shows its own message instead of the API\'s English explanation', async ({ page, context, baseURL }) => {
  const identity = await seedPortalSession(context, 'admin')
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await context.route('**/api/v1/**', route => {
    const url = new URL(route.request().url()).pathname
    if (url.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (url.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (url === '/api/v1/admin/accounts/search') return route.fulfill({ status: 409, json: { detail: 'Synthetic English refusal from the service.' } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  await page.goto('/admin/accounts')
  await expect(page.getByText('Konten konnten nicht geladen werden.').first()).toBeVisible()
  await expect(page.getByText('Synthetic English refusal from the service.')).toHaveCount(0)
})
