import AxeBuilder from '@axe-core/playwright'
import { expect, type BrowserContext, type Page } from '@playwright/test'

export type A11yTheme = 'light' | 'dark'

/** Saves the theme for every portal before the first paint, the same way the portal's own switch does. */
export async function presetTheme(context: BrowserContext, theme: A11yTheme) {
  await context.addInitScript(value => {
    for (const portal of ['public', 'patient', 'doctor', 'admin', 'practice']) localStorage.setItem(`qarevo:${portal}:theme`, value)
  }, theme)
}

/**
 * WCAG 2.1 A/AA checks on the settled page: serious and critical violations fail the test.
 * Colours are measured with reduced motion, after every transition has finished.
 */
export async function expectNoSeriousA11yIssues(page: Page, theme?: A11yTheme) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  if (theme) await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'))
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const serious = result.violations.filter(item => item.impact === 'serious' || item.impact === 'critical')
  expect(serious.map(item => `${item.id}: ${item.nodes.slice(0, 3).map(node => node.target.join(' ')).join(' | ')}`)).toEqual([])
}
