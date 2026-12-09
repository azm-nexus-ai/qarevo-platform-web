import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues } from './helpers/axe'

/** Alerts the page raised itself; Next.js keeps an empty route announcer with the same role. */
const alerts = (page: Page) => page.locator('[role="alert"]:not(#__next-route-announcer__)')

const ID = 'eeeeeeee-5555-4555-8555-555555555555'
const OWN = 'aaaaaaaa-1111-4111-8111-111111111111', SECOND = 'aaaaaaaa-2222-4222-8222-222222222222', CARE = 'bbbbbbbb-1111-4111-8111-111111111111'
const PAGE = `/patient/appointment-details?appointmentId=${ID}`
const DOCS = `/api/v1/patient/appointments/${ID}/documents`

const upload = (id: string, title: string, own = true) => ({
  id, title, type: 'Lab Result', date: '2026-11-20', uploaded_by: own ? 'patient' : 'care_team', is_patient_uploaded: own, is_clinical: !own,
})
const shared = (fileId: string, title: string) => ({ file_id: fileId, title, record_type: 'Lab Result', content_type: 'application/pdf', file_size: 2048, shared_at: '2026-12-01T09:00:00Z' })

type Options = { enabled?: boolean | null; ended?: boolean; status?: string; refuseShare?: string; documents?: ReturnType<typeof shared>[]; limit?: number }

/** A synthetic patient appointment; `enabled: null` answers the documents route with 404, as an API without the feature does. */
async function patientAppointment(context: BrowserContext, options: Options = {}) {
  const identity = await seedPortalSession(context, 'patient')
  const start = options.ended ? new Date(Date.now() - 3 * 3_600_000) : new Date(Date.now() + 2 * 86_400_000)
  const state = { documents: [...(options.documents ?? [])], shares: [] as string[], withdrawals: [] as string[], recordLoads: 0 }
  const titles: Record<string, string> = { [OWN]: 'Synthetic blood count', [SECOND]: 'Synthetic allergy letter', [CARE]: 'Synthetic care team letter' }
  const payload = () => ({ enabled: true, can_share: !options.ended, limit: options.limit ?? 10, documents: state.documents })
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname, method = route.request().method()
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === `/api/v1/patient/appointments/${ID}`) return route.fulfill({ json: { id: ID, consultation_id: null, provider_id: 'p1', provider_name: 'Dr. Synthetic Doctor', specialty: 'Allgemeinmedizin', start_at: start.toISOString(), end_at: new Date(start.getTime() + 30 * 60_000).toISOString(), time_zone: 'Europe/Berlin', status: options.status ?? (options.ended ? 'COMPLETED' : 'BOOKED') } })
    if (path === DOCS) {
      if (options.enabled === null) return route.fulfill({ status: 404, json: { detail: 'Not Found' } })
      if (options.enabled === false) return route.fulfill({ json: { enabled: false, can_share: false, limit: 10, documents: [] } })
      return route.fulfill({ json: payload() })
    }
    const item = path.match(new RegExp(`^${DOCS}/([^/]+)$`))
    if (item && method === 'PUT') {
      state.shares.push(item[1])
      if (options.refuseShare) return route.fulfill({ status: 409, json: { detail: { error_code: options.refuseShare, message: 'Documents can be shared until the appointment ends.' } } })
      state.documents.push(shared(item[1], titles[item[1]]))
      return route.fulfill({ json: payload() })
    }
    if (item && method === 'DELETE') {
      state.withdrawals.push(item[1])
      state.documents = state.documents.filter(document => document.file_id !== item[1])
      return route.fulfill({ json: payload() })
    }
    if (path === '/api/v1/patient/medical-records') {
      state.recordLoads++
      return route.fulfill({ json: { records: [upload(OWN, titles[OWN]), upload(SECOND, titles[SECOND]), upload(CARE, titles[CARE], false)], timeline: [] } })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  return state
}

