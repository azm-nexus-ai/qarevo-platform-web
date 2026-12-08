import { test, expect, type BrowserContext } from '@playwright/test'
import { seedPortalSession, testSessionTiming } from './helpers/portal-session'
import { expectNoSeriousA11yIssues } from './helpers/axe'

/** Deleting a consultation service asks in a dialog, not window.confirm(). Synthetic data only. */
const service = (id: string, name: string) => ({ id, service_type: 'video', name, price: 45, duration: 20, availability: null, description: null, is_active: true })

async function prepare(context: BrowserContext, failDelete = false) {
  const identity = await seedPortalSession(context, 'doctor')
  const state = { services: [service('svc-1', 'Synthetic video follow-up'), service('svc-2', 'Synthetic first visit')], deletes: [] as string[], failDelete }
  await context.route('**/api/v1/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ json: testSessionTiming(identity) })
    if (path === '/api/v1/doctor/profile') return route.fulfill({ json: { user_id: identity.user_id, provider_id: 'synthetic-provider', full_name: 'Synthetic Clinician',
      email: 'clinician@example.test', specialty: 'General practice', avatar_url: null, license_verified: false } })
    if (path === '/api/v1/doctor/consultation-services') return route.fulfill({ json: state.services })
    const match = /^\/api\/v1\/doctor\/consultation-services\/([^/]+)$/.exec(path)
    if (match && request.method() === 'DELETE') {
      state.deletes.push(match[1])
      if (state.failDelete) return route.fulfill({ status: 503, json: { detail: 'Synthetic outage' } })
      state.services = state.services.filter(item => item.id !== match[1])
      return route.fulfill({ json: { message: 'Consultation service deleted successfully' } })
    }
    return route.fulfill({ status: 404, json: { detail: 'No synthetic fixture.' } })
  })
  return state
}

test('deleting a consultation service asks first and keeps focus on the page', async ({ page, context }) => {
  const state = await prepare(context)
  await page.goto('/doctor/profile')
  const remove = page.getByRole('button', { name: 'Delete Synthetic video follow-up' })
  await remove.click()
  const dialog = page.getByRole('dialog', { name: 'Delete Synthetic video follow-up?' })
  await expect(dialog).toContainText('The service is removed from your profile.')
  await expect(dialog.getByRole('button', { name: 'Keep service' })).toBeFocused()
  await expectNoSeriousA11yIssues(page)
  await dialog.getByRole('button', { name: 'Keep service' }).click()
  await expect(dialog).toBeHidden()
  await expect(remove).toBeFocused()
  expect(state.deletes).toEqual([])

  await remove.click()
  await dialog.getByRole('button', { name: 'Delete service' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('status').filter({ hasText: 'Service deleted.' })).toBeVisible()
  await expect(page.getByText('Synthetic video follow-up')).toHaveCount(0)
  await expect(page.getByText('Synthetic first visit')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Consultation Services' })).toBeFocused()
  expect(state.deletes).toEqual(['svc-1'])
})

test('a failed delete keeps the dialog open with the reason, in German too', async ({ page, context }) => {
  const state = await prepare(context, true)
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: 'http://127.0.0.1:3100' }])
  await page.goto('/doctor/profile')
  await page.getByRole('button', { name: 'Synthetic first visit löschen' }).click()
  const dialog = page.getByRole('dialog', { name: 'Synthetic first visit löschen?' })
  await dialog.getByRole('button', { name: 'Leistung löschen' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Die Leistung konnte nicht gelöscht werden.')
  await expect(dialog.getByRole('button', { name: 'Leistung behalten' })).toBeEnabled()
  expect(state.deletes).toEqual(['svc-2'])
  await expect(page.getByText('Synthetic first visit').first()).toBeAttached()
})
