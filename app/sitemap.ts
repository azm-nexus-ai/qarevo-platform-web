import type { MetadataRoute } from 'next'
import { siteUrl, sitemapPaths } from '@/lib/seo'

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteUrl()
  return sitemapPaths().map(path => ({
    url: `${origin}${path === '/' ? '' : path}`,
    changeFrequency: path === '/' ? 'weekly' : 'monthly',
    priority: path === '/' ? 1 : path.startsWith('/auth/') ? 0.5 : 0.7,
  }))
}
