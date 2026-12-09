import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { test, expect, type BrowserContext, type Page } from '@playwright/test'

/** Moving between the day's patients and the workspace shortcuts. Synthetic data only. */
const ids = { first: '11111111-1111-4111-8111-111111111111', second: '22222222-2222-4222-8222-222222222222', third: '33333333-3333-4333-8333-333333333333' }
const names = { first: 'Synthetic Early', second: 'Synthetic Middle', third: 'Synthetic Late' }
const times = { first: '2030-07-10T07:00:00+00:00', second: '2030-07-10T08:00:00+00:00', third: '2030-07-10T09:00:00+00:00' }
type Key = keyof typeof ids
const order: Key[] = ['first', 'second', 'third']
const brief = (key: Key, waiting = false) => ({ consultation_id: ids[key], patient_name: names[key], scheduled_time: times[key], status: 'SCHEDULED',
  queue_state: waiting ? 'WAITING' : 'UPCOMING', waiting_duration_minutes: waiting ? 12 : null })

async function prepare(context: BrowserContext, options: { failQueue?: boolean, recordReady?: Promise<void> } = {}) {
  const identity = await seedPortalSession(context, 'doctor', { user_id: 'synthetic-clinician' })
  const state = { saves: [] as Record<string, unknown>[], queueReads: 0, failQueue: options.failQueue ?? false }
  await context.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname, method = route.request().method()
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ headers, json: testSessionTiming(identity) })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ headers, json: { full_name: 'Synthetic Clinician', specialty: 'General Medicine' } })
    const key = order.find(name => path.includes(ids[name]))
    if (key && path.endsWith('/queue')) {
      state.queueReads++
      if (state.failQueue) return route.fulfill({ headers, status: 503, json: { detail: 'Synthetic queue unavailable' } })
      const index = order.indexOf(key)
      return route.fulfill({ headers, json: { consultation_id: ids[key], day: '2030-07-10', timezone: 'Europe/Berlin', position: index + 1, total: 3,
        previous: index > 0 ? brief(order[index - 1]) : null, next: index < 2 ? brief(order[index + 1], order[index + 1] === 'third') : null,
        next_waiting: key === 'third' ? null : brief('third', true), waiting_count: 1 } })
    }
    if (key && path.endsWith(`/workspace/${ids[key]}`)) return route.fulfill({ headers, json: { consultation: { consultation_id: ids[key], episode_id: null, patient_name: names[key], status: 'STARTED',
      patient_id: 'synthetic-patient', scheduled_time: times[key], started_at: times[key], ended_at: null, consultation_modality: 'VIDEO', appointment_id: null, video_session_id: null }, can_join_video: true } })
    if (key && path.endsWith('/clinical-record')) {
      if (method === 'PUT') {
        const body = route.request().postDataJSON(); state.saves.push(body)
        return route.fulfill({ headers, json: { ...body, id: '44444444-4444-4444-8444-444444444444', episode_id: '55555555-5555-4555-8555-555555555555', revision: 1, version: state.saves.length,
          authored_by: 'synthetic-clinician', approved_by: null, published_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() } })
      }
      if (options.recordReady) await options.recordReady
      return route.fulfill({ headers, json: { draft: null, published: null } })
    }
    return route.fulfill({ headers, status: 404, json: { detail: 'No synthetic record' } })
  })
  return state
}

