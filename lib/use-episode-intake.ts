'use client'
import { intakeAnswers } from './intake-answers'
import { usePatientResource } from './use-patient-resource'

/** Clinical text is retrieved through authenticated ownership checks, never a URL. */
export function useEpisodeIntake(episodeId: string) {
  const resource = usePatientResource<Record<string, unknown>>(episodeId ? `/api/v1/patient/episodes/${encodeURIComponent(episodeId)}/intake` : null)
  const data = resource.data
  const responses = data?.responses && typeof data.responses === 'object' ? data.responses as Record<string, unknown> : {}
  // The main concern as the patient wrote it; older intakes only kept the combined free text.
  const concern = intakeAnswers(data).find(answer => answer.field === 'chief_complaint')?.value
  const combined = typeof responses.raw_text === 'string' ? responses.raw_text.trim() : ''
  return { episodeId, notes: concern || combined, loading: resource.loading, failed: resource.error }
}
