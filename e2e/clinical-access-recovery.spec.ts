import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import type { PublishedClinicalRecord } from '../lib/clinical-record'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { consultation, workspace, original, correctionId } from './helpers/clinical-amendment'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

const patient = 'Synthetic case holder'
const privateDetail = 'Synthetic private refusal detail'
const reference = 'aaaaaaaa-bbbb-4444-8888-111111111111'
const first = 'Synthetic first amendment'
const second = 'Synthetic second amendment'
const reason = 'Synthetic updated reason'

// Both tabs may still have the case open after reassignment. Only one clinician
// is assigned at a time. The server checks assignment before optimistic version.
function scenario() {
  const state = {
    assigned: 'a', published: original, draft: null as PublishedClinicalRecord | null,
    calls: [] as string[], writes: [] as string[], deny: 403, loseReply: false, failStatus: false,
  }
  async function connect(context: BrowserContext, account: 'a' | 'b' | 'patient') {
    const portal = account === 'patient' ? 'patient' : 'doctor'
    const identity = await seedPortalSession(context, portal, {
      user_id: 'synthetic-user-' + account, session_id: 'synthetic-session-' + account,
      ...(portal === 'doctor' ? { provider_id: 'synthetic-provider-' + account } : {}),
    })
    await context.route('**/api/v1/**', route => {
      const request = route.request(), path = new URL(request.url()).pathname
      const ok = (json: unknown) => route.fulfill({ json })
      const fail = (status: number, detail: string) => route.fulfill({ status, headers: { 'X-Request-ID': reference }, json: { detail } })
      if (path.endsWith('/browser-csrf')) return ok({ csrf_token: 'synthetic-csrf' })
      if (path.startsWith('/api/v1/session')) return ok(testSessionTiming(identity))
      if (path.endsWith('/doctor/profile')) return ok({ full_name: 'Synthetic Doctor ' + account, specialty: 'General Medicine' })
      if (path.endsWith('/patient/settings')) return ok({ first_name: 'Synthetic', last_name: 'Patient', emergency_contacts: [] })
      if (path.endsWith('/patient/settings/health-info')) return ok({})
      if (path.endsWith('/profile-image')) return ok({ image: null })
      if (path.endsWith('/patient/medical-records')) return ok({ records: [], timeline: [] })
      if (path.endsWith('/patient/consultation-summary/publications') && portal === 'patient') {
        const records = state.published.revision === 1 ? [original] : [state.published, original]
        const items = records.map(({ id, episode_id, consultation_id, revision, version, language, approved_by, published_at }) =>
          ({ id, episode_id, consultation_id, revision, version, language, approved_by, published_at }))
        return ok({ items, latest_published_revision: state.published.revision, has_more: false, next_before_revision: null })
      }
      const base = '/api/v1' + workspace
      const action = path === base ? 'status' : path === base + '/clinical-record' ? (request.method() === 'GET' ? 'read' : 'save')
        : path === base + '/clinical-record/publish' ? 'publish' : path === base + '/complete' ? 'complete'
          : path === '/api/v1/patient/consultation-summary' ? 'patient' : null
      if (!action) return fail(404, 'No synthetic fixture')
      expect(request.headers()['x-qarevo-session']).toBe(identity.session_id)
      expect(request.headers()['x-qarevo-portal']).toBe(portal)
      state.calls.push(account + '-' + action)
      if (action === 'patient' && portal === 'patient') return ok(state.published)
      if (account !== state.assigned || portal !== 'doctor') return fail(state.deny, privateDetail)
      if (action === 'status') return state.failStatus ? fail(503, 'Temporary outage') : ok({
        consultation: { consultation_id: consultation, episode_id: original.episode_id, patient_name: patient, patient_id: 'synthetic-patient',
          status: 'STARTED', started_at: original.created_at }, can_join_video: false,
      })
      if (action === 'read') return ok({ draft: state.draft, published: state.published })
      if (action === 'complete') return fail(409, 'Unexpected completion')
      const body = request.postDataJSON()
      const current = state.draft ?? state.published
      if (body.record_id !== current.id || body.expected_version !== current.version) return fail(409, 'Record changed. Reload the saved record before editing')
      if (action === 'save') {
        state.draft = { ...original, ...body, authored_by: identity.provider_id, id: correctionId, revision: 2,
          version: (state.draft?.version ?? 0) + 1, approved_by: null, published_at: null }
        state.writes.push(account + '-save')
        return ok(state.draft)
      }
      expect(action).toBe('publish')
      expect(body.reviewed).toBe(true)
      expect(state.draft).not.toBeNull()
      state.published = { ...current, version: current.version + 1, approved_by: identity.provider_id!, published_at: '2030-07-11T08:00:00Z' }
      state.draft = null
      state.writes.push(account + '-publish')
      return state.loseReply ? fail(503, 'Publication response lost') : ok(state.published)
    })
  }
  return { state, connect }
}

