import {seedPortalSession} from './helpers/portal-session'
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { presetTheme } from './helpers/axe'
import { clinicalFields } from '../lib/clinical-record'

const consultationId = '66666666-6666-4666-8666-666666666666'
const editorPath = `/doctor/workspace/${consultationId}`
const note = 'Synthetic unsaved clinical note'

async function prepare(page: Page, context: BrowserContext) {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  let draft: Record<string, unknown> | null = null
  const controls = { failSave: false, refuseSave: false, failLoad: false, hold: null as Promise<void> | null,
    staleVersion: false, writes: [] as number[], publications: [] as unknown[] }
  const consultation = { consultation_id: consultationId, patient_name: 'Synthetic navigation patient',
    patient_id: 'synthetic-patient', status: 'STARTED', started_at: '2030-07-10T07:00:00Z',
    scheduled_time: '2030-07-10T07:00:00Z', waiting_duration_minutes: null }
  const identity = await seedPortalSession(context, 'doctor', {user_id:'synthetic-role-owner'})
  await context.route('**/api/v1/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const path = new URL(route.request().url()).pathname
    if(path.endsWith('/browser-csrf'))return route.fulfill({json:{csrf_token:'synthetic-csrf'}})
    if (path === '/api/v1/session' || path === '/api/v1/session/activity') return route.fulfill({ headers: headers, json:{browser_session:identity,server_time: new Date().toISOString(), idle_expires_at: new Date(Date.now()+900_000).toISOString(), absolute_expires_at: new Date(Date.now()+28_800_000).toISOString(), warning_seconds: 120, idle_timeout_seconds: 900 } })
    if (path.endsWith('/clinical-record/publish')) {
      controls.publications.push(route.request().postDataJSON())
      return route.fulfill({ status: 503, headers, json: { detail: 'Synthetic publication unavailable' } })
    }
    if (path.endsWith('/clinical-record')) {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON()
        controls.writes.push(body.expected_version)
        if (controls.hold) await controls.hold
        if (controls.failSave) return route.fulfill({ status: 503, headers, json: { detail: 'Synthetic save unavailable. Your text is still here.' } })
        if (controls.refuseSave) return route.fulfill({ status: 409, headers, json: { detail: { error_code: 'RECORD_NOT_EDITABLE',
          message: 'Documentation cannot be edited for this consultation status' } } })
        draft = { ...body, id: '77777777-7777-4777-8777-777777777777', episode_id: '88888888-8888-4888-8888-888888888888', revision: 1, version: body.expected_version + 1,
          published_at: null, approved_by: null, updated_at: '2030-07-10T08:00:00Z' }
        return route.fulfill({ headers, json: controls.staleVersion ? { ...draft, version: body.expected_version } : draft })
      }
      if (controls.failLoad) return route.fulfill({ status: 503, headers, json: { detail: 'Synthetic reload unavailable' } })
      return route.fulfill({ headers, json: { draft, published: null } })
    }
    if (path.endsWith(`/workspace/${consultationId}`)) return route.fulfill({ headers, json: { consultation, can_join_video: false } })
    if (path.endsWith('/workspace')) return route.fulfill({ headers, json: { consultations: [consultation], page: 1, filtered_count: 1, total_count: 1, has_next: false, has_previous: false } })
    if (path.endsWith('/episodes')) return route.fulfill({ headers, json: { episodes: [], page: 1, total_count: 0, filtered_count: 0, has_next: false, has_previous: false } })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ headers, json: { full_name: 'Synthetic Doctor', specialty: 'General Medicine' } })
    return route.fulfill({ status: 404, headers, json: { detail: 'No synthetic fixture for this request' } })
  })
  await page.goto('/doctor/workspace')
  await page.getByText('Synthetic navigation patient', { exact: true }).click()
  await expect(page.locator('#record-summary')).toBeVisible()
  await page.locator('#record-summary').fill(note)
  return controls
}

