import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { test, expect, type BrowserContext } from '@playwright/test'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

/**
 * Clinician triage: the physician sees waiting cases in the order of the urgency they set,
 * sets or changes it with a reason, and is told when the screen is out of date. The software
 * never preselects a level. Synthetic data only.
 */
const URGENT = '11111111-1111-4111-8111-111111111111'
const NEW = '22222222-2222-4222-8222-222222222222'
const ROUTINE = '33333333-3333-4333-8333-333333333333'
const CLINICIAN = '44444444-4444-4444-8444-444444444444'

const summary = (id: string, name: string, extra: Record<string, unknown>) => ({
  episode_id: id, patient: { patient_id: null, patient_user_id: `${id.slice(0, 8)}-0000-4000-8000-000000000000`, name, email: null, phone: null },
  consultation_id: null, status: 'upcoming', pack_id: 'patient-booking-intake', pack_version: '1.0.0', flow_type: 'rudimentary',
  matching_mode: 'patient_selects', verification_verified_count: 0, verification_total_count: 0, veo_ready: false, doctor_notes_present: false,
  intake_submitted_at: '2030-07-08T08:15:00Z', chief_complaint: null, duration: null, severity_self_assessment: null, reported_severity: null,
  triage_level: null, triage_assessed_at: null, safety_screen: null, latest_ai_job_id: null, latest_ai_job_status: null, ai_draft_ready: false,
  created_at: '2030-07-08T08:00:00Z', submitted_at: null, expires_at: '2030-08-08T08:00:00Z', ...extra,
})
const assessment = (episode: string, sequence: number, level: string, reason: string | null) => ({
  id: `a${sequence}${episode.slice(1)}`, episode_id: episode, sequence, level, reason, source: 'CLINICIAN', assessed_by: CLINICIAN,
  episode_version: 2, assessed_at: '2030-07-08T09:00:00Z',
})

type State = {
  urgentNew: boolean; listRequests: URLSearchParams[]; posts: Array<{ episode: string; body: Record<string, unknown> }>
  staleOnce: boolean; triageUnavailable: boolean; triage: Record<string, ReturnType<typeof assessment>[]>
}

function queue(state: State) {
  const urgent = summary(URGENT, 'Synthetic Patient A', {
    chief_complaint: 'Synthetic chest tightness', duration: 'Synthetic: since this morning', reported_severity: 'severe',
    triage_level: 'urgent', triage_assessed_at: '2030-07-08T09:00:00Z', safety_screen: { outcome: 'CONTINUE', recorded_at: '2030-07-08T08:05:00Z' },
  })
  const fresh = summary(NEW, 'Synthetic Patient B', {
    chief_complaint: 'Synthetic cough', severity_self_assessment: 4, intake_submitted_at: '2030-07-08T08:30:00Z',
    ...(state.urgentNew ? { triage_level: 'urgent', triage_assessed_at: '2030-07-08T10:00:00Z' } : {}),
  })
  const routine = summary(ROUTINE, 'Synthetic Patient C', { chief_complaint: 'Synthetic rash', triage_level: 'routine', triage_assessed_at: '2030-07-08T09:30:00Z' })
  // The service orders by urgency, then by waiting time: B (08:30) stays behind A (08:15) once both are urgent.
  return { episodes: [urgent, fresh, routine], total_count: 3, filtered_count: 3, page: 1, page_size: 20, has_next: false, has_previous: false, episodes_with_ai_ready: 0, sort: 'triage' }
}

async function prepare(context: BrowserContext, overrides: Partial<State> = {}) {
  const identity = await seedPortalSession(context, 'doctor', { user_id: CLINICIAN })
  const state: State = {
    urgentNew: false, listRequests: [], posts: [], staleOnce: false, triageUnavailable: false,
    triage: { [URGENT]: [assessment(URGENT, 1, 'urgent', 'Synthetic reason: pain at rest')], [NEW]: [], [ROUTINE]: [assessment(ROUTINE, 1, 'routine', null)] },
    ...overrides,
  }
  await context.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname, method = route.request().method()
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ json: { full_name: 'Synthetic Clinician', specialty: 'General Medicine' } })
    if (path === '/api/v1/doctor/episodes') {
      state.listRequests.push(url.searchParams)
      if (state.triageUnavailable) return route.fulfill({ status: 503, json: { detail: { error_code: 'TRIAGE_UNAVAILABLE', message: 'Triage is not available right now. Please try again later' } } })
      return route.fulfill({ json: queue(state) })
    }
    const match = path.match(/^\/api\/v1\/doctor\/episodes\/([0-9a-f-]+)\/triage$/)
    if (match) {
      const episode = match[1], items = state.triage[episode] ?? []
      if (method === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>
        state.posts.push({ episode, body })
        if (state.staleOnce) {
          state.staleOnce = false
          items.unshift(assessment(episode, items.length + 1, 'routine', null))
          return route.fulfill({ status: 409, json: { detail: { error_code: 'TRIAGE_STALE', message: 'Urgency was changed since this page loaded. Reload it before deciding again' } } })
        }
        const saved = assessment(episode, items.length + 1, String(body.level), (body.reason as string | null) ?? null)
        items.unshift(saved)
        if (episode === NEW && body.level === 'urgent') state.urgentNew = true
        return route.fulfill({ status: 201, json: saved })
      }
      return route.fulfill({ json: { current: items[0] ?? null, history: items.slice(1), latest_sequence: items[0]?.sequence ?? 0 } })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic record' } })
  })
  return state
}

