import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import AudiencePage from '@/components/marketing/AudiencePage'
import { indexable } from '@/lib/seo'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('audiences')
  return { title: t('practices.metaTitle'), description: t('practices.metaDescription'), ...indexable('/for-practices') }
}

export default function Page() {
  return <AudiencePage audience='practices' />
}
