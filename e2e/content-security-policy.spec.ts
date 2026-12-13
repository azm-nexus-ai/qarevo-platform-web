import { test, expect, type Page } from '@playwright/test'
import { seedPortalSession, type TestPortal } from './helpers/portal-session'

/**
 * Security register CFG-021: every page carries a script policy with a fresh nonce. The
 * app's own scripts (Next.js and the theme bootstrap) run; a script without the nonce does
 * not, so markup injected into a page cannot execute code.
 */

async function watchViolations(page: Page) {
  await page.addInitScript(() => {
    const store: string[] = []
    ;(window as unknown as { __cspViolations: string[] }).__cspViolations = store
    document.addEventListener('securitypolicyviolation', event => store.push(`${event.violatedDirective} ${event.blockedURI}`))
  })
}

async function expectAppScriptsRan(page: Page) {
  // Set only by the inline theme bootstrap, so it proves the nonce reached that script.
  await expect(page.locator('html')).toHaveAttribute('data-admin-sidebar', /^(expanded|collapsed)$/)
  // Set by Next.js's client runtime once its chunks have loaded.
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { next?: unknown }).next)).toBe('object')
}

const violations = (page: Page) => page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations)

function scriptPolicy(header: string | undefined) {
  const directive = (header ?? '').split('; ').find(part => part.startsWith('script-src '))
  return directive?.split(' ').slice(1) ?? []
}

test('each page response carries its own nonce, and every script tag in the HTML has it', async ({ request }) => {
  const nonces = new Set<string>()
  for (const path of ['/', '/', '/auth', '/auth/doctor/login']) {
    const response = await request.get(path)
    expect(response.status(), path).toBe(200)
    const sources = scriptPolicy(response.headers()['content-security-policy'])
    const nonce = sources.find(source => source.startsWith("'nonce-"))?.slice(7, -1)
    expect(nonce, path).toMatch(/^[A-Za-z0-9+/]{22}==$/)
    expect(sources).toContain("'strict-dynamic'")
    expect(sources).not.toContain("'unsafe-eval'")
    nonces.add(nonce!)
    const html = await response.text()
    const tags = html.match(/<script\b[^>]*>/g) ?? []
    expect(tags.length, path).toBeGreaterThan(0)
    for (const tag of tags) {
      if (/type="application\/(ld\+)?json"/.test(tag)) continue
      expect(tag, `${path}: ${tag}`).toContain(`nonce="${nonce}"`)
    }
  }
  expect(nonces.size).toBe(4)
})

test('the BFF and static files keep the baseline policy without a nonce', async ({ request }) => {
  for (const path of ['/api/health/live', '/brand/qarevo-mark.png']) {
    const header = (await request.get(path)).headers()['content-security-policy'] ?? ''
    expect(header, path).toContain("frame-ancestors 'self'")
    expect(header, path).not.toContain('nonce-')
  }
})

const PAGES: Array<{ path: string; portal?: TestPortal }> = [
  { path: '/' }, { path: '/for-patients' }, { path: '/for-physicians' }, { path: '/auth' }, { path: '/impressum' },
  { path: '/auth/sign-in' }, { path: '/auth/doctor/login' }, { path: '/auth/admin/login' }, { path: '/auth/practice/login' },
  { path: '/patient/dashboard', portal: 'patient' }, { path: '/patient/appointments', portal: 'patient' },
  { path: '/doctor/dashboard', portal: 'doctor' }, { path: '/doctor/triage', portal: 'doctor' },
  { path: '/admin/dashboard', portal: 'admin' }, { path: '/admin/settings', portal: 'admin' },
]

for (const { path, portal } of PAGES) {
  test(`${path}${portal ? ' (signed in)' : ''} runs its scripts with no policy violation`, async ({ page, context }) => {
    if (portal) await seedPortalSession(context, portal)
    await watchViolations(page)
    const response = await page.goto(path)
    expect(response?.status(), path).toBeLessThan(400)
    await expectAppScriptsRan(page)
    await expect(page.getByRole('main').first()).toBeVisible()
    // Portal pages poll, so the network never goes idle; give lazy chunks a moment to load.
    await page.waitForTimeout(1500)
    expect(await violations(page)).toEqual([])
  })
}

test('a script injected into the page without the nonce does not run', async ({ page }) => {
  await page.route('**/for-patients', async route => {
    const response = await route.fetch()
    const html = (await response.text()).replace('</head>', '<script>window.__injected = true</script></head>')
    await route.fulfill({ response, body: html })
  })
  await watchViolations(page)
  await page.goto('/for-patients')
  await expectAppScriptsRan(page)
  expect(await page.evaluate(() => (window as unknown as { __injected?: boolean }).__injected)).toBeUndefined()
  expect((await violations(page)).some(entry => entry.startsWith('script-src'))).toBe(true)
})
