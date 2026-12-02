import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { COMPANY, SUPPORT_EMAIL } from '@/lib/company'
import { imprintPhone, imprintRepresentatives, imprintVatId, telHref } from '@/lib/imprint'
import { indexable } from '@/lib/seo'
import styles from './Impressum.module.css'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitles')
  return { title: t('impressum'), ...indexable('/impressum') }
}

/** Legal notice (§ 5 DDG). People's details come from server settings (lib/imprint.ts). */
export default async function ImpressumPage() {
  const t = await getTranslations('imprint')
  const people = imprintRepresentatives(), phone = imprintPhone(), vatId = imprintVatId()
  return <main id='main-content' className={styles.page}>
    <article className={styles.card} aria-labelledby='imprint-title'>
      <h1 id='imprint-title' className={styles.title}>{t('title')}</h1>
      <section aria-labelledby='imprint-provider'>
        <h2 id='imprint-provider' className={styles.heading}>{t('intro')}</h2>
        <address className={styles.block}>
          <strong>{COMPANY.name}</strong><br />{COMPANY.street}<br />{COMPANY.postalCode} {COMPANY.city}<br />{t('country')}
        </address>
      </section>
      <section aria-labelledby='imprint-represented'>
        <h2 id='imprint-represented' className={styles.heading}>{t('representedBy')}</h2>
        {people.length ? <ul className={styles.list}>{people.map(person => <li key={person}>{person}</li>)}</ul>
          : <p className={styles.muted}>{t('notConfigured')}</p>}
      </section>
      <section aria-labelledby='imprint-contact'>
        <h2 id='imprint-contact' className={styles.heading}>{t('contact')}</h2>
        <dl className={styles.facts}>
          {phone && <><dt>{t('phone')}</dt><dd><a href={telHref(phone)}>{phone}</a></dd></>}
          <dt>{t('email')}</dt><dd><a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a></dd>
        </dl>
        <p className={styles.muted}>{t('support', { email: SUPPORT_EMAIL })}</p>
      </section>
      <section aria-labelledby='imprint-register'>
        <h2 id='imprint-register' className={styles.heading}>{t('register')}</h2>
        <p className={styles.block}>{t('registeredIn')}</p>
        <dl className={styles.facts}>
          <dt>{t('court')}</dt><dd>{COMPANY.registerCourt}</dd>
          <dt>{t('number')}</dt><dd>{COMPANY.registerNumber}</dd>
        </dl>
      </section>
      {vatId && <section aria-labelledby='imprint-vat'>
        <h2 id='imprint-vat' className={styles.heading}>{t('vat')}</h2>
        <p className={styles.block}>{t('vatText')} {vatId}</p>
      </section>}
      <p className={styles.muted} lang='de'>{t('authoritative')}</p>
    </article>
  </main>
}
