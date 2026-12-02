import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { BellRing, Building2, CalendarClock, ClipboardCheck, FileText, FolderHeart, ReceiptText, ShieldCheck, Stethoscope, UserPlus, Users, Video } from 'lucide-react'
import PublicNavigation from '@/components/marketing/PublicNavigation'
import JourneyStack3D from '@/components/marketing/JourneyStack3D'
import { AUDIENCES, audience as find, type AudienceKey } from '@/lib/audiences'
import styles from './AudiencePage.module.css'

const ORDER = ['one', 'two', 'three', 'four'] as const
const ICONS = {
  patients: [ShieldCheck, Video, FolderHeart, BellRing],
  physicians: [CalendarClock, Users, FileText, Stethoscope],
  practices: [Building2, ClipboardCheck, UserPlus, ReceiptText],
} as const

/** Overview page for one audience: what it offers, how it works, and direct sign-up and sign-in. */
export default async function AudiencePage({ audience }: { audience: AudienceKey }) {
  const t = await getTranslations('audiences')
  const item = find(audience), others = AUDIENCES.filter(entry => entry.key !== audience)
  const steps = ORDER.map(key => ({ title: t(`${audience}.steps.${key}.title`), text: t(`${audience}.steps.${key}.text`) }))
  return <>
    <PublicNavigation />
    <main id='main-content' className={styles.page}>
      <section className={styles.hero} aria-labelledby='audience-title'>
        <div className={styles.heroCopy}>
          <p className={styles.kicker}>{t(`${audience}.kicker`)}</p>
          <h1 id='audience-title' className={styles.title}>{t(`${audience}.title`)}</h1>
          <p className={styles.lead}>{t(`${audience}.lead`)}</p>
          <div className={styles.actions}>
            <Link href={item.signUp} className='q-button q-button-primary'>{t(`${audience}.signUp`)}</Link>
            <Link href={item.signIn} className='q-button q-button-secondary'>{t(`${audience}.signIn`)}</Link>
          </div>
          <p className={styles.preview}>{t('preview')}</p>
        </div>
        <div className={styles.heroVisual}>
          {/* The same steps follow as text below, so the stack itself is decorative. */}
          <JourneyStack3D steps={steps.map(step => step.title)} headline={t(`${audience}.journeyHeadline`)} caption={t(`${audience}.journeyCaption`)} motif={audience} decorative />
        </div>
      </section>

      <section className={styles.section} aria-labelledby='audience-value'>
        <h2 id='audience-value' className={styles.sectionTitle}>{t(`${audience}.valueTitle`)}</h2>
        <ul className={styles.valueGrid}>
          {ORDER.map((key, index) => {
            const Icon = ICONS[audience][index]
            return <li key={key} className={styles.valueCard}>
              <span className={styles.icon} aria-hidden='true'><Icon size={22} strokeWidth={1.8} /></span>
              <h3 className={styles.cardTitle}>{t(`${audience}.value.${key}.title`)}</h3>
              <p className={styles.cardText}>{t(`${audience}.value.${key}.text`)}</p>
            </li>
          })}
        </ul>
      </section>

      <section className={styles.section} aria-labelledby='audience-steps'>
        <h2 id='audience-steps' className={styles.sectionTitle}>{t(`${audience}.stepsTitle`)}</h2>
        <ol className={styles.steps}>
          {steps.map((step, index) => <li key={step.title} className={styles.step}>
            <span className={styles.stepNumber} aria-hidden='true'>{index + 1}</span>
            <div><h3 className={styles.cardTitle}>{step.title}</h3><p className={styles.cardText}>{step.text}</p></div>
          </li>)}
        </ol>
      </section>

      <section className={styles.closing} aria-labelledby='audience-closing'>
        <h2 id='audience-closing' className={styles.sectionTitle}>{t(`${audience}.closingTitle`)}</h2>
        <p className={styles.lead}>{t(`${audience}.closingText`)}</p>
        <div className={styles.actions}>
          <Link href={item.signUp} className='q-button q-button-primary'>{t(`${audience}.signUp`)}</Link>
          <Link href={item.signIn} className='q-button q-button-secondary'>{t(`${audience}.signIn`)}</Link>
        </div>
      </section>

      <nav className={styles.switch} aria-label={t('switch.title')}>
        <h2 className={styles.switchTitle}>{t('switch.title')}</h2>
        <ul>{others.map(entry => <li key={entry.key}><Link href={entry.path}>{t(`switch.${entry.key}`)}</Link></li>)}</ul>
      </nav>
    </main>
  </>
}
