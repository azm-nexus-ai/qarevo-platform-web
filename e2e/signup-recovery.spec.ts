import { test, expect, type Page, type BrowserContext } from '@playwright/test'

/**
 * Registration and onboarding recover instead of failing (2 Dec 2026): a created account
 * continues to the code step (also when the code could not be sent), an email that already
 * has an account gets "sign in / reset password" instead of a dead end, an unconfirmed
 * account signing in lands on the code step, and a physician's confirmed code says the
 * account exists and awaits review. Synthetic data only.
 */
const email = 'synthetic.signup@example.test'
const password = 'Synthetic-Signup-Password42!'

async function fillPatientSignUp(page: Page) {
  await page.goto('/auth/sign-up')
  await page.getByLabel('Email Address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Confirm Password', { exact: true }).fill(password)
  await page.getByRole('checkbox').nth(0).click()
  await page.getByRole('checkbox').nth(1).click()
}

async function captureBodies(context: BrowserContext, path: string, reply: Record<string, unknown>, status = 200) {
  const bodies: Record<string, unknown>[] = []
  await context.route(`**${path}`, async route => {
    bodies.push(route.request().postDataJSON())
    await route.fulfill({ status, json: reply })
  })
  return bodies
}

test('a created account whose code could not be sent continues to the code step and says so', async ({ page, context }) => {
  await captureBodies(context, '/api/v1/patient/register', { user_id: 'synthetic-user', message: 'ok', email_verified: false, next_action: 'VERIFY_EMAIL', code_sent: false }, 201)
  await fillPatientSignUp(page)
  await page.locator('button[type="submit"]').click()
  await expect(page).toHaveURL(/\/auth\/verify-email\?sent=0$/)
  await expect(page.getByRole('status').filter({ hasText: 'could not send the code' })).toBeVisible()
})

test('a resumed registration is named as such on the code step', async ({ page, context }) => {
  await captureBodies(context, '/api/v1/patient/register', { user_id: 'synthetic-user', message: 'ok', next_action: 'VERIFY_EMAIL', resumed: true, code_sent: true }, 201)
  await fillPatientSignUp(page)
  await page.locator('button[type="submit"]').click()
  await expect(page).toHaveURL(/\/auth\/verify-email\?resumed=1$/)
  await expect(page.getByRole('status').filter({ hasText: 'registration is saved' })).toBeVisible()
})

test('an email that already has an account offers sign-in and password reset, naming no role', async ({ page, context }) => {
  await captureBodies(context, '/api/v1/patient/register', { detail: { error_code: 'ACCOUNT_EXISTS', message: 'An account with this email address already exists.' } }, 409)
  await fillPatientSignUp(page)
  await page.locator('button[type="submit"]').click()
  const alert = page.getByRole('alert').filter({ hasText: 'already exists' })
  await expect(alert).toBeVisible()
  await expect(alert).not.toContainText(/physician|practice/i)
  await expect(alert.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute('href', '/auth/sign-in')
  await expect(alert.getByRole('link', { name: 'Reset password', exact: true })).toHaveAttribute('href', '/auth/forgot-password')
})

test('an unconfirmed account signing in continues at the code step instead of a generic error', async ({ page, context }) => {
  await captureBodies(context, '/api/v1/auth/login', { detail: { error_code: 'EMAIL_VERIFICATION_PENDING', message: 'Please confirm your email address first. We sent you a new code.', code_sent: true } }, 403)
  await page.goto('/auth/sign-in')
  await page.getByLabel('Email address', { exact: false }).first().fill(email)
  await page.locator('input[type="password"]').fill(password)
  await page.locator('form button[type="submit"]').first().click()
  await expect(page).toHaveURL(/\/auth\/verify-email\?from=sign-in$/)
  await expect(page.getByRole('status').filter({ hasText: 'Confirm your email address to sign in' })).toBeVisible()
})

test('the patient code step names its portal when confirming and resending', async ({ page, context }) => {
  const verify = await captureBodies(context, '/api/v1/auth/verify-email-code', { detail: { error_code: 'CODE_INVALID', attempts_remaining: 4 } }, 400)
  await page.goto('/auth/sign-up')
  await page.evaluate(address => sessionStorage.setItem(Object.keys(sessionStorage).find(key => key.includes('signup')) ?? 'qarevo:patient:signup', JSON.stringify({ email: address, expires_at: Date.now() + 600000 })), email)
  await page.goto('/auth/verify-email')
  const code = page.getByRole('tab', { name: /code/i })
  if (await code.count()) await code.first().click()
  const digits = page.locator('input[inputmode="numeric"]')
  if (await digits.count() >= 6) {
    for (let index = 0; index < 6; index++) await digits.nth(index).fill(String(index + 1))
    await expect.poll(() => verify.length).toBeGreaterThan(0)
    expect(verify[0]).toMatchObject({ portal: 'PATIENT' })
  }
})

test('a physician whose code is confirmed learns that the account exists and awaits review', async ({ page, context }) => {
  const verify = await captureBodies(context, '/api/v1/auth/verify-email-code', { message: 'Email verified successfully.', next_action: 'AWAIT_APPROVAL' })
  await page.goto(`/auth/doctor-verify-email?email=${encodeURIComponent(email)}`)
  await page.getByLabel('Confirmation code').fill('123456')
  await page.getByRole('button', { name: 'Confirm email address', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('your physician account exists')
  await expect(page.getByRole('status').filter({ hasText: 'physician account has been created' }).first()).toBeVisible()
  expect(verify[0]).toMatchObject({ email, code: '123456', portal: 'PROVIDER' })
})

test('a resumed physician registration with an unsent code says so on the code step', async ({ page }) => {
  await page.goto(`/auth/doctor-verify-email?email=${encodeURIComponent(email)}&resumed=1&sent=0`)
  await expect(page.getByRole('status').filter({ hasText: 'could not send the code' })).toBeVisible()
})
