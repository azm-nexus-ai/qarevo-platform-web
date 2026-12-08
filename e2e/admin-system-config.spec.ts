import { test, expect, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'

/**
 * System settings follow the API contract: `id` identifies a setting, categories are FEATURE_FLAG,
 * LIMIT and INTEGRATION, values keep their JSON type, sensitive values come back hidden and can't be
 * deleted, and creating a key that exists would replace it, so the page checks first. Synthetic data only.
 */
type Config = { id: string; key: string; value: unknown; description: string | null; category: string; is_sensitive: boolean; updated_by: string | null; created_at: string; updated_at: string | null }
const config = (n: number, key: string, value: unknown, category: string, description: string | null, sensitive = false): Config =>
  ({ id: `cccccccc-0000-4000-8000-00000000000${n}`, key, value, description, category, is_sensitive: sensitive, updated_by: null, created_at: '2026-11-02T09:15:00', updated_at: null })
const CATEGORIES = ['FEATURE_FLAG', 'LIMIT', 'INTEGRATION']

async function prepare(context: BrowserContext, options: { failList?: number; forbidWrites?: boolean } = {}) {
  const identity = await seedPortalSession(context, 'admin')
  const state = {
    items: [
      config(1, 'maintenance_mode', false, 'FEATURE_FLAG', 'Put the platform into maintenance mode'),
      config(2, 'max_daily_appointments', 100, 'LIMIT', 'Maximum appointments allowed per day'),
      config(3, 'video.allowed_regions', ['eu-central-1'], 'INTEGRATION', null),
      config(4, 'payments.webhook_secret', 'synthetic-secret', 'INTEGRATION', 'Synthetic signing secret', true),
    ],
    listQueries: [] as string[], writes: [] as { method: string; path: string; body: unknown }[], failList: options.failList ?? 0,
  }
  const shown = (item: Config) => ({ ...item, value: item.is_sensitive ? null : item.value })
  await context.route('**/api/v1/**', route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method()
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === '/api/v1/admin/system-config' && method === 'GET') {
      state.listQueries.push(url.search)
      if (state.failList > 0) { state.failList -= 1; return route.fulfill({ status: 503, json: { detail: 'Synthetic outage' } }) }
      const category = url.searchParams.get('category'), search = (url.searchParams.get('search') ?? '').toLowerCase()
      if (category && !CATEGORIES.includes(category)) return route.fulfill({ status: 400, json: { detail: 'invalid config category' } })
      const items = state.items.filter(item => (!category || item.category === category)
        && (!search || item.key.includes(search) || (item.description ?? '').toLowerCase().includes(search)))
      return route.fulfill({ json: { total: items.length, limit: Number(url.searchParams.get('limit')), offset: 0, configs: items.map(shown) } })
    }
    const body = request.postData() ? JSON.parse(request.postData()!) : null
    if (method !== 'GET') {
      state.writes.push({ method, path, body })
      if (options.forbidWrites) return route.fulfill({ status: 403, json: { detail: 'Super or operations administrator access required' } })
    }
    if (path === '/api/v1/admin/system-config' && method === 'POST') {
      if (!CATEGORIES.includes(body.category)) return route.fulfill({ status: 400, json: { detail: 'invalid config category' } })
      const created = { ...config(9, body.key, body.value, body.category, body.description, body.is_sensitive) }
      state.items.push(created)
      return route.fulfill({ status: 201, json: shown(created) })
    }
    const match = /^\/api\/v1\/admin\/system-config\/([^/]+)$/.exec(path)
    if (match && method === 'GET') {
      const item = state.items.find(entry => entry.key === decodeURIComponent(match[1]))
      return item ? route.fulfill({ json: shown(item) }) : route.fulfill({ status: 404, json: { detail: `System config '${match[1]}' not found` } })
    }
    if (match) {
      const item = state.items.find(entry => entry.id === match[1])
      if (!item) return route.fulfill({ status: 422, json: { detail: 'Invalid id' } })
      if (method === 'PUT') { Object.assign(item, body, { updated_at: '2026-12-08T10:30:00' }); return route.fulfill({ json: shown(item) }) }
      if (method === 'DELETE') {
        if (item.is_sensitive) return route.fulfill({ status: 400, json: { detail: 'sensitive configs cannot be deleted' } })
        state.items = state.items.filter(entry => entry !== item)
        return route.fulfill({ json: { deleted: true, id: item.id } })
      }
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  return state
}

test('settings show typed values and API categories; filters and search use the API values', async ({ page, context }) => {
  await presetTheme(context, 'dark')
  const state = await prepare(context)
  await page.goto('/admin/system-config')
  await expect(page.getByRole('heading', { name: 'System configuration', level: 1 })).toBeVisible()
  const items = page.getByRole('list', { name: 'Settings' }).getByRole('listitem')
  await expect(items).toHaveCount(4)
  await expect(page.getByText('4 settings')).toBeVisible()
  const flag = items.filter({ hasText: 'maintenance_mode' })
  await expect(flag).toContainText('Feature switch')
  await expect(flag).toContainText('Off')
  await expect(items.filter({ hasText: 'max_daily_appointments' })).toContainText('100')
  await expect(items.filter({ hasText: 'video.allowed_regions' })).toContainText('["eu-central-1"]')
  await expect(items.filter({ hasText: 'video.allowed_regions' })).toContainText('No description')
  const secret = items.filter({ hasText: 'payments.webhook_secret' })
  await expect(secret).toContainText('Hidden')
  await expect(secret).not.toContainText('synthetic-secret')
  await expect(secret.getByRole('button', { name: 'Edit payments.webhook_secret' })).toBeVisible()
  await expect(secret.getByRole('button', { name: /Delete/ })).toHaveCount(0)
  await expectNoSeriousA11yIssues(page, 'dark')

  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'Limit' })
  await expect(items).toHaveCount(1)
  await expect(items.first()).toContainText('max_daily_appointments')
  expect(state.listQueries.at(-1)).toContain('category=LIMIT')

  await page.getByLabel('Category', { exact: true }).selectOption({ label: 'All categories' })
  await page.getByLabel('Search by key or description').fill('maintenance')
  await expect(items).toHaveCount(1)
  await expect(items.first()).toContainText('maintenance_mode')
  await page.getByLabel('Search by key or description').fill('nothing-matches')
  await expect(page.getByText('No settings match this search.')).toBeVisible()
})

