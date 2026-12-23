import { test, expect, type Page } from '@playwright/test'

/** Landing page, the three overview pages and the public navigation lead every visitor to the right portal. */
const AUDIENCES = [
  { path: '/for-patients', nav: 'For patients', heading: /See a physician online/, signUp: '/auth/sign-up', signIn: '/auth/sign-in' },
  { path: '/for-physicians', nav: 'For physicians', heading: /Consult by video/, signUp: '/auth/doctor-register', signIn: '/auth/doctor/login' },
  { path: '/for-practices', nav: 'For practices', heading: /Bring your practice/, signUp: '/auth/practice/register', signIn: '/auth/practice/login' },
]
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

test('the navigation links all three overviews and marks the current one', async ({ page }) => {
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Main navigation', exact: true })
  for (const item of AUDIENCES) {
    await nav.getByRole('link', { name: item.nav, exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`${item.path}$`))
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(item.heading)
    await expect(nav.getByRole('link', { name: item.nav, exact: true })).toHaveAttribute('aria-current', 'page')
  }
})

test('each overview offers its own registration and sign-in and links the other two', async ({ page }) => {
  for (const item of AUDIENCES) {
    await page.goto(item.path)
    const main = page.locator('main')
    const hero = main.locator('section').first()
    const links = hero.getByRole('link')
    await expect(links.nth(0)).toHaveAttribute('href', item.signUp)
    await expect(links.nth(1)).toHaveAttribute('href', item.signIn)
    const others = page.getByRole('navigation', { name: 'Looking for something else?', exact: true }).getByRole('link')
    await expect(others).toHaveCount(2)
    for (const other of AUDIENCES.filter(entry => entry.path !== item.path)) await expect(page.locator(`main a[href="${other.path}"]`)).toHaveCount(1)
  }
})

test('the sign-in menu reaches every portal and closes with Escape', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/for-practices')
  const nav = page.getByRole('navigation', { name: 'Main navigation', exact: true })
  const toggle = nav.getByRole('button', { name: 'Sign in', exact: true })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(nav.getByRole('link', { name: 'Patient', exact: true })).toHaveAttribute('href', '/auth/sign-in')
  await expect(nav.getByRole('link', { name: 'Physician', exact: true })).toHaveAttribute('href', '/auth/doctor/login')
  await expect(nav.getByRole('link', { name: 'Practice', exact: true })).toHaveAttribute('href', '/auth/practice/login')
  await page.keyboard.press('Escape')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await nav.getByRole('link', { name: 'Practice', exact: true }).click()
  await expect(page).toHaveURL(/\/auth\/practice\/login$/)
})

test('on a phone the menu opens as a dialog, keeps focus inside and closes', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Open navigation menu', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Navigation menu', exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('link', { name: 'For physicians', exact: true })).toBeVisible()
  await expect(dialog.getByRole('link', { name: 'Get started', exact: true })).toHaveAttribute('href', '/auth')
  for (let step = 0; step < 14; step++) await page.keyboard.press('Tab')
  expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Open navigation menu', exact: true })).toBeFocused()
})

test('the landing page lets each audience register, sign in or read more', async ({ page }) => {
  await page.goto('/')
  const chooser = page.getByRole('region', { name: 'Choose how you use Qarevo Health', exact: true })
  for (const item of AUDIENCES) {
    await expect(chooser.locator(`a[href="${item.signUp}"]`)).toHaveCount(1)
    await expect(chooser.locator(`a[href="${item.signIn}"]`)).toHaveCount(1)
    await expect(chooser.locator(`a[href="${item.path}"]`)).toHaveCount(2)
  }
})

