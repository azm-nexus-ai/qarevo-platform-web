import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'

/** Administrators correct a physician's practice address and map pin. Synthetic data only; no geocoding. */
const provider = '22222222-2222-4222-8222-222222222222'
const reference = 'a3333333-3333-4333-8333-333333333333'
const panel = (page: Page) => page.getByRole('region', { name: 'Practice location', exact: true })

async function prepare(page: Page, context: BrowserContext, options: { canEdit?: boolean; reply?: 'ok' | 'reject' | 'foreign' } = {}) {
  const identity = await seedPortalSession(context, 'admin')
  const state = { canEdit: options.canEdit ?? true, reply: options.reply ?? 'ok', writes: [] as Record<string, unknown>[],
    location: { provider_id: provider, address_line1: 'Alte Straße 2', address_line2: null as string | null, address_zip: '20095', address_city: 'Hamburg', address_state: null as string | null,
      address_country: 'Germany', latitude: 0 as number | null, longitude: 0 as number | null, coordinates_status: 'invalid' } }
  const clinician = { id: provider, provider_id: provider, user_id: 'synthetic-clinician', full_name: 'Synthetic Clinician', email: 'clinician@example.invalid', email_verified: true,
    phone: null, specialty: 'General Practice', license_number: 'SYNTHETIC', license_verified: false, status: 'ACTIVE', verification_status: 'PENDING_VERIFICATION',
    clinical_access: { status: 'blocked', reason: 'approval_required', message: 'Administrator review and approval are required before clinical access.' } }
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === `/api/v1/admin/doctors/${provider}/verification`) return route.fulfill({ json: { ...clinician, can_review: state.canEdit } })
    if (path === '/api/v1/admin/doctors/search' || path === '/api/v1/admin/doctors/pending/search') return route.fulfill({ json: { doctors: [clinician], total: 1, limit: Number(request.postDataJSON()?.limit || 50), offset: 0, has_next: false, has_previous: false, can_review: state.canEdit, status_options: [{ value: 'ACTIVE', label: 'Active' }] } })
    if (path === `/api/v1/admin/doctors/${provider}/practice-location`) {
      if (request.method() === 'GET') return route.fulfill({ json: { ...state.location, can_edit: state.canEdit } })
      expect(request.headers()['x-qarevo-portal']).toBe('admin')
      const body = request.postDataJSON() as Record<string, unknown>; state.writes.push(body)
      if (state.reply === 'reject') return route.fulfill({ status: 422, headers: { 'X-Request-ID': reference }, json: { detail: [{ msg: 'Value error, Enter both latitude and longitude, or neither' }] } })
      const values = { ...body }; delete values.reason
      const changed = Object.keys(values).filter(key => (state.location as Record<string, unknown>)[key] !== values[key])
      state.location = { ...state.location, ...values, coordinates_status: values.latitude === null ? 'missing' : 'set' } as typeof state.location
      return route.fulfill({ json: { ...state.location, ...(state.reply === 'foreign' ? { latitude: 1.5 } : {}), can_edit: true, changed } })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  await page.goto('/admin/doctors')
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Clinician review' })).toBeVisible()
  await panel(page).getByRole('button', { name: 'Show practice location' }).click()
  await expect(panel(page).getByText('Alte Straße 2')).toBeVisible()
  return state
}