for (const [locale, theme, width] of [
  ['de', 'dark', 320], ['en', 'light', 1440], ['de', 'light', 1440], ['en', 'dark', 320],
] as const) {
  test(`review belongs to the saved draft after autosave (${locale}, ${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: locale, url: baseURL! }])
    await presetTheme(context, theme)
    await page.setViewportSize({ width, height: 900 })
    await page.clock.install()
    const controls = await prepare(page, context)
    const editor = page.locator('#clinical-record')
    const review = editor.getByRole('checkbox')
    const publish = editor.getByRole('button', { name: /^(Approve and publish|Freigeben und veröffentlichen)$/ })
    for (const field of clinicalFields) await page.locator('#record-' + field.key).fill('Synthetic ' + field.key)
    await editor.getByRole('button', { name: /^(Save draft|Entwurf speichern)$/ }).click()
    await review.check()
    await page.locator('#record-summary').fill('Synthetic revision')
    await expect(review).not.toBeChecked()
    // A check made before acknowledgement must never approve a future version.
    await expect(review).toBeDisabled()
    await page.clock.fastForward(4100)
    await expect.poll(() => controls.writes).toEqual([0, 1])
    await expect(review).toBeEnabled()
    await publish.click()
    await expect(editor.getByRole('alert')).toBeVisible()
    expect(controls.publications).toEqual([])
    await expect(review).not.toBeChecked()
    await review.focus()
    await page.keyboard.press('Space')
    await publish.click()
    await expect.poll(() => controls.publications).toEqual([{
      record_id: '77777777-7777-4777-8777-777777777777', expected_version: 2, reviewed: true,
    }])
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}

test('a stale draft response keeps the text and requires a confirmed version before review', async ({ page, context }) => {
  const controls = await prepare(page, context)
  const editor = page.locator('#clinical-record')
  const save = editor.getByRole('button', { name: 'Save draft', exact: true })
  await save.click()
  await expect(editor.getByRole('status')).toContainText('Draft saved')
  controls.staleVersion = true
  await page.locator('#record-summary').fill('Synthetic revision')
  await save.click()
  await expect(editor.getByRole('alert')).toContainText('The saved version could not be confirmed')
  await expect(editor.getByRole('checkbox')).toBeDisabled()
  await expect(page.locator('#record-summary')).toHaveValue('Synthetic revision')
  await expect(editor).not.toContainText('Draft saved at')
  await editor.getByRole('button', { name: 'Reload saved record' }).click()
  await page.getByRole('button', { name: 'Discard and reload' }).click()
  await expect(editor.getByRole('checkbox')).toBeEnabled()
  await expect(editor.getByRole('checkbox')).not.toBeChecked()
  await expect(page.locator('#record-summary')).toHaveValue('Synthetic revision')
  expect(controls.writes).toEqual([0, 1])
})

test('autosave serializes draft submissions and keeps later edits pending', async ({ page, context }) => {
  await page.clock.install()
  const controls = await prepare(page, context)
  let release!: () => void
  controls.hold = new Promise<void>(resolve => { release = resolve })
  const editor = page.locator('#clinical-record')
  const review = editor.getByRole('checkbox')
  const save = editor.getByRole('button', { name: 'Save draft', exact: true })
  try {
    await page.clock.fastForward(4100)
    await expect.poll(() => controls.writes).toEqual([0])
    await page.locator('#record-summary').fill('Synthetic later text')
    await page.keyboard.press('Control+s')
    await editor.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit())
    await expect(save).toBeDisabled()
    await expect(review).toBeDisabled()
  } finally { release() }
  await expect(save).toBeEnabled()
  await expect(review).toBeDisabled()
  await expect(editor).not.toContainText('Draft saved at')
  await expect(page.locator('#record-summary')).toHaveValue('Synthetic later text')
  await save.click()
  await expect(editor.getByRole('status')).toContainText('Draft saved')
  expect(controls.writes).toEqual([0, 1])
})

test('failed draft reload preserves unsaved text and the navigation warning', async ({ page, context }) => {
  const controls = await prepare(page, context)
  const editor = page.locator('#clinical-record')
  const save = editor.getByRole('button', { name: 'Save draft', exact: true })
  await save.click()
  await expect(editor.getByRole('status')).toContainText('Draft saved')
  controls.failSave = controls.failLoad = true
  await page.locator('#record-summary').fill('Synthetic pending revision')
  await save.click()
  await editor.getByRole('button', { name: 'Reload saved record' }).click()
  await page.getByRole('button', { name: 'Discard and reload' }).click()
  await expect(editor.getByRole('alert')).toContainText('Synthetic reload unavailable')
  await expect(page.locator('#record-summary')).toHaveValue('Synthetic pending revision')
  await expect(editor.getByRole('checkbox')).toBeDisabled()
  await page.getByRole('button', { name: '← Back', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Keep your clinical notes?' })).toBeVisible()
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click()
  controls.failSave = controls.failLoad = false
  await save.click()
  await expect(editor.getByRole('status')).toContainText('Draft saved')
  await expect(editor.getByRole('checkbox')).toBeEnabled()
  await expect(page.locator('#record-summary')).toHaveValue('Synthetic pending revision')
  expect(controls.writes).toEqual([0, 1, 1])
})

test('router navigation preserves unsaved notes until explicit discard', async ({ page, context }) => {
  await prepare(page, context)
  await page.getByRole('button', { name: '← Back', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Keep your clinical notes?' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Keep editing', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  await expect(page.locator('#record-summary')).toHaveValue(note)
  await expect(page).toHaveURL(new RegExp(`${editorPath}$`))
  await page.getByRole('button', { name: '← Back', exact: true }).click()
  await dialog.getByRole('button', { name: 'Discard and leave' }).click()
  await expect(page).toHaveURL(/\/doctor\/workspace$/)
})

test('browser back can be cancelled without losing text or breaking history', async ({ page, context }) => {
  await prepare(page, context)
  await page.evaluate(() => history.back())
  const dialog = page.getByRole('dialog', { name: 'Keep your clinical notes?' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Keep editing', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${editorPath}$`))
  await expect(page.locator('#record-summary')).toHaveValue(note)
  await page.evaluate(() => history.back())
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Discard and leave' }).click()
  await expect(page).toHaveURL(/\/doctor\/workspace$/)
})

