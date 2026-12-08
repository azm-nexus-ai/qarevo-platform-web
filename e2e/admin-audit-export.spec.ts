import { test, expect } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'

/** Exporting the admin audit log saves a JSON file and says how many entries it holds. Synthetic data only. */
test('the audit export downloads a JSON file and reports the count, or explains a failure', async ({ page, context }) => {
  const identity = await seedPortalSession(context, 'admin')
  let exportStatus = 200
  const exportQueries: string[] = []
  await context.route('**/api/v1/**', route => {
    const url = new URL(route.request().url()), path = url.pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path.endsWith('/audit-logs/summary/actions')) return route.fulfill({ json: { actions: [{ action: 'UPDATE_PROFILE', count: 2 }] } })
    if (path.endsWith('/audit-logs/export/data')) {
      exportQueries.push(url.search)
      if (exportStatus !== 200) return route.fulfill({ status: exportStatus, json: { detail: 'Synthetic outage.' } })
      return route.fulfill({ json: { format: 'json', total: 2, exported_at: '2030-07-08T10:00:00', logs: [{ id: 'l1', action: 'UPDATE_PROFILE' }, { id: 'l2', action: 'UPDATE_PROFILE' }] } })
    }
    if (path === '/api/v1/admin/audit-logs') return route.fulfill({ json: { total: 1, limit: 50, offset: 0, logs: [{ id: 'synthetic-audit-1234', admin_user_id: 'synthetic-owner', action: 'UPDATE_PROFILE', target_type: 'user', created_at: '2030-07-08T09:00:00Z', changes: {} }] } })
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  await page.goto('/admin/audit')
  await expect(page.getByText('synthetic-owner', { exact: true })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export Logs' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^qarevo-admin-audit-\d{4}-\d{2}-\d{2}\.json$/)
  const saved = JSON.parse(await (await import('node:fs/promises')).readFile((await file.path())!, 'utf8'))
  expect(saved.logs).toHaveLength(2)
  await expect(page.getByRole('status').filter({ hasText: '2 audit entries exported as a JSON file.' })).toBeVisible()
  expect(exportQueries.at(-1)).toBe('?format=json')

  exportStatus = 503
  await page.getByRole('button', { name: 'Export Logs' }).click()
  await expect(page.getByRole('alert').filter({ hasText: /could not be exported|Synthetic outage/ })).toBeVisible()
})