async function pasteInto(page: Page, label: string, text: string) {
  await panel(page).getByLabel(label, { exact: true }).evaluate((input, value) => {
    const data = new DataTransfer(); data.setData('text', value)
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, text)
}

test('an operations administrator moves the practice, pastes a map pin and gives a reason', async ({ page, context }) => {
  const state = await prepare(page, context)
  await expect(panel(page)).toContainText('The stored coordinates are not usable')
  await panel(page).getByRole('button', { name: 'Edit practice location' }).click()
  await expect(panel(page).getByLabel('Latitude', { exact: true })).toHaveValue('')
  await panel(page).getByLabel('Street and number', { exact: true }).fill('  Synthetische   Straße 1 ')
  await panel(page).getByLabel('Postcode', { exact: true }).fill('10115')
  await panel(page).getByLabel('City', { exact: true }).fill('Berlin')
  await pasteInto(page, 'Longitude', '52.5200066, 13.404954')
  await expect(panel(page).getByLabel('Latitude', { exact: true })).toHaveValue('52.5200066')
  await expect(panel(page).getByLabel('Longitude', { exact: true })).toHaveValue('13.404954')
  await panel(page).getByRole('button', { name: 'Save location' }).click()
  await expect(panel(page).getByRole('alert').first()).toContainText('Give a reason of 4 to 500 characters')
  await expect(panel(page).getByLabel('Reason for the change', { exact: true })).toBeFocused()
  expect(state.writes).toHaveLength(0)
  await panel(page).getByLabel('Reason for the change', { exact: true }).fill('Synthetic: the physician asked, checked on the practice website')
  await panel(page).getByRole('button', { name: 'Save location' }).click()
  await expect(panel(page).getByRole('status')).toContainText('Practice location saved. Changed: street, postcode, city, latitude, longitude.')
  expect(state.writes).toEqual([{ address_line1: 'Synthetische Straße 1', address_line2: null, address_zip: '10115', address_city: 'Berlin', address_state: null,
    address_country: 'Germany', latitude: 52.52001, longitude: 13.40495, reason: 'Synthetic: the physician asked, checked on the practice website' }])
  await expect(panel(page).getByText('52.52001, 13.40495')).toBeVisible()
  await expect(panel(page).getByRole('link', { name: /Check the pin on OpenStreetMap/ })).toHaveAttribute('href', 'https://www.openstreetmap.org/?mlat=52.52001&mlon=13.40495#map=17/52.52001/13.40495')
})

test('half a pin, 0/0 and out-of-range values are named before anything is sent', async ({ page, context }) => {
  const state = await prepare(page, context)
  await panel(page).getByRole('button', { name: 'Edit practice location' }).click()
  await panel(page).getByLabel('Reason for the change', { exact: true }).fill('Synthetic correction')
  const latitude = panel(page).getByLabel('Latitude', { exact: true }), longitude = panel(page).getByLabel('Longitude', { exact: true })
  await latitude.fill('52,52')
  await panel(page).getByRole('button', { name: 'Save location' }).click()
  await expect(panel(page).getByRole('alert').first()).toContainText('Enter both latitude and longitude, or leave both empty.')
  await latitude.fill('0'); await longitude.fill('0.000001')
  await panel(page).getByRole('button', { name: 'Save location' }).click()
  await expect(panel(page).getByRole('alert').first()).toContainText('0, 0 is not a practice location.')
  await latitude.fill('95'); await longitude.fill('200')
  await panel(page).getByRole('button', { name: 'Save location' }).click()
  await expect(panel(page).getByRole('alert').first()).toContainText('Latitude is a number between -90 and 90.')
  await expect(panel(page).getByRole('alert').first()).toContainText('Longitude is a number between -180 and 180.')
  expect(state.writes).toHaveLength(0)
  // Clearing both removes the pin; German decimal commas are accepted.
  await latitude.fill(''); await longitude.fill('')
  await panel(page).getByRole('button', { name: 'Save location' }).click()
  await expect(panel(page).getByRole('status')).toContainText('Changed: latitude, longitude.')
  await expect(panel(page)).toContainText('No coordinates: patients see the address without a map.')
  expect(state.writes[0]).toMatchObject({ latitude: null, longitude: null })
})

test('a refused or unconfirmed save says so and changes nothing on screen', async ({ page, context }) => {
  const state = await prepare(page, context, { reply: 'reject' })
  await panel(page).getByRole('button', { name: 'Edit practice location' }).click()
  await panel(page).getByLabel('Latitude', { exact: true }).fill('53.55')
  await panel(page).getByLabel('Longitude', { exact: true }).fill('9.99')
  await panel(page).getByLabel('Reason for the change', { exact: true }).fill('Synthetic correction')
  await panel(page).getByRole('button', { name: 'Save location' }).click()
  const alert = panel(page).getByRole('alert')
  await expect(alert).toContainText('Enter both latitude and longitude, or neither')
  await expect(alert).toContainText('Nothing is retried automatically.')
  await expect(panel(page).getByRole('textbox', { name: 'Support reference', exact: true })).toHaveValue(reference)
  expect(state.writes).toHaveLength(1)
  state.reply = 'foreign'
  await panel(page).getByRole('button', { name: 'Save location' }).click()
  await expect(panel(page).getByRole('alert')).toContainText('The service did not confirm the new location.')
  await expect(panel(page).getByRole('button', { name: 'Save location' })).toBeEnabled()
})

test('administrators without operations access can read the location but not change it', async ({ page, context }) => {
  await prepare(page, context, { canEdit: false })
  await expect(panel(page)).toContainText('Changing the practice location needs super or operations administrator access.')
  await expect(panel(page).getByRole('button', { name: 'Edit practice location' })).toHaveCount(0)
})
