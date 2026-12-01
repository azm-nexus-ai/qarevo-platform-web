import type { MetadataRoute } from 'next'
import { searchIndexingEnabled, siteUrl } from '@/lib/seo'

/** Crawlers may read every page (private ones carry noindex, which they must see); only the BFF is excluded. */
export default function robots(): MetadataRoute.Robots {
  const origin = siteUrl()
  if (!searchIndexingEnabled()) return { rules: { userAgent: '*', disallow: '/' } }
  return { rules: { userAgent: '*', allow: '/', disallow: '/api/' }, sitemap: `${origin}/sitemap.xml`, host: origin }
}