test('the decorative landing grid follows the latest pointer once per frame after scrolling', async ({ page }) => {
  await page.goto('/')
  const bloom = page.locator('[data-cursor-bloom]')
  await expect(bloom).toHaveAttribute('aria-hidden', 'true')
  await expect(bloom).toHaveCSS('pointer-events', 'none')
  await expect.poll(async () => {
    await page.mouse.move(70, 180)
    return bloom.evaluate(node => getComputedStyle(node).opacity)
  }).toBe('1')
  await page.evaluate(() => window.scrollTo({ top: 320, behavior: 'instant' }))
  const sample = await bloom.evaluate(async node => {
    const root = node.parentElement!
    const measure = root.getBoundingClientRect
    const { left, top } = measure.call(root)
    let reads = 0
    root.getBoundingClientRect = () => {
      reads++
      return measure.call(root)
    }
    try {
      for (let x = 101; x <= 160; x++) {
        root.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: 252 }))
      }
      await new Promise(requestAnimationFrame)
      return { reads, top, expected: `${160 - left}px ${252 - top}px`, mask: getComputedStyle(node).maskImage }
    } finally {
      root.getBoundingClientRect = measure
    }
  })
  expect(sample.top).toBeLessThan(0)
  expect(sample.reads).toBeLessThanOrEqual(1)
  expect(sample.mask).toContain(`circle at ${sample.expected}`)
  await page.mouse.move(-5, 180)
  await expect(bloom).toHaveCSS('opacity', '0')
})

test('the landing grid respects reduced motion and drops a cancelled pointer without moving focus', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const bloom = page.locator('[data-cursor-bloom]')
  const link = page.getByRole('navigation', { name: 'Main navigation', exact: true }).getByRole('link', { name: 'For patients', exact: true })
  await link.focus()
  await expect.poll(async () => {
    await page.mouse.move(85, 210)
    return bloom.evaluate(node => getComputedStyle(node).opacity)
  }).toBe('1')
  expect(await bloom.evaluate(node => parseFloat(getComputedStyle(node).transitionDuration))).toBeLessThan(0.001)
  await bloom.evaluate(async node => {
    const root = node.parentElement!
    root.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 120, clientY: 230 }))
    root.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }))
    await new Promise(requestAnimationFrame)
  })
  await expect(bloom).toHaveCSS('opacity', '0')
  await expect(link).toBeFocused()
})

test('sign-in and registration pages point to the other portals', async ({ page }) => {
  const cases = [
    { path: '/auth/practice/login', expected: ['/auth/sign-in', '/auth/doctor/login'] },
    { path: '/auth/doctor-register', expected: ['/auth/sign-up', '/auth/practice/register'] },
    { path: '/auth/sign-up', expected: ['/auth/doctor-register', '/auth/practice/register'] },
    { path: '/auth/practice/register', expected: ['/auth/sign-up', '/auth/doctor-register'] },
  ]
  for (const item of cases) {
    await page.goto(item.path)
    const links = page.getByRole('navigation', { name: 'Other portals', exact: true }).getByRole('link')
    await expect(links).toHaveCount(2)
    expect(await links.evaluateAll(nodes => nodes.map(node => node.getAttribute('href')))).toEqual(item.expected)
  }
  // Patient and physician sign-in keep their own reference (it carries a cross-role destination) plus practice sign-in.
  for (const [path, expected] of [['/auth/sign-in', ['/auth/doctor/login', '/auth/practice/login']], ['/auth/doctor/login', ['/auth/sign-in', '/auth/practice/login']]] as const) {
    await page.goto(path)
    const links = page.getByRole('navigation', { name: 'Other sign-in portal', exact: true }).getByRole('link')
    expect(await links.evaluateAll(nodes => nodes.map(node => node.getAttribute('href')))).toEqual(expected)
  }
  await page.goto('/auth')
  await expect(page.locator('a[href="/auth/practice/register"]')).toHaveCount(1)
  await expect(page.locator('a[href="/auth/practice/login"]')).toHaveCount(1)
})

test('the overview pages read in German', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await page.goto('/for-practices')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bringen Sie Ihre Praxis und Ihre Ärztinnen und Ärzte online')
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation', exact: true }).getByRole('link', { name: 'Für Praxen', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('link', { name: 'Praxis registrieren' }).first()).toHaveAttribute('href', '/auth/practice/register')
})

