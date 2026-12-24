/** Labels and hints are in messages: `recordEditor.fields.<message>.label` and `.hint`. */
export const clinicalFields = [
  { key: 'summary', message: 'summary', max: 5000 },
  { key: 'history', message: 'history', max: 10000 },
  { key: 'findings', message: 'findings', max: 10000 },
  { key: 'assessment', message: 'assessment', max: 10000 },
  { key: 'plan', message: 'plan', max: 10000 },
  { key: 'safety_net', message: 'safetyNet', max: 5000 },
] as const
export type ClinicalField = typeof clinicalFields[number]['key']
export type RecordContent = Record<ClinicalField, string> & { language: 'en' | 'de' }
export type PublishedClinicalRecord = RecordContent & {
  id: string; episode_id: string; consultation_id: string; revision: number; version: number
  authored_by: string; approved_by: string | null; published_at: string | null
  created_at: string; updated_at: string; amendment_reason: string | null
}
export type ClinicalRecordState = { draft: PublishedClinicalRecord | null; published: PublishedClinicalRecord | null }
export const emptyRecord: RecordContent = { language: 'en', summary: '', history: '', findings: '', assessment: '', plan: '', safety_net: '' }
export function contentOf(record: PublishedClinicalRecord | null): RecordContent {
  return record ? Object.fromEntries(['language', ...clinicalFields.map(field => field.key)].map(key => [key, record[key as keyof RecordContent]])) as RecordContent : { ...emptyRecord }
}

/** Match the saved draft to the editor, allowing only outer whitespace normalization. */
export function matchesDraft(draft: PublishedClinicalRecord | null, consultationId: string, form: RecordContent, amendment: string) {
  return Boolean(draft && typeof draft.id === 'string' && draft.id.trim() && draft.consultation_id === consultationId
    && Number.isSafeInteger(draft.version) && draft.version > 0
    && draft.approved_by === null && draft.published_at === null && draft.language === form.language
    && (draft.amendment_reason === null || typeof draft.amendment_reason === 'string')
    && (draft.amendment_reason ?? '').trim() === amendment.trim()
    && clinicalFields.every(({ key }) => typeof draft[key] === 'string' && draft[key].trim() === form[key].trim()))
}
export type RecordProblem = 'required' | 'tooLong'
/** Which fields stop a save or publication; the editor words each problem in the page language. */
export function recordErrors(content: RecordContent, publishing: boolean): Partial<Record<ClinicalField, RecordProblem>> {
  const errors: Partial<Record<ClinicalField, RecordProblem>> = {}
  for (const field of clinicalFields) {
    const value = content[field.key].trim()
    if (publishing && !value) errors[field.key] = 'required'
    else if (value.length > field.max) errors[field.key] = 'tooLong'
  }
  return errors
}
