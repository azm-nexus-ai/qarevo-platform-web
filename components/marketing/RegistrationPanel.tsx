import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Check } from 'lucide-react'
import AuthenticatedLogo from '@/components/branding/AuthenticatedLogo'
import JourneyStack3D from '@/components/marketing/JourneyStack3D'
import { audience as find, type AudienceKey } from '@/lib/audiences'
import styles from './RegistrationPanel.module.css'

const ORDER = ['one', 'two', 'three', 'four'] as const

/**
 * The side panel of every registration page: what this audience gets and the steps ahead, the
 * same content as its overview page. It stays in view while the form scrolls and gives way to the
 * form on narrow screens.
 */
export default function RegistrationPanel({ audience }: { audience: AudienceKey }) {
  const t = useTranslations('audiences')
  const item = find(audience)
  return <aside className={styles.panel} aria-labelledby={`registration-panel-${audience}`}>
    <div className={styles.inner}>
      <Link href='/' className={styles.brand} aria-label='Qarevo Health'><AuthenticatedLogo width={150} /></Link>
      <p className={styles.kicker}>{t(`${audience}.kicker`)}</p>
      {/* Not a heading: the form beside it carries the page's headings. */}
      <p id={`registration-panel-${audience}`} className={styles.title}>{t(`${audience}.signUp`)}</p>
      <p className={styles.lead}>{t(`${audience}.card`)}</p>
      <ul className={styles.benefits}>
        {ORDER.slice(0, 3).map(key => <li key={key}><span aria-hidden='true' className={styles.check}><Check size={14} strokeWidth={2.4} /></span>{t(`${audience}.value.${key}.title`)}</li>)}
      </ul>
      <div className={styles.journey}>
        <JourneyStack3D steps={ORDER.map(key => t(`${audience}.steps.${key}.title`))} headline={t(`${audience}.journeyHeadline`)} caption={t('journeyHere')} current={0} tone='onDark' compact />
      </div>
      <p className={styles.note}>{t('preview')} <Link href={item.path}>{t(`switch.${audience}`)}</Link></p>
    </div>
  </aside>
}
