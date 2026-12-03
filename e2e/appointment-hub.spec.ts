import { expect, test, type BrowserContext } from '@playwright/test'
import fs from 'node:fs'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

const ID = 'cccccccc-3333-4333-8333-333333333333', CONSULTATION = 'dddddddd-4444-4444-8444-444444444444'

async function showAppointment(context: BrowserContext, start: Date, minutes = 30, status = 'BOOKED') {
  const identity = await seedPortalSession(context, 'patient')
  const end = new Date(start.getTime() + minutes * 60_000)
  const state = { status, cancellations: [] as unknown[], refuseNextCancel: false }
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === `/api/v1/patient/appointments/${ID}`) return route.fulfill({ json: { id: ID, consultation_id: CONSULTATION, provider_id: 'p1', provider_name: 'Dr. Synthetic Doctor', specialty: 'Allgemeinmedizin', start_at: start.toISOString(), end_at: end.toISOString(), time_zone: 'Europe/Berlin', status: state.status } })
    if (path === `/api/v1/appointments/${ID}/cancel` && route.request().method() === 'POST') {
      state.cancellations.push(route.request().postDataJSON())
      if (state.refuseNextCancel) { state.refuseNextCancel = false; return route.fulfill({ status: 400, json: { detail: 'A consultation that has started or ended cannot be changed' } }) }
      state.status = 'CANCELLED'
      return route.fulfill({ json: { status: 'cancelled', appointment_id: ID } })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  return state
}
const berlin = (value: Date) => value.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })
const ROOM = `/patient/video-consultation/waiting-room?consultationId=${CONSULTATION}`

test('the appointment page prepares the visit, states when the room opens and exports a calendar file', async ({ page, context }) => {
  const start = new Date(Date.now() + 2 * 86_400_000)
  await showAppointment(context, start)
  await page.goto(`/patient/appointment-details?appointmentId=${ID}`)
  await expect(page.getByText('starts in 2 days', { exact: false })).toBeVisible()
  const steps = page.getByRole('list').filter({ hasText: 'Check your camera and microphone' })
  await expect(steps.getByRole('listitem')).toHaveCount(4)
  // Before the joining window there is no room to open, only the time it opens.
  const opens = berlin(new Date(start.getTime() - 15 * 60_000))
  await expect(steps.getByText(`Opens at ${opens}`, { exact: true })).toBeVisible()
  await expect(steps.getByText(`The room opens at ${opens}, 15 minutes before the start.`, { exact: false })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open video room' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Join now' })).toHaveCount(0)
  await expect(steps.getByRole('link', { name: 'Help with joining' })).toHaveAttribute('href', `/support?q=${encodeURIComponent('I cannot join my consultation')}`)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Add to calendar', exact: true }).click()
  const file = fs.readFileSync(await (await download).path(), 'utf8')
  expect(file).toContain('BEGIN:VEVENT')
  expect(file).toContain(`UID:${ID}@qarevohealth.com`)
  expect(file.replace(/\r\n /g, '')).toContain('SUMMARY:Video consultation: Dr. Synthetic Doctor')
})

