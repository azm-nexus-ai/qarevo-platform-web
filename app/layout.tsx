import type { Metadata, Viewport } from 'next'
import { siteUrl } from '@/lib/seo'
import localFont from 'next/font/local'
import './globals.css'
import Footer from '@/components/layout/Footer'
import { THEME_BOOTSTRAP } from '@/lib/theme'
import { ThemeProvider } from '@/components/ui/ThemeProvider'
import { PortalSessionBoundary } from '@/components/ui/PortalSessionBoundary'
import { NavigationGuards } from '@/components/ui/NavigationGuards'
import ScopedMessages from '@/i18n/ScopedMessages'
import ErrorTranslator from '@/components/i18n/ErrorTranslator'
import { getLocale, getTranslations } from 'next-intl/server'
import { headers } from 'next/headers'

const publicSans = localFont({
  src: '../public/fonts/PublicSans-Variable.ttf',
  variable: '--font-public-sans',
  weight: '100 900',
  display: 'swap',
})

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitles')
  return {
    title: {
      default: 'Qarevo Health',
      template: '%s | Qarevo Health',
    },
    description: t('description'),
    keywords: ['healthcare', 'telemedicine', 'physician', 'clinical intelligence'],
    // Search engines: everything is noindex unless a page opts in (lib/seo.ts).
    metadataBase: new URL(siteUrl()),
    robots: { index: false, follow: true },
    openGraph: { type: 'website', siteName: 'Qarevo Health', locale: 'de_DE', alternateLocale: ['en_GB'], images: [{ url: '/brand/qarevo-mark.png', alt: 'Qarevo Health' }] },
    twitter: { card: 'summary' },
    // Official brand mark (LOGO3A) as a crisp vector favicon, with the PNG for older browsers and iOS.
    icons: {
      icon: [{ url: '/brand/logo/qarevo-mark-colour.svg', type: 'image/svg+xml' }, { url: '/brand/qarevo-mark.png', type: 'image/png' }],
      shortcut: '/brand/qarevo-mark.png',
      apple: '/brand/qarevo-mark.png',
    },
  }
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale()
  // proxy.ts issues a nonce per page; without it the policy would block the theme bootstrap.
  const nonce = (await headers()).get('x-nonce') ?? undefined
  return (
    <html suppressHydrationWarning lang={locale} className={publicSans.variable}>
      <head><script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} /></head>
      <body>
        {/* Shared messages only; each portal's layout adds its own (i18n/ScopedMessages). */}
        <ScopedMessages scope='root'><ErrorTranslator /><NavigationGuards><ThemeProvider><PortalSessionBoundary>{children}<Footer /></PortalSessionBoundary></ThemeProvider></NavigationGuards></ScopedMessages>
      </body>
    </html>
  )
}
