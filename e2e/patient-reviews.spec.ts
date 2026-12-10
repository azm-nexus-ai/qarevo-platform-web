import { test, expect, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues } from './helpers/axe'

/**
 * Patients rate a completed visit once. Visits already rated (known from the patient's own reviews)
 * and visits that did not take place offer no review; a refused or failed submission keeps the
 * dialog, the stars and the text. Synthetic data only.
 */
const REVIEWED = 'aaaaaaaa-0000-4000-8000-000000000001'
const OPEN = 'aaaaaaaa-0000-4000-8000-000000000002'
const ABSENT = 'aaaaaaaa-0000-4000-8000-000000000003'
const COMMENT = 'Synthetic: clear explanations and on time.'

const visit = (id: string, provider_name: string, status: string, day: number) => ({
  id, provider_name, status, provider_id: 'bbbbbbbb-0000-4000-8000-000000000001', consultation_id: null, specialty: 'General medicine',
  consultation_modality: 'video', start_at: `2026-11-0${day}T09:00:00Z`, end_at: `2026-11-0${day}T09:30:00Z`, payment_status: null,
})

async function prepare(context: BrowserContext, { reviewsFail = false } = {}) {
  const identity = await seedPortalSession(context, 'patient')
  const state = { posts: [] as unknown[], refuse: null as null | { status: number; code: string; message: string } }
  await context.route('**/api/v1/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/patient/settings')) return route.fulfill({ json: { first_name: 'Synthetic', last_name: 'Patient' } })
    if (path.endsWith('/patient/appointments')) return route.fulfill({ json: { time_zone: 'Europe/Berlin', appointments: [
      visit(REVIEWED, 'Dr. Synthetic Reviewed', 'COMPLETED', 2), visit(OPEN, 'Dr. Synthetic Open', 'COMPLETED', 4), visit(ABSENT, 'Dr. Synthetic Absent', 'NO_SHOW', 6),
    ] } })
    if (path.endsWith('/patient/reviews/my-reviews')) return reviewsFail
      ? route.fulfill({ status: 503, json: { detail: 'Synthetic outage.' } })
      : route.fulfill({ json: [{ id: 'cccccccc-0000-4000-8000-000000000001', appointment_id: REVIEWED, rating: 5 }] })
    if (path.endsWith('/patient/reviews') && request.method() === 'POST') {
      state.posts.push(request.postDataJSON())
      if (state.refuse) return route.fulfill({ status: state.refuse.status, json: { detail: { error_code: state.refuse.code, message: state.refuse.message } } })
      return route.fulfill({ status: 201, json: { id: 'cccccccc-0000-4000-8000-000000000002' } })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  return state
}

test('a completed visit is rated once, and a refusal keeps the stars and text at 320 px', async ({ page, context }) => {
  const state = await prepare(context)
  await page.setViewportSize({ width: 320, height: 760 })
  await page.goto('/patient/appointments')
  await page.getByRole('button', { name: /^Past/ }).click()
  await expect(page.getByText('Dr. Synthetic Absent', { exact: true })).toBeVisible()
  // Rated before, and missed: neither offers a review. Only the unrated completed visit does.
  const write = page.getByRole('button', { name: 'Write Review', exact: true })
  await expect(write).toHaveCount(1)
  await write.click()

  const dialog = page.getByRole('dialog', { name: 'Write a Review' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Dr. Synthetic Open')
  await dialog.getByRole('button', { name: 'Submit Review', exact: true }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Choose a rating from 1 to 5 stars.')
  expect(state.posts).toHaveLength(0)

  await dialog.getByRole('radio', { name: '3 stars', exact: true }).check()
  await dialog.getByRole('radio', { name: '3 stars', exact: true }).press('ArrowRight')
  await expect(dialog.getByRole('radio', { name: '4 stars', exact: true })).toBeChecked()
  await expect(dialog.getByText('Very Good', { exact: true })).toBeVisible()
  await dialog.getByLabel('Your review (optional)').fill(COMMENT)
  await expect(dialog.getByText(`${COMMENT.length} of 2000 characters`, { exact: true })).toBeVisible()
  await expectNoSeriousA11yIssues(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  state.refuse = { status: 400, code: 'REVIEW_APPOINTMENT_NOT_COMPLETED', message: 'You can review an appointment once it has been completed.' }
  await dialog.getByRole('button', { name: 'Submit Review', exact: true }).click()
  await expect(dialog.getByRole('alert')).toHaveText('You can review an appointment once it has been completed.')
  await expect(dialog.getByRole('radio', { name: '4 stars', exact: true })).toBeChecked()
  await expect(dialog.getByLabel('Your review (optional)')).toHaveValue(COMMENT)

  state.refuse = null
  await dialog.getByRole('button', { name: 'Submit Review', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('Review submitted successfully!')
  await expect(write).toHaveCount(0)
  expect(state.posts).toEqual([
    { rating: 4, comment: COMMENT, appointment_id: OPEN },
    { rating: 4, comment: COMMENT, appointment_id: OPEN },
  ])
})

test('German: stars, the refusal and Escape speak the interface language', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  const state = await prepare(context)
  await page.goto('/patient/appointments')
  await page.getByRole('button', { name: /^Vergangen/ }).click()
  const write = page.getByRole('button', { name: 'Bewertung schreiben', exact: true })
  await write.click()
  const dialog = page.getByRole('dialog', { name: 'Bewertung schreiben' })
  await dialog.getByRole('radio', { name: '1 Stern', exact: true }).check()
  await expect(dialog.getByText('Schlecht', { exact: true })).toBeVisible()
  state.refuse = { status: 400, code: 'REVIEW_ALREADY_EXISTS', message: 'You have already reviewed this appointment.' }
  await dialog.getByRole('button', { name: 'Bewertung senden', exact: true }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Sie haben diesen Termin bereits bewertet.')
  expect(state.posts).toEqual([{ rating: 1, comment: null, appointment_id: OPEN }])
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(write).toBeFocused()
})

test('without the own reviews the page still loads and offers the review', async ({ page, context }) => {
  await prepare(context, { reviewsFail: true })
  await page.goto('/patient/appointments')
  await page.getByRole('button', { name: /^Past/ }).click()
  await expect(page.getByText('Dr. Synthetic Reviewed', { exact: true })).toBeVisible()
  // The API still refuses a second review of the same visit; the page only cannot hide the button.
  await expect(page.getByRole('button', { name: 'Write Review', exact: true })).toHaveCount(2)
})
