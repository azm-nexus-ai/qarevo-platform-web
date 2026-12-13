import { test, expect, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming, type TestPortal } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

/**
 * An empty list says what is missing, why, and offers the next step; a search or filter that hides
 * everything offers a way back. Synthetic data only.
 */
const message = (id: string, senderId: string, text: string) => ({ id, senderId, type: 'text', text, timestamp: '9:00 AM', isRead: true })
const conversation = (contactType: 'Doctor' | 'Patient', contactName: string) => ({
  id: 'synthetic-conversation', contactId: 'synthetic-contact', contactName, contactRole: contactType, contactType,
  isOnline: false, presence: 'offline', lastSeenLabel: null, isPinned: false, lastMessage: 'Synthetic follow-up question.',
  lastMessageTime: '9:00 AM', unreadCount: 0, context: null, messages: [message('m1', 'synthetic-contact', 'Synthetic follow-up question.')],
})
const page1 = { page: 1, page_size: 20, has_next: false, has_previous: false }

async function prepare(context: BrowserContext, portal: TestPortal, fixtures: Record<string, unknown>) {
  const identity = await seedPortalSession(context, portal)
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path in fixtures) return route.fulfill({ json: fixtures[path] })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
}

test('a patient without conversations learns how messages start and can find a doctor', async ({ page, context }) => {
  await prepare(context, 'patient', { '/api/v1/patient/messages': { conversations: [], total_count: 0, ...page1 }, '/api/v1/patient/messages/contacts': { contacts: [] } })
  await presetTheme(context, 'dark')
  await page.goto('/patient/messages')
  await expect(page.getByText('No conversations yet', { exact: true })).toBeVisible()
  await expect(page.getByText(/You can start a message after a doctor is connected/).first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Find a doctor', exact: true })).toHaveAttribute('href', '/patient/find-doctor')
  await expectNoSeriousA11yIssues(page, 'dark')
})

test('a patient whose search hides every conversation can show them all again', async ({ page, context }) => {
  await prepare(context, 'patient', { '/api/v1/patient/messages': { conversations: [conversation('Doctor', 'Dr. Synthetic Clinician')], total_count: 1, ...page1 }, '/api/v1/patient/messages/contacts': { contacts: [] } })
  await page.goto('/patient/messages')
  await expect(page.getByText('Dr. Synthetic Clinician').first()).toBeVisible()
  await page.getByPlaceholder('Search names or messages…').fill('no such synthetic text')
  await expect(page.getByText('No conversations match this search or filter.')).toBeVisible()
  await page.getByRole('button', { name: 'Show all conversations' }).click()
  await expect(page.getByPlaceholder('Search names or messages…')).toHaveValue('')
  await expect(page.getByText('Dr. Synthetic Clinician').first()).toBeVisible()
})

test('a physician without conversations sees why the list is empty, in German too', async ({ page, context, baseURL }) => {
  await prepare(context, 'doctor', { '/api/v1/doctor/messages': { conversations: [], total_count: 0, ...page1 } })
  await page.goto('/doctor/messages')
  await expect(page.getByText('No patient conversations yet', { exact: true })).toBeVisible()
  await expect(page.getByText('Patient conversations will appear here once they message you.').first()).toBeVisible()
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await page.reload()
  await expect(page.getByText('Noch keine Unterhaltungen mit Patientinnen und Patienten', { exact: true })).toBeVisible()
})

test('a physician whose search hides every conversation can show them all again', async ({ page, context }) => {
  await prepare(context, 'doctor', { '/api/v1/doctor/messages': { conversations: [conversation('Patient', 'Synthetic Patient')], total_count: 1, ...page1 } })
  await page.goto('/doctor/messages')
  await expect(page.getByText('Synthetic Patient').first()).toBeVisible()
  await page.getByPlaceholder('Search patients or messages…').fill('no such synthetic text')
  await expect(page.getByText('No conversations match this search or filter.')).toBeVisible()
  await page.getByRole('button', { name: 'Show all conversations' }).click()
  await expect(page.getByText('Synthetic Patient').first()).toBeVisible()
})

test('a physician without patients is pointed to bookability; an empty search can be cleared', async ({ page, context }) => {
  const empty = { patients: [], total_count: 0, page: 1, page_size: 10, has_next: false, has_previous: false }
  await prepare(context, 'doctor', { '/api/v1/doctor/patients': empty, '/api/v1/doctor/patients/search': empty })
  await presetTheme(context, 'dark')
  await page.goto('/doctor/patients')
  await expect(page.getByText('No patients yet', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Check bookability' })).toHaveAttribute('href', '/doctor/dashboard#bookability-title')
  await expectNoSeriousA11yIssues(page, 'dark')
  await page.getByPlaceholder('Search patients…').fill('Synthetic')
  await expect(page.getByText('No patients match this search.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear search' }).click()
  await expect(page.getByPlaceholder('Search patients…')).toHaveValue('')
  await expect(page.getByText('No patients yet', { exact: true })).toBeVisible()
})

test('an administrator whose filters hide everyone can clear them', async ({ page, context }) => {
  const owner = { id: 'synthetic-owner', user_id: 'synthetic-owner-user', full_name: 'Synthetic Owner', email: 'owner@example.test', role: 'super_admin', status: 'ACTIVE' }
  const identity = await seedPortalSession(context, 'admin')
  await context.route('**/api/v1/**', route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (url.pathname.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (url.pathname === '/api/v1/admin/admin-users/search') {
      const rows = route.request().postDataJSON()?.search ? [] : [owner]
      return route.fulfill({ json: { admin_users: rows, total: rows.length, limit: 50, offset: 0, can_manage: true, current_admin_id: 'synthetic-owner' } })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  await page.goto('/admin/admin-users')
  await expect(page.getByRole('heading', { name: 'Synthetic Owner (you)' })).toBeVisible()
  await page.getByRole('searchbox').fill('nobody')
  await expect(page.getByText('No administrators match these filters.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByRole('heading', { name: 'Synthetic Owner (you)' })).toBeVisible()
})

test('the patient directory keeps its search box while results load, and an outage can be retried', async ({ page, context }) => {
  const empty = { patients: [], total_count: 0, page: 1, page_size: 10, has_next: false, has_previous: false }
  const identity = await seedPortalSession(context, 'doctor')
  let listCalls = 0
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await context.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === '/api/v1/doctor/patients') return ++listCalls === 1 ? route.fulfill({ status: 503, json: { detail: 'Synthetic outage.' } }) : route.fulfill({ json: empty })
    if (path === '/api/v1/doctor/patients/search') { await held; return route.fulfill({ json: empty }) }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  await page.goto('/doctor/patients')
  await expect(page.getByRole('alert').filter({ hasText: 'Unable to load patients right now.' })).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('No patients yet', { exact: true })).toBeVisible()
  const search = page.getByPlaceholder('Search patients…')
  await search.pressSequentially('Syn')
  try {
    await expect(page.getByRole('status').filter({ hasText: 'Loading patients…' })).toHaveCount(1)
    await expect(search).toBeFocused()
  } finally { release() }
  await expect(page.getByText('No patients match this search.')).toBeVisible()
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('Syn')
})
