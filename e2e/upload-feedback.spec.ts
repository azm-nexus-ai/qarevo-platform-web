import { test, expect, type BrowserContext, type Request } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { patientApiFixture } from './helpers/patient-api-fixture'

// Upload outcomes appear next to the button that started them, not only at the top of a long page.
const PDF = { name: 'synthetic-result.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 synthetic') }
function field(request: Request, name: string) { const body = request.postDataBuffer()?.toString('utf8') || ''; return new RegExp('name="' + name + '"\\r\\n\\r\\n([^\\r\\n]*)').exec(body)?.[1] ?? '' }
function order(id: string) {
  return { id, title: 'Synthetic blood count', write_version: 'qwv1_' + 'a'.repeat(43), can_upload_result: true, can_edit: true, can_delete: true, status: 'Pending', priority: 'Routine', scheduled_for: '2026-11-05T14:30:22.123Z', recommended_date: null }
}

async function doctorLabOrders(context: BrowserContext) {
  const identity = await seedPortalSession(context, 'doctor')
  const control = { uploadMode: 'success' as 'success' | 'failure', uploads: 0 }
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ json: { full_name: 'Synthetic Clinician' } })
    if (path.endsWith('/doctor/patients') || path.endsWith('/doctor/patients/search')) {
      const url = new URL(request.url()), body = path.endsWith('/search') ? request.postDataJSON() : null, id = body?.patient_id || url.searchParams.get('patient_id'), size = Number(body?.page_size || url.searchParams.get('page_size') || 25)
      const patients = [{ patient_id: 'synthetic-alpha', name: 'Synthetic Alpha' }].filter(patient => !id || patient.patient_id === id)
      return route.fulfill({ json: { patients, total_count: 1, filtered_count: patients.length, page: 1, page_size: size, has_next: false, has_previous: false } })
    }
    if (path.endsWith('/upload-result')) {
      control.uploads++
      if (control.uploadMode === 'failure') return route.fulfill({ status: 503, json: { detail: 'Synthetic storage is temporarily unavailable.' } })
      const id = field(request, 'upload_id')
      return route.fulfill({ json: { test_requests: [{ ...order('synthetic-order'), result_file_id: id }], upload_receipt: { upload_id: id, file_id: id, replayed: false, current: true } } })
    }
    if (path.includes('/doctor/lab-orders/') && request.method() === 'GET') return route.fulfill({ json: { test_requests: [order('synthetic-order')] } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  return control
}

test('a physician sees the lab result upload outcome inside the order card', async ({ page, context }) => {
  const control = await doctorLabOrders(context)
  await page.goto('/doctor/lab-orders')
  await page.getByLabel('Select patient', { exact: true }).selectOption('synthetic-alpha')
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Synthetic blood count', exact: true }) })
  await expect(card).toBeVisible()

  control.uploadMode = 'failure'
  await card.locator('input[type=file]').setInputFiles(PDF)
  await expect(card.getByRole('alert')).toHaveText('Synthetic storage is temporarily unavailable.')
  await expect(card.getByRole('button', { name: 'Retry result upload', exact: true })).toBeVisible()

  control.uploadMode = 'success'
  await card.getByRole('button', { name: 'Retry result upload', exact: true }).click()
  await expect(card.getByRole('status')).toHaveText('Result upload saved. Uploading does not record clinical review.')
  await expect(card.getByRole('button', { name: 'Upload Result', exact: true })).toBeEnabled()
  expect(control.uploads).toBe(2)
})

test('a patient sees the insurance card upload outcome beside the button, and a failure is not shown as success', async ({ page, context }) => {
  await patientApiFixture(context)
  let mode: 'failure' | 'success' = 'failure'
  const uploads: string[] = []
  await context.route('**/api/v1/patient/medical-records/upload', route => {
    uploads.push(field(route.request(), 'record_type'))
    if (mode === 'failure') return route.fulfill({ status: 503, json: { detail: 'Synthetic storage is temporarily unavailable.' } })
    return route.fulfill({ status: 201, json: { id: 'synthetic-file', record: null, upload_receipt: { upload_id: 'synthetic-file', file_id: 'synthetic-file', replayed: false, available: true } } })
  })
  await page.goto('/patient/settings')
  const section = page.locator('.settings-card').filter({ has: page.getByRole('heading', { name: 'Coverage and card upload', exact: true }) })
  const input = page.getByLabel('Upload insurance card', { exact: true })

  await input.setInputFiles({ name: 'synthetic-card.png', mimeType: 'image/png', buffer: Buffer.from('synthetic') })
  await expect(section.locator('#insurance-card-upload-error')).toHaveText('Synthetic storage is temporarily unavailable.')
  await expect(page.getByText('Synthetic storage is temporarily unavailable.')).toHaveCount(1)

  mode = 'success'
  await input.setInputFiles({ name: 'synthetic-card.png', mimeType: 'image/png', buffer: Buffer.from('synthetic') })
  await expect(section.getByRole('status')).toContainText('Insurance card uploaded to your medical records.')
  await expect(section.locator('#insurance-card-upload-error')).toBeEmpty()
  await expect(section.getByRole('link', { name: 'Open medical records', exact: true })).toHaveAttribute('href', '/patient/medical-records')
  expect(uploads).toEqual(['Insurance', 'Insurance'])
})