test('a patient shares an own upload with the appointment and stops sharing it', async ({ page, context }) => {
  const state = await patientAppointment(context)
  await page.goto(PAGE)
  const section = page.getByRole('region', { name: 'Documents for this appointment' })
  await expect(section.getByText('Share documents you uploaded so Dr. Synthetic Doctor can read them before the visit.', { exact: false })).toBeVisible()
  await expect(section.getByText('You have not shared any documents with this appointment yet.')).toBeVisible()
  await expect(section.getByText('0 of 10 shared')).toBeVisible()
  // The uploads are only fetched once the patient asks to pick one.
  expect(state.recordLoads).toBe(0)
  const toggle = section.getByRole('button', { name: 'Share a document', exact: true })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  const picker = section.getByRole('list', { name: 'Your uploaded documents' })
  await expect(picker.getByRole('listitem')).toHaveCount(2)
  // Documents from the care team are not the patient's to share.
  await expect(picker.getByText('Synthetic care team letter')).toHaveCount(0)
  await picker.getByRole('button', { name: 'Share Synthetic blood count', exact: true }).click()
  await expect(section.getByRole('status')).toHaveText('Synthetic blood count is now shared with this appointment.')
  expect(state.shares).toEqual([OWN])
  const list = section.getByRole('list', { name: 'Shared documents' })
  await expect(list.getByText('Synthetic blood count', { exact: true })).toBeVisible()
  await expect(list.getByText('Lab result · 2 kB · shared 1 Dec 2026', { exact: true })).toBeVisible()
  await expect(picker.getByRole('listitem')).toHaveCount(1)
  await expect(section.getByText('1 of 10 shared')).toBeVisible()
  await expectNoSeriousA11yIssues(page)
  await list.getByRole('button', { name: 'Stop sharing Synthetic blood count', exact: true }).click()
  await expect(section.getByRole('status')).toHaveText('Synthetic blood count is no longer shared.')
  expect(state.withdrawals).toEqual([OWN])
  await expect(section.getByRole('list', { name: 'Shared documents' })).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
})