const editor = (page: Page) => page.locator('#clinical-record')
const save = (page: Page) => editor(page).getByRole('button', { name: /^(Save draft|Entwurf speichern)$/ })
const publish = (page: Page) => editor(page).getByRole('button', { name: /^(Approve and publish|Freigeben und veröffentlichen)$/ })
const reload = (page: Page) => editor(page).getByRole('button', { name: /^(Reload saved record|Gespeicherten Eintrag neu laden)$/ })

async function begin(page: Page) {
  await page.goto(workspace)
  await editor(page).getByRole('button', { name: /^(Create amendment|Ergänzung anlegen)$/ }).click()
}
async function amend(page: Page, text: string) {
  await editor(page).locator('#record-summary').fill(text)
  await editor(page).locator('#record-amendment').fill(reason)
  await save(page).click()
}
async function closed(page: Page) {
  await expect(editor(page)).toHaveCount(0)
  const alert = page.getByRole('alert').filter({ hasText: /This consultation is unavailable|Diese Sprechstunde ist nicht verfügbar/ })
  await expect(alert).toBeVisible()
  await expect(alert.locator('input[readonly]')).toHaveValue(reference)
  await expect(alert.getByRole('button', { name: /Back to Workspace|Zurück zum Arbeitsbereich/ })).toBeVisible()
  const rendered = await page.locator('body').evaluate(body => (body.textContent ?? '') + Array.from(body.querySelectorAll('input,textarea'), el => (el as HTMLInputElement).value).join())
  const storage = await page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }))
  for (const sentinel of [patient, original.summary, first, second, reason, privateDetail]) {
    expect(rendered).not.toContain(sentinel)
    expect(storage).not.toContain(sentinel)
  }
  await expect(page.getByRole('link', { name: 'View published versions' })).toHaveCount(0)
  await page.keyboard.press('Control+s')
}

test('two isolated clinicians edit across reassignment, then only the reviewed version reaches the patient', async ({ context, page, browser, baseURL }) => {
  const { state, connect } = scenario()
  const b = await browser.newContext({ baseURL, serviceWorkers: 'block' })
  const p = await browser.newContext({ baseURL, serviceWorkers: 'block' })
  try {
    for (const ctx of [b, p]) await ctx.addCookies([{ name: 'qarevo_locale', value: 'en', url: baseURL! }])
    await connect(context, 'a')
    await connect(b, 'b')
    await connect(p, 'patient')
    const other = await b.newPage(), reader = await p.newPage()
    await begin(page)
    state.assigned = 'b'
    await begin(other)
    await amend(other, second)
    await editor(other).getByRole('checkbox').check()
    state.assigned = 'a'
    await amend(page, first)
    await expect(editor(page).getByRole('alert')).toBeVisible()
    await expect(editor(page).locator('#record-summary')).toHaveValue(first)
    await expect(editor(page).getByRole('checkbox')).toBeDisabled()
    await expect(save(page)).toBeDisabled()
    await reload(page).click()
    await page.getByRole('button', { name: 'Keep my text' }).click()
    await expect(editor(page).locator('#record-summary')).toHaveValue(first)
    await reload(page).click()
    await page.getByRole('button', { name: 'Discard and reload' }).click()
    await expect(editor(page).locator('#record-summary')).toHaveValue(second)
    await expect(editor(page).getByRole('checkbox')).not.toBeChecked()
    await amend(page, first)
    await editor(page).getByRole('checkbox').check()
    state.assigned = 'b'
    await publish(other).click()
    await expect(editor(other).getByRole('alert')).toBeVisible()
    await expect(editor(other).getByRole('checkbox')).not.toBeChecked()
    await expect(publish(other)).toBeDisabled()
    await reader.goto('/patient/consultation-summary?consultationId=' + consultation)
    const article = reader.getByRole('article', { name: 'Published consultation summary' })
    await expect(article).toContainText(original.summary)
    await expect(article).not.toContainText(reason)
    await reload(other).click()
    await expect(editor(other).locator('#record-summary')).toHaveValue(first)
    await expect(editor(other).getByRole('checkbox')).not.toBeChecked()
    await editor(other).getByRole('checkbox').check()
    await publish(other).click()
    await expect(editor(other)).toContainText('Published to the patient')
    await reader.reload()
    await expect(article).toContainText(first)
    await expect(article).not.toContainText(second)
    await publish(page).click()
    await closed(page)
    await expect(editor(other)).toContainText(first)
    expect(state.writes).toEqual(['b-save', 'a-save', 'b-publish'])
    expect(state.calls.filter(x => x.endsWith('-publish'))).toEqual(['b-publish', 'b-publish', 'a-publish'])
  } finally { await b.close(); await p.close() }
})