test('adding a setting checks the key, the value type and refuses to replace an existing key', async ({ page, context }) => {
  const state = await prepare(context)
  await page.goto('/admin/system-config')
  await expect(page.getByRole('list', { name: 'Settings' }).getByRole('listitem')).toHaveCount(4)
  await page.getByRole('button', { name: 'Add setting' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a setting' })
  await expect(dialog.getByLabel('Key')).toBeFocused()
  await expectNoSeriousA11yIssues(page)

  await dialog.getByRole('button', { name: 'Add setting' }).click()
  await expect(dialog.getByText('Enter a key.')).toBeVisible()
  await dialog.getByLabel('Key').fill('Bad Key')
  await dialog.getByRole('button', { name: 'Add setting' }).click()
  await expect(dialog.getByText(/Use only lower-case letters/)).toBeVisible()
  await expect(dialog.getByLabel('Key')).toBeFocused()

  await dialog.getByLabel('Key').fill('maintenance_mode')
  await dialog.getByRole('button', { name: 'Add setting' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('A setting with this key already exists. Edit that setting instead.')
  expect(state.writes).toHaveLength(0)

  await dialog.getByLabel('Key').fill('booking.window_days')
  await dialog.getByLabel('Category').selectOption({ label: 'Limit' })
  await dialog.getByLabel('Type of value').selectOption({ label: 'Number' })
  await dialog.getByLabel('Value', { exact: true }).fill('thirty')
  await dialog.getByRole('button', { name: 'Add setting' }).click()
  await expect(dialog.getByText('Enter a number, for example 100 or 2.5.')).toBeVisible()
  await expect(dialog.getByLabel('Value', { exact: true })).toBeFocused()
  await dialog.getByLabel('Value', { exact: true }).fill('30')
  await dialog.getByLabel('Description').fill('Synthetic booking window')
  await dialog.getByRole('button', { name: 'Add setting' }).click()

  await expect(dialog).toBeHidden()
  await expect(page.getByRole('status')).toHaveText('booking.window_days was added.')
  expect(state.writes).toEqual([{ method: 'POST', path: '/api/v1/admin/system-config',
    body: { key: 'booking.window_days', value: 30, description: 'Synthetic booking window', category: 'LIMIT', is_sensitive: false } }])
  await expect(page.getByRole('list', { name: 'Settings' }).getByRole('listitem').filter({ hasText: 'booking.window_days' })).toContainText('30')
})

test('editing sends only what the API accepts and keeps a hidden value unless a new one is entered', async ({ page, context }) => {
  const state = await prepare(context)
  await page.goto('/admin/system-config')
  const items = page.getByRole('list', { name: 'Settings' }).getByRole('listitem')

  const edit = items.filter({ hasText: 'maintenance_mode' }).getByRole('button', { name: 'Edit maintenance_mode' })
  await edit.click()
  let dialog = page.getByRole('dialog', { name: 'Edit maintenance_mode' })
  await expect(dialog.getByRole('radio', { name: 'Off' })).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(edit).toBeFocused()

  await edit.click()
  await dialog.getByRole('radio', { name: 'On' }).check()
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('status')).toHaveText('Changes to maintenance_mode were saved.')
  await expect(items.filter({ hasText: 'maintenance_mode' })).toContainText('On')
  expect(state.writes.at(-1)).toEqual({ method: 'PUT', path: '/api/v1/admin/system-config/cccccccc-0000-4000-8000-000000000001',
    body: { description: 'Put the platform into maintenance mode', category: 'FEATURE_FLAG', is_sensitive: false, value: true } })

  await items.filter({ hasText: 'video.allowed_regions' }).getByRole('button', { name: 'Edit video.allowed_regions' }).click()
  dialog = page.getByRole('dialog', { name: 'Edit video.allowed_regions' })
  await expect(dialog.getByLabel('Type of value')).toHaveValue('json')
  await dialog.getByLabel('Value', { exact: true }).fill('["eu-central-1", ')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog.getByText("This isn't valid JSON. Check brackets, quotes and commas.")).toBeVisible()
  await dialog.getByLabel('Value', { exact: true }).fill('["eu-central-1", "eu-west-1"]')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog).toBeHidden()
  expect((state.writes.at(-1)!.body as { value: unknown }).value).toEqual(['eu-central-1', 'eu-west-1'])

  await items.filter({ hasText: 'payments.webhook_secret' }).getByRole('button', { name: 'Edit payments.webhook_secret' }).click()
  dialog = page.getByRole('dialog', { name: 'Edit payments.webhook_secret' })
  await expect(dialog.getByText('The current value is hidden. Leave this empty to keep it.')).toBeVisible()
  await expect(dialog.getByLabel('Treat as sensitive')).toBeChecked()
  await expect(dialog.getByLabel('Value', { exact: true })).toHaveValue('')
  await dialog.getByLabel('Description').fill('Synthetic signing secret, rotated')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog).toBeHidden()
  expect(state.writes.at(-1)!.body).toEqual({ description: 'Synthetic signing secret, rotated', category: 'INTEGRATION', is_sensitive: true })
  expect(state.items.find(item => item.key === 'payments.webhook_secret')!.value).toBe('synthetic-secret')
})

