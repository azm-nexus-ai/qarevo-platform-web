'use client'
import { useTranslations } from 'next-intl'

type Props =
  | { kind: 'showing' | 'showingPatients'; page: number; shown: number; total: number }
  | { kind: 'page'; page: number }
  | { kind: 'upToVersions' | 'upToPatients' | 'upToUpdates'; page: number; size: number }

/**
 * Pagination status in the active language ("Seite 2 · 10 von 34 angezeigt"). A number the
 * response did not include shows as "—" rather than a blank gap in the sentence.
 */
export default function PagerText(props: Props) {
  const t = useTranslations('common.pager')
  const { kind, ...values } = props
  const shown = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Number.isFinite(value) ? value : '—']))
  return <>{t(kind, shown)}</>
}
