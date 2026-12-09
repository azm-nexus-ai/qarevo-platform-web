import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

/** Alerts the page raised itself; Next.js keeps an empty route announcer with the same role. */
const alerts = (page: Page) => page.locator('[role="alert"]:not(#__next-route-announcer__)')

const ID = 'dddddddd-4444-4444-8444-444444444444'
const PAGE = `/doctor/appointments/${ID}`
const FUTURE = '2030-07-10T08:00:00Z'

type State = {
  appointment: Record<string, unknown>
  updates: Record<string, unknown>[]
  refuse: { status: number; code: string; message: string } | null
  failLoads: number
}

/** A synthetic clinician appointment; status changes are answered the way the API answers them. */
async function clinicianAppointment(context: BrowserContext, overrides: Record<string, unknown> = {}): Promise<State> {
  const identity = await seedPortalSession(context, 'doctor', { user_id: 'synthetic-clinician' })
  const state: State = {
    appointment: {
      appointment_id: ID, patient_id: 'synthetic-patient', patient_name: 'Synthetic Patient', status: 'BOOKED',
      start_at: FUTURE, end_at: '2030-07-10T08:30:00Z', created_at: '2030-07-09T08:00:00Z',
      consultation_id: null, consultation_status: null, episode_id: null, consultation_modality: 'video',
      cancellation_reason: null, cancelled_at: null, ...overrides,
    },
    updates: [], refuse: null, failLoads: 0,
  }
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ json: { full_name: 'Synthetic Clinician', specialty: 'General practice' } })
    if (path === `/api/v1/doctor/appointments/${ID}` && request.method() === 'GET') {
      if (state.failLoads > 0) { state.failLoads--; return route.fulfill({ status: 503, json: { detail: 'Synthetic appointment service unavailable.' } }) }
      return route.fulfill({ json: state.appointment })
    }
    if (path === `/api/v1/doctor/appointments/${ID}/status` && request.method() === 'PUT') {
      const body = request.postDataJSON() as Record<string, unknown>
      state.updates.push(body)
      if (state.refuse) return route.fulfill({ status: state.refuse.status, json: { detail: { error_code: state.refuse.code, message: state.refuse.message } } })
      state.appointment = body.status === 'CANCELLED'
        ? { ...state.appointment, status: 'CANCELLED', cancellation_reason: body.reason, cancelled_at: '2030-07-09T09:00:00Z' }
        : { ...state.appointment, status: 'NO_SHOW' }
      return route.fulfill({ json: state.appointment })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  return state
}