test('waiting cases show what the patient reported, ordered by the urgency the physician set', async ({ page, context }) => {
  const state = await prepare(context)
  await presetTheme(context, 'dark')
  await page.goto('/doctor/triage')
  await expect(page.getByRole('heading', { name: 'Triage', level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Triage' }).first()).toHaveAttribute('aria-current', 'page')
  expect(state.listRequests[0].get('sort')).toBe('triage')
  expect(state.listRequests[0].get('open_only')).toBe('true')

  const cases = page.getByRole('list', { name: 'Waiting cases' }).getByRole('article')
  await expect(cases).toHaveCount(3)
  await expect(cases.nth(0).getByRole('heading')).toHaveText('Synthetic Patient A')
  await expect(cases.nth(0)).toContainText('Urgent – see first')
  await expect(cases.nth(1)).toContainText('Not assessed yet')
  await expect(cases.nth(2)).toContainText('As booked')
  const first = cases.nth(0)
  const value = (label: string) => first.locator('dt', { hasText: label }).locator('xpath=following-sibling::dd[1]')
  await expect(value('Duration')).toHaveText('Synthetic: since this morning')
  await expect(value('Severity')).toHaveText('Severe')
  await expect(value('Safety check')).toContainText('No warning signs reported')
  await expect(cases.nth(1).locator('dt', { hasText: 'Severity' }).locator('xpath=following-sibling::dd[1]')).toHaveText('4/10 (self-rated)')
  await expect(cases.nth(1).locator('dt', { hasText: 'Safety check' }).locator('xpath=following-sibling::dd[1]')).toHaveText('No safety check recorded before this case')
  await expect(first.getByRole('link', { name: 'Open case' })).toHaveAttribute('href', `/doctor/episodes/${URGENT}`)
  await expectNoSeriousA11yIssues(page, 'dark')
})

test('the physician sets an urgency with a reason and the queue is sorted again', async ({ page, context }) => {
  const state = await prepare(context)
  await page.goto('/doctor/triage')
  const target = page.getByRole('article').filter({ hasText: 'Synthetic Patient B' })
  await target.getByRole('button', { name: 'Set urgency' }).click()
  await expect(target.getByRole('button', { name: 'Close' })).toHaveAttribute('aria-expanded', 'true')
  const panel = target.getByRole('region', { name: 'Urgency' })
  await expect(panel.getByText('This case has not been assessed yet.')).toBeVisible()
  // Nothing is preselected: the level is always the physician's own choice.
  for (const name of ['Urgent – see first', 'Needs in-person care', 'As booked']) await expect(panel.getByRole('radio', { name: new RegExp(name) })).not.toBeChecked()

  await panel.getByRole('button', { name: 'Save urgency' }).click()
  await expect(panel.getByRole('alert')).toHaveText('Choose an urgency level.')
  await panel.getByRole('radio', { name: /Urgent – see first/ }).check()
  await expect(panel.getByLabel('Reason (required)')).toBeVisible()
  await panel.getByRole('button', { name: 'Save urgency' }).click()
  await expect(panel.getByRole('alert')).toHaveText('Give a short reason for this urgency.')
  await expect(panel.getByLabel('Reason (required)')).toHaveAttribute('aria-invalid', 'true')
  expect(state.posts).toHaveLength(0)

  await panel.getByLabel('Reason (required)').fill('  Synthetic reason: breathless when talking  ')
  await expect(panel.getByText('45 of 500 characters. Visible only to the treating physician.')).toBeVisible()
  await panel.getByRole('button', { name: 'Save urgency' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Urgency saved for Synthetic Patient B. The list has been sorted again.' })).toBeVisible()
  expect(state.posts).toEqual([{ episode: NEW, body: { level: 'urgent', reason: 'Synthetic reason: breathless when talking', expected_sequence: 0 } }])
  await expect(page.getByRole('article').filter({ hasText: 'Synthetic Patient B' })).toContainText('Urgent – see first')
  expect(state.listRequests.length).toBeGreaterThanOrEqual(2)
})

test('a decision made on an outdated screen is refused and the physician reloads before deciding again', async ({ page, context }) => {
  const state = await prepare(context, { staleOnce: true })
  await page.goto('/doctor/triage')
  const target = page.getByRole('article').filter({ hasText: 'Synthetic Patient A' })
  await target.getByRole('button', { name: 'Change urgency' }).click()
  const panel = target.getByRole('region', { name: 'Urgency' })
  await expect(panel.getByText('Synthetic reason: pain at rest')).toBeVisible()
  await panel.getByRole('radio', { name: /Needs in-person care/ }).check()
  await panel.getByLabel('Reason (required)').fill('Synthetic reason: needs examination')
  await panel.getByRole('button', { name: 'Save urgency' }).click()
  await expect(panel.getByRole('alert')).toContainText('Urgency was changed since this page loaded.')
  expect(state.posts[0].body.expected_sequence).toBe(1)
  await panel.getByRole('button', { name: 'Reload' }).click()
  await expect(panel.getByText('1 earlier decision')).toBeVisible()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await panel.getByRole('radio', { name: /Needs in-person care/ }).check()
  await panel.getByLabel('Reason (required)').fill('Synthetic reason: needs examination')
  await panel.getByRole('button', { name: 'Save urgency' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Urgency saved for Synthetic Patient A.' })).toBeVisible()
  expect(state.posts[1].body.expected_sequence).toBe(2)
})

test('when triage is unavailable the page says so and offers to try again', async ({ page, context }) => {
  const state = await prepare(context, { triageUnavailable: true })
  await page.goto('/doctor/triage')
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Triage is not available right now.')
  state.triageUnavailable = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('article')).toHaveCount(3)
})

test.describe('in German', () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  })

  test('the queue, the levels and the refusals read in German', async ({ page, context }) => {
    await prepare(context, { staleOnce: true })
    await page.goto('/doctor/triage')
    await expect(page.getByRole('heading', { name: 'Triage', level: 1 })).toBeVisible()
    const cases = page.getByRole('list', { name: 'Wartende Fälle' }).getByRole('article')
    await expect(cases.nth(0)).toContainText('Dringend – zuerst')
    await expect(cases.nth(0)).toContainText('Keine Warnzeichen angegeben')
    await expect(cases.nth(0)).toContainText('Schwer')
    await expect(cases.nth(1)).toContainText('Noch nicht eingeschätzt')
    await expect(cases.nth(1)).toContainText('4/10 (Selbsteinschätzung)')
    await cases.nth(1).getByRole('button', { name: 'Dringlichkeit festlegen' }).click()
    const panel = cases.nth(1).getByRole('region', { name: 'Dringlichkeit' })
    await panel.getByRole('radio', { name: /Wie gebucht/ }).check()
    await expect(panel.getByLabel('Begründung (optional)')).toBeVisible()
    await panel.getByRole('button', { name: 'Dringlichkeit speichern' }).click()
    await expect(panel.getByRole('alert')).toContainText('Die Dringlichkeit wurde geändert, seit diese Seite geladen wurde.')
    await expect(panel.getByRole('button', { name: 'Neu laden' })).toBeVisible()
    await expectNoSeriousA11yIssues(page, 'light')
  })
})

test('the case page shows the urgency panel, and a closed case keeps its history read-only', async ({ page, context }) => {
  const state = await prepare(context)
  await context.route(`**/api/v1/doctor/episodes/${URGENT}/clinical-context`, route => route.fulfill({ json: {
    episode: { ...queue(state).episodes[0], status: 'care_completed' }, intake: null, ai_available: false, ai_error: null, field_values: [], ai_drafts: [],
  } }))
  await context.route(`**/api/v1/doctor/episodes/${URGENT}/timeline`, route => route.fulfill({ json: { episode_id: URGENT, total_count: 0, events: [] } }))
  await page.goto(`/doctor/episodes/${URGENT}`)
  const panel = page.getByRole('region', { name: 'Urgency' })
  await expect(panel.getByRole('heading', { name: 'Urgency', level: 2 })).toBeVisible()
  await expect(panel).toContainText('Urgent – see first')
  await expect(panel).toContainText('Synthetic reason: pain at rest')
  await expect(panel.getByText('Urgency can no longer be changed for this case.')).toBeVisible()
  await expect(panel.getByRole('radio')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: 'Save urgency' })).toHaveCount(0)
  expect(state.posts).toHaveLength(0)
  await expectNoSeriousA11yIssues(page, 'light')
})
