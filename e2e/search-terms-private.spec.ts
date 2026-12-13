import {test, expect, type BrowserContext, type Request} from '@playwright/test'
import {seedPortalSession, testSessionTiming} from './helpers/portal-session'

// Search terms and specialties describe a health need. They travel in request
// bodies and tab storage, never in a URL that reaches request logs or browser
// history (security register HRD-007).

const provider = '11111111-1111-4111-8111-111111111111'
const doctor = {id: provider, name: 'Dr. Synthetic Search Clinician', specialty: 'Cardiology', hospital: 'Synthetic practice', imageUrl: null, consultationFee: 33, experienceYears: 5, rating: 0, reviews: 0, languages: ['German'], insurance: [], consultationTypes: ['video'], tags: [], conditions: [], verification: 'Verified'}
const TERM = 'Synthetic chest pain'

async function fixtures(context: BrowserContext) {
  const identity = await seedPortalSession(context, 'patient')
  const searches: Record<string, unknown>[] = []
  await context.route('https://nominatim.openstreetmap.org/**', route => route.fulfill({json: []}))
  await context.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname
    if (path === '/api/v1/browser-csrf') return route.fallback()
    if (path.startsWith('/api/v1/session')) return route.fulfill({json: testSessionTiming(identity)})
    if (path === '/api/v1/patient/settings') return route.fulfill({json: {user_id: identity.user_id, first_name: 'Synthetic', last_name: 'Patient', emergency_contacts: []}})
    if (path === '/api/v1/patient/settings/health-info' || path === '/api/v1/patient/health-info') return route.fulfill({json: {}})
    if (path === '/api/v1/patient/profile-image') return route.fulfill({json: {image: null}})
    if (path === '/api/v1/patient/dashboard') return route.fulfill({json: {patient_name: 'Synthetic Patient', upcoming_appointments: [], care_plans: [], medications: [], summary_cards: [], ai_insights: [], notifications: []}})
    if (path === '/api/v1/patient/doctors/search') {
      expect(request.method()).toBe('POST')
      expect(url.search).toBe('')
      searches.push(request.postDataJSON())
      return route.fulfill({json: {doctors: [doctor], total: 1, filtered_count: 1, page: 1, page_size: 12, has_next: false, has_previous: false}})
    }
    if (path === '/api/v1/patient/doctors/recommended') return route.fulfill({json: {doctors: []}})
    if (path === '/api/v1/patient/doctors/recent') return route.fulfill({json: {recent_doctors: []}})
    return route.fulfill({status: 404, json: {detail: 'No synthetic fixture.'}})
  })
  return searches
}

function watchUrls(context: BrowserContext) {
  const urls: string[] = []
  context.on('request', (request: Request) => urls.push(request.url()))
  return urls
}

test('a typed search goes in the request body and stays out of every URL', async ({context, page}) => {
  const searches = await fixtures(context)
  const urls = watchUrls(context)
  await page.goto('/patient/find-doctor')
  await page.locator('#doctor-global-search').fill(TERM)
  await expect.poll(() => searches.some(body => body.q === TERM)).toBe(true)
  const profile = page.locator(`a[href*="${provider}"]`).first()
  await expect(profile).toBeVisible()
  const href = await profile.getAttribute('href')
  expect(href).not.toMatch(/chest|Synthetic|[?&](q|sp)=/i)
  expect(urls.filter(url => /chest/i.test(decodeURIComponent(url)))).toEqual([])
  expect(page.url()).not.toMatch(/chest/i)
})

test('book by specialty opens a filtered search without the specialty in the URL', async ({context, page}) => {
  const searches = await fixtures(context)
  const urls = watchUrls(context)
  await page.goto('/patient/dashboard')
  await page.getByRole('button', {name: /Book by specialty/}).click()
  await page.getByRole('menuitem', {name: 'Cardiology'}).click()
  await expect(page).toHaveURL(/\/patient\/find-doctor$/)
  await expect.poll(() => searches.some(body => body.specialty === 'Cardiology')).toBe(true)
  expect(urls.filter(url => /cardiology/i.test(url))).toEqual([])
  // The hand-off is read once: a reload shows the unfiltered search.
  const before = searches.length
  await page.reload()
  await expect.poll(() => searches.length).toBeGreaterThan(before)
  expect(searches.at(-1)?.specialty).toBeUndefined()
})
