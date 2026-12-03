import { test, expect, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming, type TestPortal } from './helpers/portal-session'

/**
 * Message lists show times on the Berlin clock in the reader's language, from the API's ISO fields. The
 * server's English UTC labels ("8:00 AM") appear only when an older API sends no ISO time. Synthetic data.
 */
const NOW = new Date('2030-07-10T12:00:00Z') // 14:00 in Berlin (summer time)
const TODAY = '2030-07-10T08:00:00Z' // 10:00 in Berlin
const LAST_WEEK = '2030-07-03T08:00:00Z'

const conversation = (id: string, name: string, at: string | null, label: string, extra: Record<string, unknown> = {}) => ({
  id, contactId: `contact-${id}`, contactName: name, contactRole: 'General Medicine', contactType: 'Physician',
  isOnline: false, presence: 'offline', lastSeenLabel: 'Last seen 5 min ago', isPinned: false, lastMessage: `Synthetic note ${id}`,
  lastMessageTime: label, lastMessageAt: at, unreadCount: 0, context: null,
  messages: [{ id: `m-${id}`, senderId: `contact-${id}`, type: 'text', text: `Synthetic note ${id}`, timestamp: label, sentAt: at, isRead: true }],
  ...extra,
})

async function prepare(context: BrowserContext, portal: TestPortal, conversations: unknown[], locale: 'de' | 'en', baseURL: string) {
  await context.addCookies([{ name: 'qarevo_locale', value: locale, url: baseURL }])
  const identity = await seedPortalSession(context, portal)
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === '/api/v1/patient/messages/contacts') return route.fulfill({ json: { contacts: [] } })
    if (path === `/api/v1/${portal}/messages`) return route.fulfill({ json: { conversations, total_count: conversations.length, page: 1, page_size: 20, has_next: false, has_previous: false } })
    if (path.endsWith('/read')) return route.fulfill({ json: conversations[0] })
    if (path === '/api/v1/doctor/profile') return route.fulfill({ json: { full_name: 'Synthetic Clinician', specialty: 'General Medicine' } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
}

test('a German physician sees message times on the Berlin clock, not the server label', async ({ page, context, baseURL }) => {
  await page.clock.install({ time: NOW })
  await prepare(context, 'doctor', [conversation('a', 'Synthetic Patient', TODAY, '8:00 AM', { contactType: 'Patient', contactRole: 'Patient' })], 'de', baseURL!)
  await page.goto('/doctor/messages')
  await expect(page.getByRole('main').getByText('10:00').first()).toBeVisible()
  await expect(page.getByRole('main').getByText('8:00 AM')).toHaveCount(0)
})

test('an English patient sees the day for older messages and how long ago the physician was seen', async ({ page, context, baseURL }) => {
  await page.clock.install({ time: NOW })
  await prepare(context, 'patient', [
    conversation('a', 'Dr. Synthetic Physician', LAST_WEEK, 'Jul 3', { lastSeenAt: '2030-07-10T11:55:00Z' }),
  ], 'en', baseURL!)
  await page.goto('/patient/messages')
  const main = page.getByRole('main')
  await expect(main.getByText('3 Jul').first()).toBeVisible()
  // Presence shows in the contact details, which open from the thread header.
  await main.getByRole('button', { name: 'Details', exact: true }).click()
  await expect(main.getByText('Last seen 5 minutes ago').filter({ visible: true })).toHaveCount(1)
  await expect(main.getByText('Last seen 5 min ago')).toHaveCount(0)
})

test('a German patient reads last seen and dates in German', async ({ page, context, baseURL }) => {
  await page.clock.install({ time: NOW })
  await prepare(context, 'patient', [
    conversation('a', 'Dr. Synthetic Physician', LAST_WEEK, 'Jul 3', { lastSeenAt: '2030-07-08T09:00:00Z' }),
  ], 'de', baseURL!)
  await page.goto('/patient/messages')
  const main = page.getByRole('main')
  await expect(main.getByText('3. Juli').first()).toBeVisible()
  await main.getByRole('button', { name: 'Details', exact: true }).click()
  await expect(main.getByText('Zuletzt aktiv am 8. Juli').filter({ visible: true })).toHaveCount(1)
})

test('an older API without ISO times still shows its own label', async ({ page, context, baseURL }) => {
  await page.clock.install({ time: NOW })
  await prepare(context, 'doctor', [conversation('a', 'Synthetic Patient', null, '9:00 AM', { contactType: 'Patient', contactRole: 'Patient' })], 'en', baseURL!)
  await page.goto('/doctor/messages')
  await expect(page.getByRole('main').getByText('9:00 AM').first()).toBeVisible()
})
