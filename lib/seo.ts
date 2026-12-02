import type { Metadata } from 'next'

/**
 * Search-engine rules. Every page is `noindex` (root layout) unless it is listed in
 * INDEXED_PATHS and its page or route layout spreads `indexable(path)`; the sitemap
 * lists exactly these. tests/seo.test.cjs keeps the three in step.
 *
 * - SITE_URL: the public origin used for canonical links, the sitemap and link previews.
 * - SEARCH_INDEXING=off: every page noindex and robots.txt disallows all (for a future
 *   separate development host once production exists).
 * - INDEX_PHYSICIAN_PROFILES=true: index doctor search and profiles. Off while the
 *   directory shows synthetic doctors (owner decision 1 Dec 2026, HWG/UWG).
 */
export const DEFAULT_SITE_URL = 'https://qarevohealth.com'

// The whitepaper, privacy, terms and cookie pages are placeholders until their approved
// texts arrive (deliverables 17 and 25); add them here when they do.
export const INDEXED_PATHS = [
  '/', '/for-patients', '/for-physicians', '/for-practices', '/impressum', '/auth/sign-in', '/auth/sign-up', '/auth/doctor-register', '/auth/doctor/login',
  '/auth/practice/login', '/auth/practice/register',
] as const

export const PHYSICIAN_PATHS = ['/patient/find-doctor', '/patient/physicians'] as const

export type IndexedPath = (typeof INDEXED_PATHS)[number] | (typeof PHYSICIAN_PATHS)[number]

export function siteUrl(): string {
  const raw = (process.env.SITE_URL || '').trim()
  if (!raw) return DEFAULT_SITE_URL
  try {
    const url = new URL(raw)
    if (url.protocol === 'https:' && url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password) return url.origin
  } catch {}
  return DEFAULT_SITE_URL
}

export const searchIndexingEnabled = () => (process.env.SEARCH_INDEXING || '').trim().toLowerCase() !== 'off'
export const physicianProfilesIndexed = () => searchIndexingEnabled() && process.env.INDEX_PHYSICIAN_PROFILES === 'true'

/** Metadata that lets one public page be indexed, with its canonical address. */
export function indexable(path: IndexedPath): Metadata {
  const physician = (PHYSICIAN_PATHS as readonly string[]).includes(path)
  const allowed = physician ? physicianProfilesIndexed() : searchIndexingEnabled()
  if (!allowed) return { robots: { index: false, follow: true } }
  // The physicians layout also wraps every profile, so it must not name one canonical page.
  return physician ? { robots: { index: true, follow: true } } : { robots: { index: true, follow: true }, alternates: { canonical: path } }
}

export function sitemapPaths(): string[] {
  if (!searchIndexingEnabled()) return []
  return [...INDEXED_PATHS, ...(physicianProfilesIndexed() ? ['/patient/find-doctor'] : [])]
}
