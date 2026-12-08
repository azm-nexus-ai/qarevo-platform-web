import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { seedPortalSession, testSessionTiming, type TestPortal } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

/**
 * Older physician and administrator pages with synthetic data: no serious WCAG 2.1 AA issues in either
 * theme, and no sideways scrolling on a 320px phone. Synthetic data only.
 */
const NOW = '2030-07-10T08:00:00Z'
// The API formats message times itself ("9:00 AM", "Jul 10"), so the fixture does too.
const message = (id: string, senderId: string, text: string, isRead: boolean) => ({ id, senderId, type: 'text', text, timestamp: '9:00 AM', isRead })
const CONVERSATIONS = { conversations: [{
  id: 'synthetic-conversation', contactId: 'synthetic-patient', contactName: 'Synthetic Patient', contactRole: 'Patient', contactType: 'Patient',
  isOnline: false, presence: 'offline', lastSeenLabel: null, isPinned: false, lastMessage: 'Synthetic question about the follow-up.',
  lastMessageTime: '9:00 AM', unreadCount: 1, context: null,
  messages: [message('m1', 'synthetic-patient', 'Synthetic question about the follow-up.', false), message('m2', 'synthetic-clinician', 'Synthetic answer.', true)],
}], total_count: 1, page: 1, page_size: 20, has_next: false, has_previous: false }
const SETTINGS = {
  user_id: 'synthetic-clinician', provider_id: 'synthetic-doctor-provider', email: 'clinician@example.test', phone: null,
  email_notifications: true, sms_notifications: false, push_notifications: true, weekly_reports: false,
  working_hours_start: '09:00', working_hours_end: '17:00', available_days: ['Mon', 'Tue'], two_factor_enabled: false,
}
const SECURITY = { password_change_available: true, mfa: { available: false, enabled: false, method: null, message: 'Not configured for this synthetic test.' }, sessions: [], sessions_total: 0 }
const exception = (id: string, severity: string, status: string) => ({ id, type: 'notification_failed', severity, source: 'synthetic-source', source_type: 'consultation', status, created_at: NOW, details: {} })
// The API reports statuses and severities in upper case.
const EXCEPTIONS = { exceptions: [exception('e1', 'CRITICAL', 'PENDING'), exception('e2', 'HIGH', 'IN_PROGRESS'), exception('e3', 'MEDIUM', 'RESOLVED'), exception('e4', 'LOW', 'CLOSED')], total: 4, limit: 20, offset: 0 }
const STATS = { total: 4, by_status: { PENDING: 1, IN_PROGRESS: 1, RESOLVED: 1, CLOSED: 1 }, by_severity: { CRITICAL: 1, HIGH: 1, MEDIUM: 1, LOW: 1 }, by_type: { notification_failed: 4 } }
// The API identifies settings by `id`, uses upper-case categories and hides sensitive values.
const config = (n: number, key: string, category: string, value: unknown, sensitive = false) => ({ id: `cccccccc-0000-4000-8000-00000000000${n}`, key,
  value: sensitive ? null : value, description: 'Synthetic setting', category, is_sensitive: sensitive, created_at: NOW, updated_at: null })
const CONFIGS = { configs: [config(1, 'booking.window_days', 'LIMIT', 30), config(2, 'features.voice_search', 'FEATURE_FLAG', false),
  config(3, 'email.relay_password', 'INTEGRATION', null, true)], total: 3, limit: 100, offset: 0 }

async function prepare(context: BrowserContext, portal: TestPortal) {
  const identity = await seedPortalSession(context, portal, portal === 'doctor' ? { user_id: 'synthetic-clinician' } : {})
  await context.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === '/api/v1/doctor/profile') return route.fulfill({ json: { full_name: 'Synthetic Clinician', specialty: 'General Medicine' } })
    if (path === '/api/v1/doctor/messages') return route.fulfill({ json: CONVERSATIONS })
    if (path === '/api/v1/doctor/settings') return route.fulfill({ json: SETTINGS })
    if (path === '/api/v1/security') return route.fulfill({ json: SECURITY })
    if (path === '/api/v1/admin/exceptions/stats/summary') return route.fulfill({ json: STATS })
    if (path === '/api/v1/admin/exceptions') return route.fulfill({ json: EXCEPTIONS })
    if (path === '/api/v1/admin/system-config') return route.fulfill({ json: CONFIGS })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
}

const PAGES: { portal: TestPortal; path: string; ready: (page: Page) => Promise<void> }[] = [
  { portal: 'doctor', path: '/doctor/messages', ready: page => expect(page.getByText('Synthetic Patient').first()).toBeVisible() },
  { portal: 'doctor', path: '/doctor/settings', ready: async page => {
    await expect(page.getByRole('switch', { name: 'Email notifications for new appointments' })).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('switch', { name: 'SMS reminders for scheduled consultations' })).toHaveAttribute('aria-checked', 'false')
    await expect(page.getByRole('button', { name: 'Mon' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('textbox', { name: 'Email Address' })).toHaveValue('clinician@example.test')
  } },
  { portal: 'admin', path: '/admin/exceptions', ready: page => expect(page.getByText('synthetic-source').first()).toBeVisible() },
  { portal: 'admin', path: '/admin/system-config', ready: page => expect(page.getByText('booking.window_days')).toBeVisible() },
]

for (const { portal, path, ready } of PAGES) {
  for (const theme of ['light', 'dark'] as const) {
    test(`${path} has no serious accessibility issues (${theme})`, async ({ page, context }) => {
      await presetTheme(context, theme)
      await prepare(context, portal)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(path)
      await ready(page)
      await expectNoSeriousA11yIssues(page, theme)
    })
  }
  test(`${path} fits a 320px phone`, async ({ page, context }) => {
    await prepare(context, portal)
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(path)
    await ready(page)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  })
}
