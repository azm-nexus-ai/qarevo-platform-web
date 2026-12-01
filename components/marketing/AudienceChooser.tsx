import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Building2, HeartPulse, Stethoscope } from 'lucide-react'
import { AUDIENCES } from '@/lib/audiences'
import styles from './AudienceChooser.module.css'

const ICONS = { patients: HeartPulse, physicians: Stethoscope, practices: Building2 } as const

/** Landing-page entry: one card per audience with its overview, registration and sign-in. */
export default function AudienceChooser() {
  const t = useTranslations('audiences')
  return <section id='choose-portal' className={styles.section} aria-labelledby='choose-portal-title'>
    <p className={styles.kicker}>{t('chooser.kicker')}</p>
    <h2 id='choose-portal-title' className={styles.title}>{t('chooser.title')}</h2>
    <p className={styles.description}>{t('chooser.description')}</p>
    <ul className={styles.grid}>
      {AUDIENCES.map(item => {
        const Icon = ICONS[item.key]
        return <li key={item.key} className={styles.card}>
          <span className={styles.icon} aria-hidden='true'><Icon size={24} strokeWidth={1.8} /></span>
          <h3 className={styles.cardTitle}><Link href={item.path} className={styles.cardLink}>{t(`${item.key}.kicker`)}</Link></h3>
          <p className={styles.cardText}>{t(`${item.key}.card`)}</p>
          <div className={styles.actions}>
            <Link href={item.signUp} className='q-button q-button-primary' aria-label={`${t('chooser.signUp')}: ${t(`${item.key}.kicker`)}`}>{t('chooser.signUp')}</Link>
            <Link href={item.signIn} className='q-button q-button-secondary' aria-label={`${t('chooser.signIn')}: ${t(`${item.key}.kicker`)}`}>{t('chooser.signIn')}</Link>
          </div>
          <Link href={item.path} className={styles.more}>{t('chooser.learnMore')}<span aria-hidden='true'> →</span></Link>
        </li>
      })}
    </ul>
  </section>
}
