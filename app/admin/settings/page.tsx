'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useTransition, type ReactNode } from 'react'
import AccountSecurity from '@/components/security/AccountSecurity'
import AdminTwoFactorSummary from '@/components/admin/AdminTwoFactorSummary'
import { useTheme } from '@/components/ui/ThemeProvider'
import { LOCALES, LOCALE_NAMES, isLocale, rememberLocale } from '@/i18n/locale'

const card = 'grid min-w-0 gap-4 rounded-2xl border border-theme bg-surface p-4 shadow-sm sm:p-6'
const select = 'mt-1.5 block min-h-11 w-full rounded-xl border border-theme bg-surface px-3 text-ink'

function Section({ id, title, intro, children }: { id: string; title: string; intro?: string; children: ReactNode }) {
  return <section aria-labelledby={id} className={card}>
    <header>
      <h2 id={id} className='portal-h2 m-0'>{title}</h2>
      {intro && <p className='m-0 mt-1.5 max-w-[64ch] text-sm leading-relaxed text-secondary'>{intro}</p>}
    </header>
    {children}
  </section>
}

/** The administrator's own preferences and account: how the portal looks and reads, how they sign in, where notices and privacy live. */
export default function AdminSettingsPage() {
  const t = useTranslations('adminSettings')
  const { theme, setTheme } = useTheme()
  const router = useRouter(), [switching, startTransition] = useTransition()
  const current = useLocale().slice(0, 2)
  const locale = isLocale(current) ? current : 'de'
  const chooseLanguage = (next: string) => {
    if (!isLocale(next) || next === locale) return
    rememberLocale(next)
    startTransition(() => router.refresh())
  }
  return <div className='grid min-w-0 gap-6 text-ink'>
    <header className='min-w-0'>
      <h1 className='m-0 text-[clamp(1.5rem,3vw,1.85rem)] font-extrabold tracking-tight [overflow-wrap:anywhere]'>{t('adminSettings')}</h1>
      <p className='m-0 mt-1.5 max-w-[64ch] leading-relaxed text-secondary'>{t('intro')}</p>
    </header>

    <Section id='settings-appearance' title={t('appearanceAndLanguage')} intro={t('savedAcrossPagesAndBrowser')}>
      <div className='grid gap-4 sm:grid-cols-2'>
        <label className='min-w-0 text-sm font-bold'><span id='admin-settings-theme-label'>{t('theme')}</span>
          <select aria-labelledby='admin-settings-theme-label' value={theme} onChange={event => setTheme(event.target.value as 'light' | 'dark')} className={select}>
            <option value='light'>{t('light')}</option>
            <option value='dark'>{t('dark')}</option>
          </select>
        </label>
        <label className='min-w-0 text-sm font-bold'><span id='admin-settings-language-label'>{t('language')}</span>
          <select aria-labelledby='admin-settings-language-label' value={locale} onChange={event => chooseLanguage(event.target.value)} disabled={switching} aria-busy={switching} className={select}>
            {LOCALES.map(option => <option key={option} value={option} lang={option}>{LOCALE_NAMES[option]}</option>)}
          </select>
        </label>
      </div>
    </Section>

    <AccountSecurity twoFactor={<AdminTwoFactorSummary />} />

    <div className='grid gap-6 lg:grid-cols-2'>
      <Section id='settings-notifications' title={t('notificationsTitle')} intro={t('notificationsIntro')}>
        <div><Link href='/admin/notifications' className='q-button q-button-secondary'>{t('openNotifications')}</Link></div>
      </Section>
      <Section id='settings-privacy' title={t('privacyTitle')} intro={t('privacyIntro')}>
        <div><Link href='/privacy' className='q-button q-button-secondary'>{t('readPrivacyNotice')}</Link></div>
      </Section>
    </div>
  </div>
}
