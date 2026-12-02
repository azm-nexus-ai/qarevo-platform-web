import { test, expect, type BrowserContext, type Page } from '@playwright/test'

/**
 * Physician registration in three steps (account, contact, practice and consent): each step
 * checks only its own fields, going back keeps what was typed, the last step summarises the
 * details with links back, and a refusal from the API lands on the step that holds it.
 * Synthetic data only.
 */
const email = 'synthetic.physician@example.test'
const password = 'Synthetic-Physician-Pass42!'

async function mockRegistration(context: BrowserContext, reply: { status: number; json: Record<string, unknown> }) {
  const bodies: Record<string, unknown>[] = []
  await context.route('**/api/v1/browser-csrf', route => route.fulfill({ json: { csrf_token: 'synthetic-csrf' } }))
  await context.route('**/api/v1/doctor/username-availability**', route => route.fulfill({ json: { valid: true, available: true } }))
  await context.route('**/api/v1/doctor/register', async route => { bodies.push(route.request().postDataJSON()); await route.fulfill(reply) })
  return bodies
}

const progressStep = (page: Page) => page.getByRole('list', { name: 'Registration progress' }).locator('[aria-current="step"]')

async function fillAccount(page: Page) {
  await page.getByLabel(/^First Name/).fill('Synthetic')
  await page.getByLabel(/^Last Name/).fill('Physician')
  await page.getByRole('textbox', { name: /^Email Address/ }).fill(email)
  await page.getByLabel('Password (Required)', { exact: true }).fill(password)
}

async function fillContact(page: Page) {
  await page.getByRole('textbox', { name: /^Phone Number/ }).fill('15112345678')
  await page.getByLabel(/^Date of Birth/).fill('1980-05-01')
  await page.getByLabel(/^Gender/).selectOption('Female')
}

test('each step checks its own fields, keeps values when going back and sends the whole registration once', async ({ page, context }) => {
  const bodies = await mockRegistration(context, { status: 201, json: { user_id: 'synthetic-user', message: 'ok', email_verified: false, next_action: 'VERIFY_EMAIL', code_sent: true } })
  await page.goto('/auth/doctor-register')
  await expect(page.getByRole('heading', { name: 'Your account', level: 2 })).toBeVisible()
  await expect(progressStep(page)).toContainText('Account')
  // The later steps are not shown (and not in the accessibility tree) yet.
  await expect(page.getByRole('textbox', { name: /^Phone Number/ })).toBeHidden()

  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText('First name is required.', { exact: true })).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: 'Please correct the highlighted fields' })).toBeVisible()
  await expect(page.getByLabel(/^First Name/)).toBeFocused()
  // Nothing from the later steps is complained about yet.
  await expect(page.getByText('Acknowledge the development test conditions before continuing.', { exact: true })).toHaveCount(0)

  await fillAccount(page)
  await page.getByRole('button', { name: 'Continue' }).click()
  const contact = page.getByRole('heading', { name: 'Contact and personal details', level: 2 })
  await expect(contact).toBeFocused()
  await expect(page.getByText('Step 2 of 3')).toBeVisible()
  await expect(progressStep(page)).toContainText('Contact')
  await expect(page.getByRole('alert').filter({ hasText: 'Please correct the highlighted fields' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Your account', level: 2 })).toBeFocused()
  await expect(page.getByRole('textbox', { name: /^Email Address/ })).toHaveValue(email)
  await expect(page.getByLabel('Password (Required)', { exact: true })).toHaveValue(password)
  // Enter continues, like the button.
  await page.getByLabel(/^Last Name/).press('Enter')
  await expect(contact).toBeFocused()

  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText('Enter 4–14 digits without spaces or the country code.', { exact: true }).first()).toBeVisible()
  await fillContact(page)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'Practice and confirmation', level: 2 })).toBeFocused()

  const summary = page.getByRole('region', { name: 'Check your details' })
  await expect(summary).toContainText('Synthetic Physician')
  await expect(summary).toContainText(email)
  await expect(summary).toContainText('+49 15112345678')
  await summary.getByRole('button', { name: 'Change Phone Number' }).click()
  await expect(contact).toBeFocused()
  await page.getByRole('textbox', { name: /^Phone Number/ }).fill('15187654321')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(summary).toContainText('+49 15187654321')

  await page.getByRole('button', { name: 'Create Physician Account' }).click()
  await expect(page.getByText('Acknowledge the development test conditions before continuing.', { exact: true })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: /synthetic information only/ })).toBeFocused()
  expect(bodies).toHaveLength(0)

  await page.getByLabel(/^Medical Specialty/).selectOption('CARDIOLOGY')
  await page.getByRole('checkbox', { name: /synthetic information only/ }).check()
  await page.getByRole('button', { name: 'Create Physician Account' }).click()
  await expect(page).toHaveURL(/\/auth\/doctor-verify-email\?email=synthetic\.physician%40example\.test$/)
  expect(bodies).toHaveLength(1)
  expect(bodies[0]).toMatchObject({ first_name: 'Synthetic', last_name: 'Physician', email, password, phone: '15187654321', country_code: '+49',
    date_of_birth: '1980-05-01', gender: 'Female', specialty: 'CARDIOLOGY', is_independent: false, consents: { terms_privacy: true, telehealth: true, marketing: false } })
})