test('a denied read after a lost publication response removes the case without retrying the write', async ({ page, context }) => {
  const { state, connect } = scenario()
  await connect(context, 'a')
  await begin(page)
  await amend(page, first)
  await editor(page).getByRole('checkbox').check()
  state.loseReply = true
  await publish(page).click()
  await expect(editor(page).getByRole('alert')).toContainText('Publication response lost')
  state.assigned = 'b'
  await reload(page).click()
  await closed(page)
  expect(state.writes).toEqual(['a-save', 'a-publish'])
  expect(state.calls.slice(-2)).toEqual(['a-publish', 'a-read'])
  await expectNoSeriousA11yIssues(page, 'light')
  await page.reload()
  await closed(page)
  expect(state.calls.at(-1)).toBe('a-status')
  expect(state.writes).toEqual(['a-save', 'a-publish'])
})

test('a reassigned case returns 404 on status recovery without exposing the last publication', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await presetTheme(context, 'dark')
  await page.setViewportSize({ width: 320, height: 900 })
  const { state, connect } = scenario()
  await connect(context, 'a')
  await begin(page)
  await amend(page, first)
  await editor(page).getByRole('checkbox').check()
  state.failStatus = true
  await publish(page).click()
  const retry = editor(page).getByRole('button', { name: 'Status der Sprechstunde aktualisieren' })
  await expect(retry).toBeVisible()
  state.assigned = 'b'
  state.deny = 404
  await retry.press('Enter')
  await closed(page)
  expect(state.calls.slice(-3)).toEqual(['a-publish', 'a-status', 'a-status'])
  expect(state.writes).toEqual(['a-save', 'a-publish'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectNoSeriousA11yIssues(page, 'dark')
})

for (const action of ['save', 'publish', 'complete'] as const) {
  test('withdrawn access clears the workspace on ' + action, async ({ page, context }) => {
    const { state, connect } = scenario()
    await connect(context, 'a')
    if (action === 'complete') {
      await page.goto(workspace)
      await expect(editor(page).getByRole('button', { name: 'Confirm consultation completion' })).toBeVisible()
    } else await begin(page)
    if (action === 'publish') {
      await amend(page, first)
      await editor(page).getByRole('checkbox').check()
    }
    state.assigned = 'b'
    state.deny = action === 'save' ? 410 : 403
    if (action === 'complete') await editor(page).getByRole('button', { name: 'Confirm consultation completion' }).click()
    else if (action === 'publish') await publish(page).click()
    else await amend(page, first)
    await closed(page)
    expect(state.calls.at(-1)).toBe('a-' + action)
    expect(state.writes).toEqual(action === 'publish' ? ['a-save'] : [])
  })
}
