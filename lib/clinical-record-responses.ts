import { clinicalFields, matchesDraft, type ClinicalRecordState, type PublishedClinicalRecord, type RecordContent } from './clinical-record'
import { consultationSummaryId, publishedConsultationSummary } from './patient-consultation-summary'

function sameId(left: string, right: string) {
  const id = consultationSummaryId(left)
  return id !== null && id === consultationSummaryId(right)
}

function validDraft(value: unknown, consultationId: string, previous: PublishedClinicalRecord | null): value is PublishedClinicalRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const draft = value as PublishedClinicalRecord
  if (!consultationSummaryId(draft.id) || !consultationSummaryId(draft.episode_id) || !sameId(draft.consultation_id, consultationId) ||
      draft.approved_by !== null || draft.published_at !== null || !Number.isSafeInteger(draft.version) || draft.version < 1 ||
      !Number.isSafeInteger(draft.revision) || draft.revision !== (previous?.revision ?? 0) + 1 ||
      (draft.language !== 'de' && draft.language !== 'en') ||
      clinicalFields.some(({ key, max }) => typeof draft[key] !== 'string' || draft[key].length > max)) return false
  if (!previous) return draft.amendment_reason === null
  return sameId(draft.episode_id, previous.episode_id) && !sameId(draft.id, previous.id) &&
    typeof draft.amendment_reason === 'string' && draft.amendment_reason.trim().length >= 4 && draft.amendment_reason.length <= 500
}

/** Validate both halves before replacing any local text, including on an explicit reload. */
export function readRecordState(value: unknown, consultationId: string, episodeId?: string | null, prior?: ClinicalRecordState): ClinicalRecordState | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { published, draft } = value as ClinicalRecordState
  if (published !== null && !publishedConsultationSummary(published, consultationId)) return null
  if (draft !== null && !validDraft(draft, consultationId, published)) return null
  const record = draft ?? published
  if (record && episodeId != null && !sameId(record.episode_id, episodeId)) return null
  // A stale or empty read must not undo a confirmed save, even after explicit discard.
  const known = prior?.draft ?? prior?.published
  if (known && (!record || !sameId(record.episode_id, known.episode_id) || record.revision < known.revision ||
      (record.revision === known.revision && (!sameId(record.id, known.id) || record.version < known.version ||
        (known.published_at !== null && draft !== null))))) return null
  return { published, draft }
}

/** A correction starts a new record at version one. Later saves advance that same draft. */
export function confirmedDraft(value: unknown, state: ClinicalRecordState, consultationId: string, episodeId: string | null | undefined,
  form: RecordContent, amendment: string): PublishedClinicalRecord | null {
  if (!validDraft(value, consultationId, state.published) || !matchesDraft(value, consultationId, form, amendment)) return null
  if (episodeId != null && !sameId(value.episode_id, episodeId)) return null
  const prior = state.draft
  if (prior && (!sameId(value.id, prior.id) || !sameId(value.episode_id, prior.episode_id))) return null
  return value.version === (prior?.version ?? 0) + 1 ? value : null
}

/** A successful status alone cannot confirm which saved version reached the patient. */
export function confirmedPublication(value: unknown, draft: PublishedClinicalRecord): PublishedClinicalRecord | null {
  const record = publishedConsultationSummary(value, draft.consultation_id)
  if (!record || !sameId(record.id, draft.id) || !sameId(record.episode_id, draft.episode_id) ||
      record.revision !== draft.revision || record.version !== draft.version + 1 ||
      record.language !== draft.language || record.amendment_reason !== draft.amendment_reason ||
      clinicalFields.some(({ key }) => record[key] !== draft[key])) return null
  return record
}

/** Uncoded CWS conflicts and mismatched versions require a read before another write.
 * Other coded 409s can be resolved outside the editor (for example ending a call). */
export function requiresRecordReload(status: number, code: string | null): boolean {
  return status === 409 && (code === null || [
    'RECORD_CONTEXT_MISMATCH', 'PUBLICATION_VERSION_MISMATCH', 'PUBLICATION_RECEIPT_MISMATCH', 'CLINICAL_RECORD_REQUEST_REFUSED',
  ].includes(code))
}