test('cancelling asks for a reason first and then shows the cancelled appointment', async ({ page, context }) => {
  const state = await clinicianAppointment(context)
  await page.goto(PAGE)
  const actions = page.getByRole('region', { name: 'Change this appointment' })
  await expect(actions.getByText('You can record a no-show from', { exact: false })).toBeVisible()
  await expect(actions.getByRole('button', { name: 'Record no-show' })).toHaveCount(0)
  await expect(page.getByRole('combobox')).toHaveCount(0)
  await expect(page.getByRole('main').getByText('Video consultation', { exact: true })).toBeVisible()

  await actions.getByRole('button', { name: 'Cancel appointment', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Cancel this appointment?' })
  await expect(dialog).toContainText('The appointment with Synthetic Patient on')
  // The dialog opens on the reason it needs; nothing is sent until it is confirmed.
  const reason = dialog.getByRole('textbox', { name: 'Reason for the cancellation' })
  await expect(reason).toBeFocused()
  await expectNoSeriousA11yIssues(page)

  await dialog.getByRole('button', { name: 'Cancel appointment', exact: true }).click()
  await expect(reason).toBeFocused()
  await expect(reason).toHaveAttribute('aria-invalid', 'true')
  await expect(dialog.getByText('Enter a reason for the cancellation.', { exact: true })).toBeVisible()
  expect(state.updates).toEqual([])

  await reason.fill('  Clinician   unavailable ')
  await dialog.getByRole('button', { name: 'Cancel appointment', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(state.updates).toEqual([{ status: 'CANCELLED', reason: 'Clinician unavailable' }])
  await expect(page.getByRole('status').filter({ hasText: 'The appointment is cancelled and the patient has been notified.' })).toBeVisible()
  await expect(actions.getByText('Status: Cancelled. This appointment can no longer be changed here.', { exact: true })).toBeVisible()
  await expect(actions.getByRole('button')).toHaveCount(0)
  await expect(page.getByText('Clinician unavailable', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Change this appointment' })).toBeFocused()
})

test('a no-show is recorded only after confirming, and a refusal keeps the dialog open with the reason', async ({ page, context }) => {
  const state = await clinicianAppointment(context, { start_at: new Date(Date.now() - 20 * 60_000).toISOString(), end_at: new Date(Date.now() + 10 * 60_000).toISOString() })
  state.refuse = { status: 409, code: 'PATIENT_JOINED_VIDEO', message: 'The patient joined the video room, so this appointment cannot be recorded as a no-show.' }
  await page.goto(PAGE)
  const actions = page.getByRole('region', { name: 'Change this appointment' })
  await actions.getByRole('button', { name: 'Record no-show' }).click()
  const dialog = page.getByRole('dialog', { name: 'Record that Synthetic Patient did not attend?' })
  await expect(dialog).toContainText('It cannot be undone here.')
  expect(state.updates).toEqual([])

  await dialog.getByRole('button', { name: 'Record no-show' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('The patient joined the video room, so this appointment cannot be recorded as a no-show.')
  expect(state.updates).toEqual([{ status: 'NO_SHOW' }])

  state.refuse = null
  await dialog.getByRole('button', { name: 'Record no-show' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'The no-show is recorded.' })).toBeVisible()
  await expect(actions.getByText('Status: No show. This appointment can no longer be changed here.', { exact: true })).toBeVisible()
})

test('Escape closes the dialog without changing the appointment', async ({ page, context }) => {
  const state = await clinicianAppointment(context)
  await page.goto(PAGE)
  const open = page.getByRole('region', { name: 'Change this appointment' }).getByRole('button', { name: 'Cancel appointment', exact: true })
  await open.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(open).toBeFocused()
  expect(state.updates).toEqual([])
})

test('a completed appointment offers no changes', async ({ page, context }) => {
  await clinicianAppointment(context, { status: 'COMPLETED', consultation_id: 'cccccccc-3333-4333-8333-333333333333', consultation_status: 'COMPLETED' })
  await page.goto(PAGE)
  const actions = page.getByRole('region', { name: 'Change this appointment' })
  await expect(actions.getByText('Status: Completed. This appointment can no longer be changed here.', { exact: true })).toBeVisible()
  await expect(actions.getByRole('button')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Go to Consultation' })).toBeVisible()
})

test('a failed load explains itself and recovers on retry', async ({ page, context }) => {
  const state = await clinicianAppointment(context)
  state.failLoads = 1
  await page.goto(PAGE)
  const failure = alerts(page)
  await expect(failure.getByRole('heading', { name: 'The appointment could not be loaded' })).toBeVisible()
  await expect(failure).toContainText('Synthetic appointment service unavailable.')
  await failure.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Patient Information' })).toBeVisible()
  await expect(alerts(page)).toHaveCount(0)
})

test.describe('in German', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  })

  test('the actions, dates and refusals read in German at 320 px in dark mode', async ({ page, context }) => {
    await presetTheme(context, 'dark')
    const state = await clinicianAppointment(context)
    state.refuse = { status: 409, code: 'APPOINTMENT_NOT_CHANGEABLE', message: 'A consultation with an existing video session cannot be changed' }
    await page.setViewportSize({ width: 320, height: 900 })
    await page.goto(PAGE)
    const actions = page.getByRole('region', { name: 'Termin ändern' })
    await expect(page.getByText('10.07.2030', { exact: false }).first()).toBeVisible()
    await expect(page.getByText('Gebucht', { exact: true })).toBeVisible()
    await expect(page.getByRole('main').getByText('Videosprechstunde', { exact: true })).toBeVisible()
    await expect(actions.getByText('Ein Nichterscheinen können Sie ab', { exact: false })).toBeVisible()
    await actions.getByRole('button', { name: 'Termin absagen' }).click()
    const dialog = page.getByRole('dialog', { name: 'Diesen Termin absagen?' })
    await dialog.getByRole('textbox', { name: 'Grund der Absage' }).fill('Synthetischer Grund')
    await dialog.getByRole('button', { name: 'Termin absagen' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('Dieser Termin kann nicht mehr geändert werden: Er ist nicht mehr geplant oder die Sprechstunde hat bereits begonnen.')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await expectNoSeriousA11yIssues(page, 'dark')
  })
})

for (const width of [1101, 1280, 1366]) {
  test(`the portal bar keeps its title inside at ${width} px`, async ({ page, context }) => {
    await clinicianAppointment(context)
    await page.setViewportSize({ width, height: 800 })
    await page.goto(PAGE)
    const bar = page.getByRole('banner', { name: 'Doctor main navigation' })
    await expect(bar.getByRole('heading', { name: 'Welcome, Synthetic Clinician' })).toBeVisible()
    const outside = await bar.evaluate(element => {
      const box = element.getBoundingClientRect()
      return [...element.querySelectorAll('.portal-navbar-title > *')].filter(child => {
        const rect = child.getBoundingClientRect()
        return rect.height > 0 && (rect.bottom > box.bottom + 0.5 || rect.top < box.top - 0.5)
      }).length
    })
    expect(outside).toBe(0)
  })
}
