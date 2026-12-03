import { test, expect } from '@playwright/test'
import { seedPortalSession, testSessionTiming, type TestPortal } from './helpers/portal-session'

/**
 * When the connection drops, people read the page's own explanation in their language, never the
 * browser's internal text such as "Failed to fetch". Synthetic data only.
 */
const CASES: { portal: TestPortal; path: string; endpoint: string; message: string }[] = [
  { portal: 'admin', path: '/admin/accounts', endpoint: '/api/v1/admin/accounts', message: 'Accounts could not be loaded.' },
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