for (const width of [320, 375, 768]) {
  test(`landing and overview pages fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    for (const path of ['/', ...AUDIENCES.map(item => item.path)]) {
      await page.goto(path)
      expect(await noOverflow(page), `${path} overflows at ${width}px`).toBe(true)
    }
  })
}

test('the overview pages are indexable and listed in the sitemap', async ({ page, request }) => {
  await page.goto('/for-physicians')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/for-physicians$/)
  const sitemap = await (await request.get('/sitemap.xml')).text()
  for (const item of AUDIENCES) expect(sitemap).toContain(item.path)
})

test('every registration page uses the same side panel on desktop and drops it on phones', async ({ page }) => {
  const cases = [['/auth/sign-up', 'Create a patient account'], ['/auth/doctor-register', 'Register as a physician'], ['/auth/practice/register', 'Register a practice']] as const
  for (const [path, title] of cases) {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(path)
    const panel = page.getByRole('complementary', { name: title, exact: true })
    await expect(panel).toBeVisible()
    const [benefits, journey] = [panel.getByRole('list').nth(0), panel.getByRole('list').nth(1)]
    await expect(benefits.getByRole('listitem')).toHaveCount(3)
    await expect(journey.getByRole('listitem')).toHaveCount(4)
    await expect(journey.getByRole('listitem').first()).toHaveAttribute('aria-current', 'step')
    await page.setViewportSize({ width: 375, height: 800 })
    await expect(panel).toBeHidden()
    expect(await noOverflow(page), `${path} overflows at 375px`).toBe(true)
  }
})

test('the journey card shows all four steps inside the card, with a page-specific headline and a pause control', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const headlines = { '/for-patients': 'steps to your first video consultation', '/for-physicians': 'steps to your first patient consultation', '/for-practices': 'steps to running your practice online' }
  for (const [path, headline] of Object.entries(headlines)) {
    await page.goto(path)
    const card = page.locator('main figure').first()
    await expect(card).toContainText(headline)
    const box = (await card.boundingBox())!
    const steps = card.locator('li')
    await expect(steps).toHaveCount(4)
    for (let index = 0; index < 4; index++) {
      const step = (await steps.nth(index).boundingBox())!
      expect(step.height, `${path} step ${index + 1} is flattened`).toBeGreaterThan(30)
      expect(step.x + step.width, `${path} step ${index + 1} leaves the card`).toBeLessThanOrEqual(box.x + box.width + 1)
    }
    // The steps follow as text further down, so the card's list stays out of the accessibility tree there.
    await expect(card.locator('ol')).toHaveAttribute('aria-hidden', 'true')
  }
  const pause = page.getByRole('button', { name: 'Pause animation', exact: true })
  await pause.click()
  await expect(page.getByRole('button', { name: 'Play animation', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

test('the welcome page shows the care-network orbit, lights the hovered portal and can pause', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/auth')
  const scene = page.locator('.auth-left [aria-hidden="true"]').filter({ hasText: 'Practices' }).first()
  await expect(scene).toContainText('Patients')
  await expect(scene).toContainText('Physicians')
  const chip = scene.locator('[class*="practices"] [class*="chip"]')
  const before = await chip.evaluate(node => getComputedStyle(node).backgroundImage)
  await page.getByRole('link', { name: 'Register a practice', exact: true }).hover()
  await expect.poll(() => chip.evaluate(node => getComputedStyle(node).backgroundImage)).not.toBe(before)
  await page.getByRole('button', { name: 'Pause animation', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Play animation', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.setViewportSize({ width: 375, height: 800 })
  expect(await noOverflow(page)).toBe(true)
})

test('physician registration and the practice gate read fully in German', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await page.goto('/auth/doctor-register')
  // The form opens on its first step (account); the later steps read in German too (doctor-register-steps.spec).
  await expect(page.getByText('Schritt 1 von 3')).toBeVisible()
  await expect(page.getByLabel(/^Vorname/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Weiter' })).toBeVisible()
  await page.goto('/auth/practice/register')
  await expect(page.locator('main')).not.toContainText('could not be reached')
})

test('the imprint lists the company, register entry and contact in German and English', async ({ page, context, baseURL }) => {
  await page.goto('/impressum')
  const main = page.locator('main')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Legal notice (Impressum)')
  await expect(main).toContainText('Qarevo Health GmbH')
  await expect(main).toContainText('Allmendweg 21')
  await expect(main).toContainText('Amtsgericht Mannheim')
  await expect(main).toContainText('HRB 754092')
  await expect(main.getByRole('link', { name: 'info@qarevohealth.com' })).toHaveAttribute('href', 'mailto:info@qarevohealth.com')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow')
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Impressum')
  await expect(page.getByRole('heading', { name: 'Angaben gemäß § 5 DDG' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Vertreten durch die Geschäftsführer' })).toBeVisible()
})