test('inside the joining window the room is offered at the top and in the steps', async ({ page, context }) => {
  const start = new Date(Date.now() + 5 * 60_000)
  await showAppointment(context, start)
  await page.goto(`/patient/appointment-details?appointmentId=${ID}`)
  await expect(page.getByText('Your video room is open.')).toBeVisible()
  await expect(page.getByText(`You can join until ${berlin(new Date(start.getTime() + 60 * 60_000))}.`)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Join now' })).toHaveAttribute('href', ROOM)
  await expect(page.getByRole('link', { name: 'Open video room' })).toHaveAttribute('href', ROOM)
})

test('after the joining window the room is closed and the page says what to do', async ({ page, context }) => {
  const start = new Date(Date.now() - 3 * 3_600_000)
  await showAppointment(context, start)
  await page.goto(`/patient/appointment-details?appointmentId=${ID}`)
  await expect(page.getByText(`The joining window ended at ${berlin(new Date(start.getTime() + 60 * 60_000))}.`, { exact: false })).toBeVisible()
  await expect(page.getByText('Closed', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open video room' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Join now' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Reschedule appointment' })).toBeVisible()
})

async function showDashboard(context: BrowserContext, start: Date) {
  const identity = await seedPortalSession(context, 'patient')
  const end = new Date(start.getTime() + 30 * 60_000)
  const cards = [
    { label: 'Upcoming Appointment', value: '1', sub: 'Synthetic date at 10:00', href: `/patient/appointment-details?appointmentId=${ID}`,
      appointment: { id: ID, consultation_id: CONSULTATION, start_at: start.toISOString(), end_at: end.toISOString(), time_zone: 'Europe/Berlin' } },
    { label: 'Assigned Physician', value: 'Dr. Synthetic Doctor', sub: 'Allgemeinmedizin', href: '/patient/find-doctor' },
  ]
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === '/api/v1/patient/dashboard') return route.fulfill({ json: { patient_name: 'Synthetic Patient', care_plans: [], medications: [], summary_cards: cards, ai_insights: [], notifications: [] } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
}

test('the dashboard card opens its own appointment and offers the room only while it is open', async ({ page, context }) => {
  const start = new Date(Date.now() + 2 * 86_400_000)
  await showDashboard(context, start)
  await page.goto('/patient/dashboard')
  const card = page.locator('.pd-appointment-grid')
  await expect(card.getByText(`Your video room opens at ${berlin(new Date(start.getTime() - 15 * 60_000))}.`)).toBeVisible()
  await expect(card.getByRole('button', { name: 'Join Consultation' })).toHaveCount(0)
  await card.getByRole('button', { name: 'View Details' }).click()
  await expect(page).toHaveURL(new RegExp(`/patient/appointment-details\\?appointmentId=${ID}$`))
})

test('inside the joining window the dashboard card joins that consultation', async ({ page, context }) => {
  await showDashboard(context, new Date(Date.now() + 5 * 60_000))
  await page.goto('/patient/dashboard')
  const card = page.locator('.pd-appointment-grid')
  await expect(card.getByText(/Your video room opens at/)).toHaveCount(0)
  await card.getByRole('button', { name: 'Join Consultation' }).click()
  await expect(page).toHaveURL(new RegExp(`${ROOM.replace(/[?]/g, '\\?')}$`))
})

test('after a completed visit the page lists what follows and books a follow-up with the same physician', async ({ page, context }) => {
  await showAppointment(context, new Date(Date.now() - 86_400_000), 30, 'COMPLETED')
  await page.goto(`/patient/appointment-details?appointmentId=${ID}`)
  await expect(page.getByRole('heading', { name: 'After your visit', level: 3 })).toBeVisible()
  const steps = page.getByRole('list').filter({ hasText: 'Follow-up advice' })
  await expect(steps.getByRole('listitem')).toHaveCount(5)
  await expect(steps.getByRole('link', { name: 'View care summary' })).toHaveAttribute('href', `/patient/consultation-summary?consultationId=${CONSULTATION}`)
  await expect(steps.getByRole('link', { name: 'View follow-up' })).toHaveAttribute('href', '/patient/follow-up')
  await expect(steps.getByRole('link', { name: 'Open prescriptions' })).toHaveAttribute('href', '/patient/prescription-care-plan')
  await expect(steps.getByText('Choose a new time with Dr. Synthetic Doctor.')).toBeVisible()
  await expect(steps.getByRole('link', { name: 'Book follow-up' })).toHaveAttribute('href', '/patient/consultation-booking?physicianId=p1&service=follow-up')
  // Nothing from before the visit is offered any more.
  await expect(page.getByRole('link', { name: 'Open video room' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Reschedule appointment' })).toHaveCount(0)
})

test('a cancelled appointment offers a new time with the same physician instead of a dead end', async ({ page, context }) => {
  await showAppointment(context, new Date(Date.now() + 86_400_000), 30, 'CANCELLED')
  await page.goto(`/patient/appointment-details?appointmentId=${ID}`)
  await expect(page.getByRole('heading', { name: 'Need a new appointment?', level: 3 })).toBeVisible()
  await expect(page.getByText('This appointment did not take place. You can book a new time with Dr. Synthetic Doctor.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Book a new appointment' })).toHaveAttribute('href', '/patient/consultation-booking?physicianId=p1&service=video')
  await expect(page.getByRole('heading', { name: 'After your visit' })).toHaveCount(0)
})

test('the patient cancels from the appointment page, sees a refusal in the dialog, and is then offered a new time', async ({ page, context }) => {
  const state = await showAppointment(context, new Date(Date.now() + 2 * 86_400_000))
  state.refuseNextCancel = true
  await page.goto(`/patient/appointment-details?appointmentId=${ID}`)
  await page.getByRole('button', { name: 'Cancel appointment', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Cancel appointment?' })
  await expect(dialog).toContainText('Dr. Synthetic Doctor')
  await dialog.getByLabel('Reason for cancellation — optional').fill('Synthetic reason')
  await dialog.getByRole('button', { name: 'Cancel appointment' }).click()
  // A refusal keeps the dialog open with the API's reason, and the appointment stays booked.
  await expect(dialog.getByRole('alert')).toHaveText('A consultation that has started or ended cannot be changed')
  await expect(dialog.getByLabel('Reason for cancellation — optional')).toHaveValue('Synthetic reason')
  await dialog.getByRole('button', { name: 'Cancel appointment' }).click()
  await expect(dialog).toBeHidden()
  expect(state.cancellations).toEqual([{ reason: 'Synthetic reason' }, { reason: 'Synthetic reason' }])
  await expect(page.getByRole('status').filter({ hasText: 'Your appointment is cancelled.' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Book a new appointment' })).toHaveAttribute('href', '/patient/consultation-booking?physicianId=p1&service=video')
  await expect(page.getByRole('button', { name: 'Cancel appointment', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Reschedule appointment' })).toHaveCount(0)
})

test('keeping the appointment closes the dialog without cancelling', async ({ page, context }) => {
  const state = await showAppointment(context, new Date(Date.now() + 86_400_000))
  await page.goto(`/patient/appointment-details?appointmentId=${ID}`)
  await page.getByRole('button', { name: 'Cancel appointment', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Cancel appointment?' })
  await dialog.getByRole('button', { name: 'Keep appointment' }).click()
  await expect(dialog).toBeHidden()
  expect(state.cancellations).toEqual([])
  await expect(page.getByRole('button', { name: 'Cancel appointment', exact: true })).toBeFocused()
})

test('once the room has closed the appointment can no longer be cancelled', async ({ page, context }) => {
  await showAppointment(context, new Date(Date.now() - 2 * 3_600_000))
  await page.goto(`/patient/appointment-details?appointmentId=${ID}`)
  await expect(page.getByRole('button', { name: 'Reschedule appointment' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel appointment', exact: true })).toHaveCount(0)
})

for (const theme of ['light', 'dark'] as const) {
  test(`the appointment page and the dashboard card have no serious accessibility issues (${theme})`, async ({ page, context }) => {
    await presetTheme(context, theme)
    await showAppointment(context, new Date(Date.now() + 2 * 86_400_000))
    await page.goto(`/patient/appointment-details?appointmentId=${ID}`)
    await expect(page.getByText('starts in 2 days', { exact: false })).toBeVisible()
    await expectNoSeriousA11yIssues(page, theme)
  })
}