test('mobile links preserve dark mode and close the menu after guarded navigation', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await prepare(page, context)
  await page.getByRole('button', { name: /^(Dark|Light) mode$/ }).click()
  await page.getByRole('button', { name: 'Open navigation menu', exact: true }).click()
  await page.getByRole('link', { name: 'Workspace', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Keep your clinical notes?' })
  await expect(dialog).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await dialog.getByRole('button', { name: 'Discard and leave' }).click()
  await expect(page).toHaveURL(/\/doctor\/workspace$/)
  await expect(page.getByRole('link', { name: 'Workspace', exact: true })).not.toBeVisible()
})

test('failed saving keeps the guard; successful saving allows navigation and reload', async ({ page, context }) => {
  const controls = await prepare(page, context)
  controls.failSave = true
  await page.getByRole('button', { name: 'Save draft', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Synthetic save unavailable' })).toBeVisible()
  await page.getByRole('button', { name: '← Back', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Keep editing', exact: true }).click()
  await expect(page.locator('#record-summary')).toHaveValue(note)
  controls.failSave = false
  await page.getByRole('button', { name: 'Save draft', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Draft saved')
  await page.getByRole('button', { name: '← Back', exact: true }).click()
  await expect(page).toHaveURL(/\/doctor\/workspace$/)
  await page.getByText('Synthetic navigation patient', { exact: true }).click()
  await expect(page.locator('#record-summary')).toHaveValue(note)
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(note)
})

test('reloading after a failed save asks before replacing unsaved text', async ({ page, context }) => {
  const controls = await prepare(page, context)
  controls.failSave = true
  await page.getByRole('button', { name: 'Save draft', exact: true }).click()
  const alert = page.getByRole('alert').filter({ hasText: 'Synthetic save unavailable' })
  const reload = alert.getByRole('button', { name: 'Reload saved record', exact: true })
  await reload.click()
  const dialog = page.getByRole('dialog', { name: 'Replace your unsaved text?' })
  await expect(dialog).toContainText('Text you typed since then on this page is lost.')
  await expect(dialog.getByRole('button', { name: 'Keep my text' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Keep my text' }).click()
  await expect(dialog).toBeHidden()
  await expect(reload).toBeFocused()
  await expect(page.locator('#record-summary')).toHaveValue(note)
  await reload.click()
  await dialog.getByRole('button', { name: 'Discard and reload' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('#record-summary')).toHaveValue('')
})

for (const [locale, save, reason] of [
  ['en', 'Save draft', 'Documentation cannot be edited for this consultation status'],
  ['de', 'Entwurf speichern', 'Bei diesem Status der Sprechstunde kann die Dokumentation nicht bearbeitet werden.'],
]) {
  test(`a coded refusal gives its reason in the interface language (${locale}) and keeps the text`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: locale, url: baseURL! }])
    const controls = await prepare(page, context)
    controls.refuseSave = true
    await page.getByRole('button', { name: save, exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: reason })).toBeVisible()
    if (locale === 'de') await expect(page.getByText('Documentation cannot be edited')).toHaveCount(0)
    await expect(page.locator('#record-summary')).toHaveValue(note)
  })
}
