import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { presetTheme } from './helpers/axe'
import type { PublishedClinicalRecord } from '../lib/clinical-record'

const consultation = '66666666-6666-4666-8666-666666666666'
const workspace = '/doctor/workspace/' + consultation
const original: PublishedClinicalRecord = {
  id: '77777777-7777-4777-8777-777777777777', episode_id: '88888888-8888-4888-8888-888888888888',
  consultation_id: consultation, revision: 1, version: 5, language: 'en', summary: 'Synthetic original',
  history: 'Synthetic history', findings: 'Synthetic findings', assessment: 'Synthetic assessment',
  plan: 'Synthetic plan', safety_net: 'Synthetic follow up', amendment_reason: null,
  authored_by: 'synthetic-doctor', approved_by: 'synthetic-doctor', published_at: '2030-07-10T08:00:00Z',
  created_at: '2030-07-10T07:45:00Z', updated_at: '2030-07-10T08:00:00Z',
}
const correctionId = '99999999-9999-4999-8999-999999999999'
const reason = 'Synthetic correction reason'
const summary = 'Synthetic corrected summary'
const foreign = 'Unrelated synthetic text'

async function prepare(context: BrowserContext) {
  const identity = await seedPortalSession(context, 'doctor')
  const state = {
    published: original, draft: null as PublishedClinicalRecord | null, reads: 0, workspaceReads: 0,
    writes: [] as string[], failRefresh: false, foreignRecord: false, wrongDraft: false, wrongPublication: false,
    staleRefresh: false, foreignRefresh: false, status: 'STARTED',
  }
  await context.route('**/api/v1/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname
    const ok = (json: unknown) => route.fulfill({ json })
    if (path.endsWith('/browser-csrf')) return ok({ csrf_token: 'synthetic-csrf' })
    if (path.startsWith('/api/v1/session')) return ok(testSessionTiming(identity))
    if (path.endsWith('/doctor/profile')) return ok({ full_name: 'Synthetic Doctor', specialty: 'General Medicine' })
    if (path === '/api/v1' + workspace) {
      state.workspaceReads++
      if (state.failRefresh) return route.fulfill({ status: 503, json: { detail: 'Synthetic refresh unavailable' } })
      return ok({ consultation: { consultation_id: consultation, episode_id: original.episode_id, status: state.staleRefresh ? 'STARTED' : state.status,
        patient_id: state.foreignRefresh ? 'other' : 'synthetic-patient', patient_name: state.foreignRefresh ? foreign : 'Synthetic Patient', started_at: original.created_at }, can_join_video: false })
    }
    if (path.endsWith('/clinical-record') && request.method() === 'GET') {
      state.reads++
      const published = state.foreignRecord ? { ...original, consultation_id: correctionId, summary: foreign } : state.published
      return ok({ published, draft: state.draft })
    }
    if (path.endsWith('/clinical-record') && request.method() === 'PUT') {
      const body = request.postDataJSON()
      state.writes.push('draft')
      expect(body).toMatchObject({ record_id: original.id, expected_version: original.version, consultation_id: consultation, summary, amendment_reason: reason })
      const draft = { ...original, ...body, id: correctionId, revision: 2, version: 1, approved_by: null, published_at: null }
      if (state.wrongDraft) return ok({ ...draft, id: original.id, revision: 1 })
      state.draft = draft
      return ok(draft)
    }
    if (path.endsWith('/clinical-record/publish') && request.method() === 'POST') {
      state.writes.push('publish')
      expect(request.postDataJSON()).toEqual({ record_id: correctionId, expected_version: 1, reviewed: true })
      state.published = { ...state.draft!, version: 2, approved_by: 'synthetic-doctor', published_at: '2030-07-11T08:00:00Z' }
      state.draft = null
      state.status = 'ENDED'
      return ok(state.wrongPublication ? { ...state.published, summary: foreign } : state.published)
    }
    if (path.endsWith('/complete') && request.method() === 'PUT') {
      state.writes.push('complete')
      state.status = 'ENDED'
      return ok({ consultation: { consultation_id: consultation, status: state.status } })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } })
  })
  return state
}

async function amend(page: Page) {
  await page.goto(workspace)
  const editor = page.locator('#clinical-record')
  await editor.getByRole('button', { name: /^(Create amendment|Ergänzung anlegen)$/ }).click()
  await editor.locator('#record-summary').fill(summary)
  await editor.locator('#record-amendment').fill(reason)
  await editor.getByRole('button', { name: /^(Save draft|Entwurf speichern)$/ }).click()
  return editor
}

test('a mismatched workspace record stays hidden until a valid read succeeds', async ({ context, page }) => {
  const state = await prepare(context)
  state.foreignRecord = true
  await page.goto(workspace)
  const editor = page.locator('#clinical-record')
  await expect(editor).toBeVisible()
  await expect(editor).not.toContainText(foreign)
  await expect(editor.getByRole('alert')).toBeVisible()
  await expect(editor.getByRole('heading', { name: 'Published care summary' })).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Case status' })).toContainText('Record unavailable')
  state.foreignRecord = false
  await editor.getByRole('button', { name: 'Reload saved record' }).click()
  await expect(editor).toContainText(original.summary)
  expect(state.writes).toEqual([])
})