test('the section stays hidden while sharing is off or the API does not offer it', async ({ page, context }) => {
  await patientAppointment(context, { enabled: false })
  await page.goto(PAGE)
  await expect(page.getByRole('heading', { name: 'Prepare for your consultation' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Documents for this appointment' })).toHaveCount(0)
})

test('an API without the feature leaves the page as it was', async ({ page, context }) => {
  await patientAppointment(context, { enabled: null })
  await page.goto(PAGE)
  await expect(page.getByRole('heading', { name: 'Prepare for your consultation' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Documents for this appointment' })).toHaveCount(0)
  await expect(alerts(page)).toHaveCount(0)
})

test('after the visit the patient confirms before withdrawing, and the limit is explained', async ({ page, context }) => {
  const state = await patientAppointment(context, { ended: true, documents: [shared(OWN, 'Synthetic blood count')] })
  await page.goto(PAGE)
  await expect(page.getByText('You shared these documents with this appointment.', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Share a document' })).toHaveCount(0)
  const stop = page.getByRole('button', { name: 'Stop sharing Synthetic blood count', exact: true })
  await stop.click()
  await expect(page.getByText('You cannot share this document with this appointment again afterwards.', { exact: false })).toBeVisible()
  expect(state.withdrawals).toEqual([])
  await page.getByRole('button', { name: 'Keep sharing', exact: true }).click()
  await expect(page.getByText('You cannot share this document with this appointment again afterwards.', { exact: false })).toHaveCount(0)
  await stop.click(); await stop.click()
  await expect.poll(() => state.withdrawals).toEqual([OWN])
  await expect(page.getByRole('heading', { name: 'Documents for this appointment' })).toHaveCount(0)
})

test('a cancelled appointment says its clinicians can no longer open the shares', async ({ page, context }) => {
  await patientAppointment(context, { ended: true, status: 'CANCELLED', documents: [shared(OWN, 'Synthetic blood count')] })
  await page.goto(PAGE)
  const section = page.getByRole('region', { name: 'Documents for this appointment' })
  await expect(section.getByText('This appointment did not take place, so its clinicians can no longer open these documents.', { exact: false })).toBeVisible()
  await expect(section.getByRole('button', { name: 'Stop sharing Synthetic blood count', exact: true })).toBeVisible()
})

test('a full appointment explains the limit instead of offering another share', async ({ page, context }) => {
  await patientAppointment(context, { limit: 1, documents: [shared(OWN, 'Synthetic blood count')] })
  await page.goto(PAGE)
  await expect(page.getByText('You have shared the maximum of 1 documents.', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Share a document' })).toHaveCount(0)
})

test.describe('in German', () => {
  test('a refused share is explained in German', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
    const state = await patientAppointment(context, { refuseShare: 'APPOINTMENT_DOCUMENTS_CLOSED' })
    await page.goto(PAGE)
    const toggle = page.getByRole('button', { name: 'Dokument teilen', exact: true })
    await toggle.click()
    await page.getByRole('button', { name: 'Synthetic blood count teilen', exact: true }).click()
    await expect(alerts(page)).toHaveText('Dokumente können bis zum Ende des Termins geteilt werden.')
    expect(state.shares).toEqual([OWN])
    await expect(page.getByText('Sie haben noch keine Dokumente mit diesem Termin geteilt.')).toBeVisible()
    await expectNoSeriousA11yIssues(page)
    await page.setViewportSize({ width: 320, height: 900 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  })
})

/** A synthetic clinician appointment page with one shared document; `enabled: null` answers 404. */
async function clinicianAppointment(context: BrowserContext, enabled: boolean | null = true) {
  const identity = await seedPortalSession(context, 'doctor')
  const state = { grants: 0, storageReads: 0, url: 'https://storage.example.invalid/synthetic-shared?signature=synthetic-document-capability', refuse: '' }
  await context.route('https://storage.example.invalid/**', route => { state.storageReads++; return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\nSynthetic test document only\n%%EOF' }) })
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ json: { full_name: 'Synthetic Clinician', specialty: 'General practice' } })
    if (path === `/api/v1/doctor/appointments/${ID}`) return route.fulfill({ json: { appointment_id: ID, patient_id: 'synthetic-patient', patient_name: 'Synthetic Patient', status: 'BOOKED', start_at: '2030-07-10T08:00:00Z', end_at: '2030-07-10T08:30:00Z', created_at: '2030-07-09T08:00:00Z', consultation_id: null, episode_id: null } })
    if (path === `/api/v1/doctor/appointments/${ID}/documents`) {
      if (enabled === null) return route.fulfill({ status: 404, json: { detail: 'Not Found' } })
      return route.fulfill({ json: enabled ? { enabled: true, documents: [shared(OWN, 'Synthetic blood count')] } : { enabled: false, documents: [] } })
    }
    if (path === `/api/v1/doctor/appointments/${ID}/documents/${OWN}/download`) {
      state.grants++
      if (state.refuse) return route.fulfill({ status: 503, json: { detail: { error_code: state.refuse, message: 'Access to this document could not be recorded. Please try again.' } } })
      return route.fulfill({ json: { id: OWN, filename: 'medical-record.pdf', content_type: 'application/pdf', file_size_bytes: 2048, download_url: state.url, expires_in: 60, uploaded_by: 'patient' } })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  return state
}

test('the clinician opens a shared document through a one-minute link only on request', async ({ page, context }) => {
  const state = await clinicianAppointment(context)
  await page.goto(`/doctor/appointments/${ID}`)
  const panel = page.getByRole('region', { name: 'Documents shared by the patient' })
  await expect(panel.getByText('Each download link is valid for one minute', { exact: false })).toBeVisible()
  await expect(panel.getByText('Lab result · 2 kB · shared 1 Dec 2026', { exact: true })).toBeVisible()
  expect(state.grants).toBe(0)
  await panel.getByRole('button', { name: 'Open Synthetic blood count', exact: true }).click()
  const link = page.getByRole('dialog').getByRole('link', { name: 'Download shared document', exact: true })
  await expect(link).toHaveAttribute('href', state.url)
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  expect(state.grants).toBe(1); expect(state.storageReads).toBe(0)
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('synthetic-document-capability')
  await expectNoSeriousA11yIssues(page)
})

for (const enabled of [false, null]) {
  test(`the clinician panel is absent while the feature is ${enabled === null ? 'missing' : 'off'}`, async ({ page, context }) => {
    await clinicianAppointment(context, enabled)
    await page.goto(`/doctor/appointments/${ID}`)
    await expect(page.getByRole('heading', { name: 'Patient Information' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Documents shared by the patient' })).toHaveCount(0)
    await expect(alerts(page)).toHaveCount(0)
  })
}

test.describe('clinician in German', () => {
  test('an unrecorded access is refused with a German reason', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
    const state = await clinicianAppointment(context)
    state.refuse = 'DOCUMENT_ACCESS_UNRECORDED'
    await page.goto(`/doctor/appointments/${ID}`)
    await page.getByRole('button', { name: 'Synthetic blood count öffnen', exact: true }).click()
    await expect(page.getByRole('dialog').getByText('Der Zugriff auf dieses Dokument konnte nicht protokolliert werden.', { exact: false })).toBeVisible()
    await expect(page.getByRole('dialog').getByRole('link', { name: 'Geteiltes Dokument herunterladen' })).toHaveCount(0)
  })
})
