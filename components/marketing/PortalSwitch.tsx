import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { AUDIENCES, type AudienceKey } from '@/lib/audiences'

/**
 * "Not the right portal?" links for sign-in and registration pages, so a visitor who chose the
 * wrong portal reaches the right one in one step.
 */
export default function PortalSwitch({ current, mode }: { current: AudienceKey; mode: 'signIn' | 'signUp' }) {
  const t = useTranslations('audiences.portalSwitch')
  const others = AUDIENCES.filter(item => item.key !== current)
  return <nav aria-label={t('label')} className='portal-switch'>
    <span className='portal-switch-title'>{t('notYou')}</span>
    <ul>{others.map(item => <li key={item.key}>
      <Link href={mode === 'signIn' ? item.signIn : item.signUp}>{mode === 'signIn' ? t(item.key) : t(`${item.key}Join`)}</Link>
    </li>)}</ul>
  </nav>
}
