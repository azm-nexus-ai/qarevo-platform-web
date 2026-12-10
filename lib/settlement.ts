/** Settlement contracts: statements, lines and fee schedules (amounts in minor units or ten-thousandths). */
import { object, uuid } from './practice'

export type SettlementLine = { consultation_id: string; completed_at: string; coverage_type: string; segment: 'GKV_KNOWN' | 'GKV_UNKNOWN' | 'PRIVATE'; band: number; joint_seconds: number; schedule_key: string; fee_e4: number; tariff_e4_per_minute: string }
export type Statement = {
  id: string; practice_id: string; practice_name?: string | null; period: string; currency: string; status: 'DRAFT' | 'ISSUED'; line_count: number
  net_e4: number; net_minor: number; vat_rate_percent: string; vat_minor: number; gross_minor: number; invoice_number: string | null; issued_at: string | null; version: number
  lines?: SettlementLine[]
}

const int = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
function line(value: unknown): SettlementLine | null {
  return object(value) && uuid(value.consultation_id) && typeof value.completed_at === 'string' && ['GKV_KNOWN', 'GKV_UNKNOWN', 'PRIVATE'].includes(String(value.segment)) &&
    int(value.band) && int(value.joint_seconds) && typeof value.schedule_key === 'string' && int(value.fee_e4) ? value as unknown as SettlementLine : null
}
export function statement(value: unknown): Statement | null {
  if (!object(value) || !uuid(value.id) || !uuid(value.practice_id) || typeof value.period !== 'string' || !/^\d{4}-\d{2}$/.test(value.period) ||
    !['DRAFT', 'ISSUED'].includes(String(value.status)) || !int(value.line_count) || !int(value.net_e4) || !int(value.net_minor) || !int(value.vat_minor) ||
    !int(value.gross_minor) || typeof value.currency !== 'string' || !int(value.version)) return null
  if (value.lines !== undefined) {
    if (!Array.isArray(value.lines)) return null
    const lines = value.lines.map(line)
    if (!lines.every(Boolean)) return null
    return { ...(value as unknown as Statement), lines: lines as SettlementLine[] }
  }
  return value as unknown as Statement
}
export function statements(value: unknown): Statement[] | null {
  if (!object(value) || !Array.isArray(value.statements)) return null
  const rows = value.statements.map(statement)
  return rows.every(Boolean) ? rows as Statement[] : null
}
/** Consultations of a month still waiting for a final attendance record, so not on any statement yet. */
export function unsettled(value: unknown): string[] | null {
  return object(value) && Array.isArray(value.unsettled_consultations) && value.unsettled_consultations.every(uuid) ? value.unsettled_consultations as string[] : null
}

export const previousMonth = () => { const now = new Date(); const date = new Date(now.getFullYear(), now.getMonth() - 1, 1); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}` }

/** A platform fee schedule as the API describes it; amounts in ten-thousandths (e4), minutes as decimal strings. */
export type FeeBand = { number: number; above_minutes: string; up_to_minutes: string | null; reference_minutes: string }
export type FeeSchedule = {
  key: string; jurisdiction: string; currency: string; model: string; effective_from: string
  fees_e4: Record<string, number>; per_minute_e4: Record<string, number>; reference_e4: Record<string, number>
  bands: FeeBand[]; minimum_billable_seconds: number; vat_rate_percent: string; pending_input: string
}
const decimal = (value: unknown): value is string => typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)
const amounts = (value: unknown) => object(value) && Object.values(value).every(int)
function feeBand(value: unknown): FeeBand | null {
  return object(value) && int(value.number) && decimal(value.above_minutes) && (value.up_to_minutes === null || decimal(value.up_to_minutes)) && decimal(value.reference_minutes)
    ? value as unknown as FeeBand : null
}
function feeSchedule(value: unknown): FeeSchedule | null {
  if (!object(value) || typeof value.key !== 'string' || typeof value.jurisdiction !== 'string' || typeof value.currency !== 'string' || !/^[A-Z]{3}$/.test(value.currency) ||
    typeof value.model !== 'string' || typeof value.effective_from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.effective_from) ||
    !amounts(value.fees_e4) || !amounts(value.per_minute_e4) || !amounts(value.reference_e4) || !Array.isArray(value.bands) ||
    !int(value.minimum_billable_seconds) || !decimal(value.vat_rate_percent) || typeof value.pending_input !== 'string') return null
  const bands = value.bands.map(feeBand)
  return bands.every(Boolean) ? { ...(value as unknown as FeeSchedule), bands: bands as FeeBand[] } : null
}
export function feeSchedules(value: unknown): FeeSchedule[] | null {
  if (!object(value) || !Array.isArray(value.schedules)) return null
  const rows = value.schedules.map(feeSchedule)
  return rows.every(Boolean) ? rows as FeeSchedule[] : null
}