test('deleting asks first, keeps focus on the page and leaves sensitive settings alone', async ({ page, context }) => {
  const state = await prepare(context)
  await page.goto('/admin/system-config')
  const items = page.getByRole('list', { name: 'Settings' }).getByRole('listitem')
  await items.filter({ hasText: 'maintenance_mode' }).getByRole('button', { name: 'Delete maintenance_mode' }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete maintenance_mode?' })
  await expect(dialog).toContainText('The deletion is recorded in the audit log.')
  await dialog.getByRole('button', { name: 'Keep it' }).click()
  await expect(dialog).toBeHidden()
  expect(state.writes).toHaveLength(0)

  await items.filter({ hasText: 'maintenance_mode' }).getByRole('button', { name: 'Delete maintenance_mode' }).click()
  await dialog.getByRole('button', { name: 'Delete setting' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('status')).toHaveText('maintenance_mode was deleted.')
  await expect(items).toHaveCount(3)
  await expect(page.getByRole('heading', { name: 'System configuration', level: 1 })).toBeFocused()
  expect(state.writes).toEqual([{ method: 'DELETE', path: '/api/v1/admin/system-config/cccccccc-0000-4000-8000-000000000001', body: null }])
})

test('an administrator without write access is told why a change was refused', async ({ page, context }) => {
  await prepare(context, { forbidWrites: true })
  await page.goto('/admin/system-config')
  await page.getByRole('button', { name: 'Edit max_daily_appointments' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit max_daily_appointments' })
  await dialog.getByLabel('Value', { exact: true }).fill('120')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await expect(dialog.getByRole('alert')).toHaveText(/can view settings but not change them/)
  await expect(dialog).toBeVisible()
})

test('a failed load offers a retry, and the page reads in German', async ({ page, context }) => {
  const state = await prepare(context, { failList: 1 })
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: 'http://127.0.0.1:3100' }])
  await page.goto('/admin/system-config')
  await expect(page.getByRole('alert').filter({ hasText: 'Die Systemeinstellungen konnten gerade nicht geladen werden.' })).toBeVisible()
  await page.getByRole('button', { name: 'Erneut versuchen' }).click()
  await expect(page.getByRole('heading', { name: 'Systemkonfiguration', level: 1 })).toBeVisible()
  const items = page.getByRole('list', { name: 'Einstellungen' }).getByRole('listitem')
  await expect(items).toHaveCount(4)
  await expect(items.filter({ hasText: 'maintenance_mode' })).toContainText('Funktionsschalter')
  await expect(items.filter({ hasText: 'maintenance_mode' })).toContainText('Aus')
  await expect(items.filter({ hasText: 'payments.webhook_secret' })).toContainText('Verborgen')
  await page.getByRole('button', { name: 'Einstellung hinzufügen' }).click()
  const dialog = page.getByRole('dialog', { name: 'Einstellung hinzufügen' })
  await expect(dialog.getByLabel('Art des Werts')).toHaveValue('boolean')
  await expect(dialog.getByRole('radio', { name: 'An' })).toBeChecked()
  await expectNoSeriousA11yIssues(page)
  expect(state.listQueries).toHaveLength(2)
})
