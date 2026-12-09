import { apiDelete, apiGet, apiPut } from './api'
import type { SecureDocumentMetadata } from './secure-document-access'

/** A document the patient shared with one appointment, as the API lists it. */
export type SharedDocument = {
  fileId: string
  title: string
  recordType: string | null
  contentType: string | null
  fileSize: number | null
  sharedAt: string | null
}

/** The patient's view: whether sharing is on, still open for this appointment, and what is shared. */
export type AppointmentDocumentState = {
  enabled: boolean
  canShare: boolean
  limit: number
  documents: SharedDocument[]
}

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value : null

function sharedDocument(value: unknown): SharedDocument | null {
  if (!record(value) || !text(value.file_id)) return null
  const size = value.file_size
  return {
    fileId: value.file_id as string,
    title: text(value.title) ?? '',
    recordType: text(value.record_type),
    contentType: text(value.content_type),
    fileSize: typeof size === 'number' && Number.isSafeInteger(size) && size >= 0 ? size : null,
    sharedAt: text(value.shared_at),
  }
}

/** Null when the response is missing or not this shape: the section then stays hidden. */
export function parseAppointmentDocuments(value: unknown): AppointmentDocumentState | null {
  if (!record(value) || typeof value.enabled !== 'boolean') return null
  const documents = (Array.isArray(value.documents) ? value.documents : []).map(sharedDocument).filter((item): item is SharedDocument => item !== null)
  const limit = typeof value.limit === 'number' && Number.isSafeInteger(value.limit) && value.limit > 0 ? value.limit : 10
  return { enabled: value.enabled, canShare: value.enabled && value.can_share === true, limit, documents }
}

const id = (value: string) => encodeURIComponent(value)

export const patientAppointmentDocumentsPath = (appointmentId: string) => `/api/v1/patient/appointments/${id(appointmentId)}/documents`

export const shareAppointmentDocument = (appointmentId: string, fileId: string) =>
  apiPut<unknown>(`${patientAppointmentDocumentsPath(appointmentId)}/${id(fileId)}`)

export const withdrawAppointmentDocument = (appointmentId: string, fileId: string) =>
  apiDelete<unknown>(`${patientAppointmentDocumentsPath(appointmentId)}/${id(fileId)}`)

export const clinicianAppointmentDocuments = (appointmentId: string, signal?: AbortSignal) =>
  apiGet<unknown>(`/api/v1/doctor/appointments/${id(appointmentId)}/documents`, undefined, signal)

/** A one-minute download grant; the API records it before the link leaves the server. */
export const clinicianAppointmentDocumentAccess = (appointmentId: string, fileId: string) =>
  apiGet<SecureDocumentMetadata>(`/api/v1/doctor/appointments/${id(appointmentId)}/documents/${id(fileId)}/download`)

/** "1.2 MB" in the reader's language, or null when the size is unknown. */
export function sharedFileSize(bytes: number | null, locale: string) {
  if (bytes === null) return null
  const [value, unit] = bytes < 1024 ? [bytes, 'byte'] : bytes < 1024 * 1024 ? [bytes / 1024, 'kilobyte'] : [bytes / (1024 * 1024), 'megabyte']
  return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: unit === 'byte' ? 0 : 1 }).format(value)
}

/** Record types a patient can choose when uploading; the label keys live in each namespace's `types`. */
export const RECORD_TYPE_KEYS: Readonly<Record<string, string>> = {
  Consultation: 'consultation', Prescription: 'prescription', 'Lab Request': 'labRequest', 'Lab Result': 'labResult',
  Diagnosis: 'diagnosis', Referral: 'referral', 'Medical Document': 'medicalDocument',
}
