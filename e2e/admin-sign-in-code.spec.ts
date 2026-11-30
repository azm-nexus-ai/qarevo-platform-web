import { expect, test } from '@playwright/test'

/** Administrators confirm every sign-in with an emailed code; a correct code must finish sign-in, not hang on "Checking …". */
const SESSION = { user_id: 'synthetic-admin-user', role: 'ADMIN', session_id: 'synthetic-admin-session', provider_id: null }

test('an administrator who enters the emailed code reaches the dashboard', async ({ page, context }) => {
  const posted: string[] = []
  await context.route('**/api/v1/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (request.method() === 'POST') posted.push(path)
    if (path === '/api/v1/auth/admin/login') return route.fulfill({ json: { mfa_required: true, mfa_pending: true, mfa_method: 'email', expires_in: 300 } })
    if (path === '/api/v1/auth/admin/mfa/verify') {
      if (request.postDataJSON().code !== '123456') return route.fulfill({ status: 400, json: { detail: { error_code: 'CODE_INVALID', message: 'Synthetic wrong code.' } } })
      return route.fulfill({ json: { user_id: SESSION.user_id, role: 'ADMIN', browser_session: SESSION } })
    }
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: { browser_session: SESSION, ...SESSION, server_time: new Date().toISOString(),
      idle_expires_at: new Date(Date.now() + 900_000).toISOString(), absolute_expires_at: new Date(Date.now() + 3_600_000).toISOString(), warning_seconds: 120 } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  await page.goto('/auth/admin/login')
  await page.getByLabel('Email (Required)').fill('synthetic-admin@example.com')
  await page.getByLabel('Password (Required)').fill('synthetic-password-only')
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  const code = page.getByLabel('Sign-in code')
  await expect(code).toBeVisible()
  await code.fill('654321')
  const wrong = page.waitForResponse(response => response.url().endsWith('/admin/mfa/verify'))
  await page.getByRole('button', { name: 'Confirm and sign in' }).click()
  await wrong
  await expect(page.getByRole('alert').filter({ hasText: /code/i })).toBeVisible()
  await expect(code).toHaveValue('')
  await code.fill('123456')
  await page.getByRole('button', { name: 'Confirm and sign in' }).click()
  await expect(page).toHaveURL(/\/admin\/dashboard$/)
  expect(posted.filter(path => path.endsWith('/admin/mfa/verify'))).toHaveLength(2)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('qarevo:admin:identity') || 'null')?.session_id)).toBe(SESSION.session_id)
})

test('a returning patient who signs in with Microsoft reaches the portal', async ({ page, context }) => {
  const session = { user_id: 'synthetic-patient-user', role: 'PATIENT', session_id: 'synthetic-patient-session', provider_id: null }
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path === '/api/v1/auth/social/microsoft/finish') return route.fulfill({ json: { role: 'PATIENT', browser_session: session } })
    if (path.endsWith('/onboarding')) return route.fulfill({ json: { complete: true, next_step: null } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: { browser_session: session, ...session, server_time: new Date().toISOString(),
      idle_expires_at: new Date(Date.now() + 900_000).toISOString(), absolute_expires_at: new Date(Date.now() + 3_600_000).toISOString(), warning_seconds: 120 } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  await context.addInitScript(() => sessionStorage.setItem('qarevo.social.transaction', JSON.stringify({
    verifier: 'v'.repeat(43), state: 'synthetic-state', provider: 'microsoft', portal: 'PATIENT', linking: false, intended: null, expires: Date.now() + 300_000 })))
  await page.goto('/auth/social/callback?code=synthetic-code&state=synthetic-state')
  await expect(page).toHaveURL(/\/patient\/dashboard$/)
})