test('an email that already has an account brings the person back to the first step with sign-in help', async ({ page, context }) => {
  await mockRegistration(context, { status: 409, json: { detail: { error_code: 'ACCOUNT_EXISTS', message: 'Email already registered' } } })
  await page.goto('/auth/doctor-register')
  await fillAccount(page)
  await page.getByRole('button', { name: 'Continue' }).click()
  await fillContact(page)
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('checkbox', { name: /synthetic information only/ }).check()
  await page.getByRole('button', { name: 'Create Physician Account' }).click()

  await expect(page.getByRole('heading', { name: 'Your account', level: 2 })).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: 'An account with this email address already exists.' })).toBeVisible()
  await expect(page.getByText('This email is already registered. Please sign in or use a different email address.', { exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: /^Email Address/ })).toBeFocused()
  // The same address is still refused here; a different one may continue.
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'Your account', level: 2 })).toBeVisible()
  await page.getByRole('textbox', { name: /^Email Address/ }).fill('synthetic.other@example.test')
  await expect(page.getByText('This email is already registered. Please sign in or use a different email address.', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('heading', { name: 'Contact and personal details', level: 2 })).toBeFocused()
})

test('the steps read in German and fit a 320px phone', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await mockRegistration(context, { status: 500, json: { detail: 'unused' } })
  await page.setViewportSize({ width: 320, height: 760 })
  await page.goto('/auth/doctor-register')
  await expect(page.getByText('Schritt 1 von 3')).toBeVisible()
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
  expect(await fits()).toBe(true)
  await page.getByLabel(/^Vorname/).fill('Synthetic')
  await page.getByLabel(/^Nachname/).fill('Physician')
  await page.getByRole('textbox', { name: /^E-Mail-Adresse/ }).fill(email)
  await page.getByLabel('Passwort (Pflichtfeld)', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Weiter' }).click()
  await expect(page.getByText('Schritt 2 von 3')).toBeVisible()
  expect(await fits()).toBe(true)
  await page.getByRole('textbox', { name: /^Telefonnummer/ }).fill('15112345678')
  await page.getByLabel(/^Geburtsdatum/).fill('1980-05-01')
  await page.getByLabel(/^Geschlecht/).selectOption('Female')
  await page.getByRole('button', { name: 'Weiter' }).click()
  await expect(page.getByText('Schritt 3 von 3')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ärztliches Konto anlegen' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Zurück', exact: true })).toBeVisible()
  expect(await fits()).toBe(true)
})
