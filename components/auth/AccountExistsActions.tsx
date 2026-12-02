'use client'
import Link from 'next/link'
import { useTranslations } from 'next-intl'

/** Next steps when a registration email already has an account: sign in, or reset the password. */
export default function AccountExistsActions({ signInHref, resetHref = '/auth/forgot-password' }: { signInHref: string; resetHref?: string }) {
  const t = useTranslations('authErrors')
  const link = { display: 'inline-flex', alignItems: 'center', minHeight: 44, fontWeight: 700, color: 'var(--link)', textUnderlineOffset: 3 } as const
  return <span style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', marginTop: 4 }}>
    <Link href={signInHref} style={link}>{t('accountExistsSignIn')}</Link>
    <Link href={resetHref} style={link}>{t('accountExistsReset')}</Link>
  </span>
}
