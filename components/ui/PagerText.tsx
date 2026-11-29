'use client'
import { useTranslations } from 'next-intl'

type Props =
  | { kind: 'showing' | 'showingPatients'; page: number; shown: number; total: number }
  | { kind: 'page'; page: number }
  | { kind: 'upToVersions' | 'upToPatients' | 'upToUpdates'; page: number; size: number }

/** Pagination status in the active language ("Seite 2 · 10 von 34 angezeigt"). */
export default function PagerText(props: Props) {
  const t = useTranslations('common.pager')
  const { kind, ...values } = props
  return <>{t(kind, values as Record<string, number>)}</>
}