test('a correction cannot reuse the original record or replace local edits on a bad reload', async ({ context, page }) => {
  const state = await prepare(context)
  state.wrongDraft = true
  const editor = await amend(page)
  await expect(editor.getByRole('alert')).toContainText('The saved version could not be confirmed')
  await expect(editor.getByRole('checkbox')).toBeDisabled()
  state.foreignRecord = true
  await editor.getByRole('button', { name: 'Reload saved record' }).click()
  await page.getByRole('button', { name: 'Discard and reload' }).click()
  await expect(editor.getByRole('alert')).toBeVisible()
  await expect(editor.locator('#record-summary')).toHaveValue(summary)
  await expect(editor.locator('#record-amendment')).toHaveValue(reason)
  await expect(editor).not.toContainText(foreign)
  expect(state.writes).toEqual(['draft'])
})

test('a different publication response requires a read before claiming success', async ({ context, page }) => {
  const state = await prepare(context)
  state.wrongPublication = true
  const editor = await amend(page)
  await editor.getByRole('checkbox').check()
  await editor.getByRole('button', { name: 'Approve and publish' }).click()
  await expect(editor.getByRole('alert')).toContainText('Publication could not be confirmed')
  await expect(editor).not.toContainText(foreign)
  await expect(editor.getByRole('checkbox')).toBeDisabled()
  await expect(editor.locator('#record-summary')).toHaveValue(summary)
  await editor.getByRole('button', { name: 'Reload saved record' }).click()
  await expect(editor.getByRole('heading', { name: 'Published care summary' })).toBeVisible()
  await expect(editor).toContainText(summary)
  await expect(page.getByRole('list', { name: 'Case status' })).toContainText('Finished')
  expect(state.writes).toEqual(['draft', 'publish'])
})

for (const [locale, theme, width] of [['de', 'dark', 320], ['en', 'light', 1440]] as const) {
  test(`recover status after a confirmed amendment without republishing (${locale})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: locale, url: baseURL! }])
    await presetTheme(context, theme)
    await page.setViewportSize({ width, height: 900 })
    const state = await prepare(context)
    const editor = await amend(page)
    await editor.getByRole('checkbox').check()
    const { reads, workspaceReads } = state
    state.failRefresh = true
    await editor.getByRole('button', { name: /^(Approve and publish|Freigeben und veröffentlichen)$/ }).click()
    await expect(editor.getByRole('status')).toContainText(locale === 'de' ? 'Für die Person veröffentlicht' : 'Published to the patient')
    const retry = editor.getByRole('button', { name: /^(Refresh consultation status|Status der Sprechstunde aktualisieren)$/ })
    await expect(retry).toBeVisible()
    await expect(editor.getByRole('button', { name: /^(Confirm consultation completion|Abschluss der Sprechstunde bestätigen)$/ })).toHaveCount(0)
    await expect(editor).toContainText(summary)
    await expect(editor).toContainText(reason)
    await retry.focus()
    state.failRefresh = false
    await page.keyboard.press('Enter')
    await expect(retry).toBeHidden()
    await expect(page.getByRole('list', { name: locale === 'de' ? 'Fallstatus' : 'Case status' })).toContainText(locale === 'de' ? 'Beendet' : 'Finished')
    expect(state.writes).toEqual(['draft', 'publish'])
    expect(state.reads).toBe(reads)
    expect(state.workspaceReads).toBe(workspaceReads + 2)
    expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }))).not.toContain(reason)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
}

test('a completed consultation can refresh status without a second completion write', async ({ context, page }) => {
  const state = await prepare(context)
  await page.goto(workspace)
  const editor = page.locator('#clinical-record')
  const complete = editor.getByRole('button', { name: 'Confirm consultation completion' })
  await expect(complete).toBeVisible()
  state.failRefresh = true
  await complete.click()
  const retry = editor.getByRole('button', { name: 'Refresh consultation status' })
  await expect(retry).toBeVisible()
  await expect(complete).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Case status' })).toContainText('Status unconfirmed')
  state.failRefresh = false
  state.staleRefresh = true
  await retry.click()
  await expect(retry).toBeEnabled()
  await expect(complete).toHaveCount(0)
  state.staleRefresh = false
  await retry.click()
  await expect(page.getByRole('list', { name: 'Case status' })).toContainText('Finished')
  expect(state.writes).toEqual(['complete'])
})

test('a refresh for another patient cannot replace the workspace after approval', async ({ context, page }) => {
  const state = await prepare(context)
  const editor = await amend(page)
  const status = page.getByRole('list', { name: 'Case status' })
  await expect(status).toContainText('Amendment pending')
  await editor.getByRole('checkbox').check()
  state.foreignRefresh = true
  await editor.getByRole('button', { name: 'Approve and publish' }).click()
  const retry = editor.getByRole('button', { name: 'Refresh consultation status' })
  await expect(retry).toBeVisible()
  await expect(page.locator('main')).not.toContainText(foreign)
  await expect(editor).toContainText(summary)
  state.foreignRefresh = false
  await retry.click()
  await expect(status).toContainText('Finished')
  expect(state.writes).toEqual(['draft', 'publish'])
})
