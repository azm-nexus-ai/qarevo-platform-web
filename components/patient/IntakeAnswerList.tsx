'use client'

import { useTranslations } from 'next-intl'
import { intakeFieldKey, knownSeverity, type IntakeAnswer } from '@/lib/intake-answers'

/** The patient's own intake answers, labelled in the reader's language. */
export default function IntakeAnswerList({ answers, clamp = false }: { answers: IntakeAnswer[]; clamp?: boolean }) {
  const t = useTranslations('intakeAnswers')
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {answers.map(({ field, value }) => {
        const severity = field === 'reported_severity' ? knownSeverity(value) : null
        const wide = field === 'chief_complaint' || field === 'symptoms' || field === 'medical_history' || field === 'associated_factors'
        return (
          <div key={field} className={`min-w-0 rounded-2xl border border-theme bg-surface-subtle p-4${wide ? ' sm:col-span-2' : ''}`}>
            <dt className="text-sm font-medium text-muted">{t(`fields.${intakeFieldKey(field)}`)}</dt>
            <dd className={`mt-1 whitespace-pre-line break-words${clamp ? ' line-clamp-4' : ''}`}>{severity ? t(`severity.${severity}`) : value}</dd>
          </div>
        )
      })}
    </dl>
  )
}
