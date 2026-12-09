'use client'

import { useTranslations } from 'next-intl'
import { PortalBadge } from '@/components/patient/PatientPortalPrimitives'
import { clinicalStatus, type ClinicalStatusDomain } from '@/lib/clinical-status'

/** The translated label for a clinical status code, for places that show it as text rather than as a badge. */
export function useClinicalStatusLabel() {
  const t = useTranslations('clinicalStatus')
  return (status: unknown, domain: ClinicalStatusDomain = 'record') => {
    const label = clinicalStatus(status, domain).label
    // lib/clinical-status labels are English; the key is the label in camelCase ("Not attended" -> notAttended).
    const words = label.match(/[A-Za-z]+/g) ?? [], key = words.map((word, index) => index ? word[0].toUpperCase() + word.slice(1).toLowerCase() : word.toLowerCase()).join('')
    return key && t.has(key) ? t(key) : label
  }
}

/** Shared semantic status styling; visible labels carry meaning without colour. */
export default function ClinicalStatusBadge({ status, domain = 'record', label }: { status: unknown; domain?: ClinicalStatusDomain; label?: string }) {
  const presentation = clinicalStatus(status, domain), translated = useClinicalStatusLabel()(status, domain)
  return <span data-clinical-status={typeof status === 'string' ? status : ''} data-status-tone={presentation.tone}>
    <PortalBadge tone={presentation.tone}>{label || translated}</PortalBadge>
  </span>
}
