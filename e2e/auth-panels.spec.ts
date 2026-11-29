import { expect, test } from '@playwright/test'

/** The physician sign-in brand panel is one screen tall: its 3D scene shrinks so the feature chips stay visible. */
for (const [width, height] of [[1440, 900], [1280, 800], [1024, 700]] as const) for (const locale of ['en', 'de'] as const) {
  test(`physician sign-in panel keeps its chips on screen at ${width}x${height} (${locale})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: locale, url: baseURL! }])
    await context.route('**/api/v1/**', route => route.fulfill({ status: 404, json: { detail: 'No synthetic fixture' } }))
    await page.setViewportSize({ width, height })
    await page.goto('/auth/doctor/login')
    const chip = page.locator('.doctor-login-left').getByText(locale === 'de' ? 'Geschützter Zugang' : 'Protected access', { exact: true })
    await expect(chip).toBeVisible()
    const box = await chip.boundingBox()
    expect(box!.y + box!.height).toBeLessThanOrEqual(height)
  })
}