const navigator = (page: Page) => page.getByRole('navigation', { name: /Patient \d of 3 today|Today's patients/ })

test('the physician moves to the next, previous and longest-waiting patient with buttons and keys', async ({ page, context }) => {
  await prepare(context)
  await page.goto(`/doctor/workspace/${ids.second}`)
  await expect(navigator(page).getByRole('heading', { name: 'Patient 2 of 3 today' })).toBeVisible()
  await expect(navigator(page)).toContainText('1 patient in the waiting room')
  await expect(navigator(page).getByRole('button', { name: /^Previous patient: Synthetic Early · 09:00/ })).toBeEnabled()
  await expect(navigator(page).getByRole('button', { name: 'Waiting longest: Synthetic Late, 12 minutes in the waiting room' })).toBeVisible()
  await navigator(page).getByRole('button', { name: /^Next patient: Synthetic Late/ }).click()
  await expect(page).toHaveURL(new RegExp(`/doctor/workspace/${ids.third}$`))
  await expect(navigator(page).getByRole('heading', { name: 'Patient 3 of 3 today' })).toBeVisible()
  await expect(navigator(page).getByRole('button', { name: 'Next patient' })).toBeDisabled()
  await page.locator('body').press('p')
  await expect(page).toHaveURL(new RegExp(`/doctor/workspace/${ids.second}$`))
  await expect(navigator(page).getByRole('heading', { name: 'Patient 2 of 3 today' })).toBeVisible()
  await page.locator('body').press('w')
  await expect(page).toHaveURL(new RegExp(`/doctor/workspace/${ids.third}$`))
  await page.locator('body').press('d')
  await expect(page.locator('#record-language')).toBeFocused()
})

test('pressing D right after moving to the next patient, while that patient still loads, focuses the documentation', async ({ page, context }) => {
  await prepare(context)
  let release = () => {}
  const loaded = new Promise<void>(resolve => { release = resolve })
  await context.route(`**/api/v1/doctor/workspace/${ids.third}`, async route => { await loaded; return route.fallback() })
  await page.goto(`/doctor/workspace/${ids.second}`)
  await expect(navigator(page).getByRole('heading', { name: 'Patient 2 of 3 today' })).toBeVisible()
  await page.locator('body').press('w')
  await expect(page).toHaveURL(new RegExp(`/doctor/workspace/${ids.third}$`))
  // The patient's details are still loading; the navigator is already there and takes the key.
  await expect(page.getByText('Loading consultation details…')).toBeVisible()
  await expect(navigator(page).getByRole('heading', { name: 'Patient 3 of 3 today' })).toBeVisible()
  await page.locator('body').press('d')
  release()
  await expect(page.locator('#record-language')).toBeFocused()
})

test('pressing D while the documentation is still loading focuses it once it appears', async ({ page, context }) => {
  let release = () => {}
  await prepare(context, { recordReady: new Promise<void>(resolve => { release = resolve }) })
  await page.goto(`/doctor/workspace/${ids.second}`)
  await expect(navigator(page).getByRole('heading', { name: 'Patient 2 of 3 today' })).toBeVisible()
  await expect(page.locator('#record-language')).toHaveCount(0)
  await page.locator('body').press('d')
  release()
  await expect(page.locator('#record-language')).toBeFocused()
})

test('typing in the documentation never triggers shortcuts; Ctrl+S saves the draft and leaving still asks', async ({ page, context }) => {
  const state = await prepare(context)
  await page.goto(`/doctor/workspace/${ids.second}`)
  await expect(navigator(page).getByRole('heading', { name: 'Patient 2 of 3 today' })).toBeVisible()
  const history = page.locator('#record-history')
  await history.fill('Synthetic history')
  await history.press('n'); await history.press('p')
  await expect(history).toHaveValue('Synthetic historynp')
  await expect(page).toHaveURL(new RegExp(`/doctor/workspace/${ids.second}$`))
  await history.press('ControlOrMeta+s')
  await expect.poll(() => state.saves.length).toBe(1)
  expect(state.saves[0]).toMatchObject({ history: 'Synthetic historynp', consultation_id: ids.second })
  await expect(page.getByText(/^Draft saved at /).first()).toBeVisible()
  await history.fill('Synthetic history, changed again')
  await history.evaluate(element => (element as HTMLElement).blur())
  await page.locator('body').press('n')
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/doctor/workspace/${ids.second}$`))
})

test('the shortcut list opens with ? and single-key shortcuts can be switched off on the device', async ({ page, context }) => {
  await prepare(context)
  await page.goto(`/doctor/workspace/${ids.second}`)
  await expect(navigator(page).getByRole('heading', { name: 'Patient 2 of 3 today' })).toBeVisible()
  await page.locator('body').press('Shift+?')
  const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(help).toBeVisible()
  await expect(help).toContainText('Next patient today')
  await help.getByLabel(/Use single-key shortcuts on this device/).uncheck()
  await help.getByRole('button', { name: 'Close' }).click()
  await page.locator('body').press('n')
  await page.waitForTimeout(300)
  await expect(page).toHaveURL(new RegExp(`/doctor/workspace/${ids.second}$`))
  await page.reload()
  await expect(navigator(page).getByRole('heading', { name: 'Patient 2 of 3 today' })).toBeVisible()
  await page.locator('body').press('n')
  await page.waitForTimeout(300)
  await expect(page).toHaveURL(new RegExp(`/doctor/workspace/${ids.second}$`))
  await navigator(page).getByRole('button', { name: 'Keyboard shortcuts' }).click()
  await expect(help.getByLabel(/Use single-key shortcuts on this device/)).not.toBeChecked()
})

test('an unavailable queue says so and can be retried without blocking the consultation', async ({ page, context }) => {
  const state = await prepare(context, { failQueue: true })
  await page.goto(`/doctor/workspace/${ids.second}`)
  await expect(page.getByText("The day's queue could not be loaded.")).toBeVisible()
  await expect(page.locator('#record-history')).toBeVisible()
  state.failQueue = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(navigator(page).getByRole('heading', { name: 'Patient 2 of 3 today' })).toBeVisible()
})
