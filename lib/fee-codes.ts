import { apiGet, apiPost, apiPut } from './api'

/** One GOÄ code of the catalog the API serves. Multipliers are in hundredths (2.30 = 230). */
export type FeeCode = {
  code: string
  points: number
  labelDe: string
  threshold: number
  maximum: number
  excludes: string[]
  onlyWith: string[] | null
}

export type FeeItem = { code: string; points: number; factor: number; amountCents: number; justification: string | null; labelDe: string | null }

export type FeeSelection = { status: 'DRAFT' | 'RELEASED'; version: number; totalCents: number; releasedAt: string | null; items: FeeItem[] }

export type FeeReason = 'STATUTORY' | 'VISIT_NOT_HELD' | 'NOT_STARTED'

export type FeeState = {
  eligible: boolean
  reason: FeeReason | null
  catalog: { key: string; reviewed: boolean; pointValue: number; codes: FeeCode[] }
  releaseRequiresReview: boolean
  selection: FeeSelection | null
}

/** A row the physician is editing: the multiplier as typed, so "2,3" survives until it is checked. */
export type FeeDraftRow = { code: string; factor: string; justification: string }

export type FeeProblem = 'unknown' | 'duplicate' | 'factor' | 'justification' | 'tooLong'

export const MAX_FEE_ITEMS = 20
export const MAX_JUSTIFICATION = 500

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value : null
const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
const codes = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

/** "2.3", "2,30" or 2.3 as hundredths (230); null for anything else, including a third decimal. */
export function hundredths(value: unknown): number | null {
  const raw = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim().replace(',', '.') : ''
  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(raw)
  if (!match) return null
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
}

/** The point value in hundred-thousandths of a cent (5.82873 ct = 582873). */
function pointValue(value: unknown): number | null {
  const match = typeof value === 'string' ? /^(\d{1,3})\.(\d{1,5})$/.exec(value) : null
  return match ? Number(match[1]) * 100000 + Number(match[2].padEnd(5, '0')) : null
}

/** Points x point value x multiplier, rounded once to whole cents (half up), as § 5 GOÄ asks. */
export function feeCents(points: number, factorHundredths: number, pointValueScaled: number): number {
  const scaled = points * pointValueScaled * factorHundredths // cents x 10^7, exact in a double for these sizes
  return Math.floor((scaled + 5_000_000) / 10_000_000)
}

function feeCode(value: unknown): FeeCode | null {
  if (!record(value) || !text(value.code) || !count(value.points)) return null
  const threshold = hundredths(value.threshold), maximum = hundredths(value.maximum)
  if (threshold === null || maximum === null) return null
  return { code: value.code as string, points: value.points as number, labelDe: text(value.label_de) ?? '', threshold, maximum,
    excludes: codes(value.excludes), onlyWith: Array.isArray(value.only_with) ? codes(value.only_with) : null }
}

function feeItem(value: unknown): FeeItem | null {
  if (!record(value) || !text(value.code)) return null
  const factor = hundredths(value.factor), points = count(value.points), amount = count(value.amount_cents)
  if (factor === null || points === null || amount === null) return null
  return { code: value.code as string, points, factor, amountCents: amount, justification: text(value.justification), labelDe: text(value.label_de) }
}

function selection(value: unknown): FeeSelection | null {
  if (!record(value) || (value.status !== 'DRAFT' && value.status !== 'RELEASED') || !count(value.version)) return null
  const items = (Array.isArray(value.items) ? value.items : []).map(feeItem)
  if (items.some(item => item === null)) return null
  return { status: value.status, version: value.version as number, totalCents: count(value.total_cents) ?? 0,
    releasedAt: text(value.released_at), items: items as FeeItem[] }
}

/** Null while the feature is off or the answer is not this shape: the section then stays hidden. */
export function parseFeeState(value: unknown): FeeState | null {
  if (!record(value) || value.enabled !== true || !record(value.catalog)) return null
  const catalog = value.catalog
  const scaled = pointValue(catalog.point_value_cents)
  const list = (Array.isArray(catalog.codes) ? catalog.codes : []).map(feeCode)
  if (scaled === null || !text(catalog.key) || list.some(item => item === null)) return null
  const reason = value.reason === 'STATUTORY' || value.reason === 'VISIT_NOT_HELD' || value.reason === 'NOT_STARTED' ? value.reason : null
  const current = value.selection === null || value.selection === undefined ? null : selection(value.selection)
  if (value.selection && !current) return null
  return {
    eligible: value.eligible === true,
    reason: value.eligible === true ? null : reason,
    catalog: { key: catalog.key as string, reviewed: catalog.status === 'REVIEWED', pointValue: scaled, codes: list as FeeCode[] },
    releaseRequiresReview: value.release_requires_review === true,
    selection: current,
  }
}

/** Anchor of the fee section on the appointment page, linked from the case status line. */
export const FEES_ANCHOR = 'fee-codes'

/**
 * Where billing stands for the case status line (D9). `off` while the feature is off or the
 * clinician cannot read it; `released` means released for invoicing, never that anything was billed.
 */
export type BillingStage =
  | { kind: 'loading' | 'off' | 'failed' | 'statutory' | 'notHeld' | 'notStarted' | 'none' | 'draft' }
  | { kind: 'released'; releasedAt: string | null }

export function billingStage(state: FeeState | null): BillingStage {
  if (!state) return { kind: 'off' }
  if (!state.eligible) return { kind: state.reason === 'STATUTORY' ? 'statutory' : state.reason === 'VISIT_NOT_HELD' ? 'notHeld' : 'notStarted' }
  if (!state.selection) return { kind: 'none' }
  return state.selection.status === 'RELEASED' ? { kind: 'released', releasedAt: state.selection.releasedAt } : { kind: 'draft' }
}

/** The multiplier as the interface shows it: 2,30 in German, 2.30 in English. */
export function factorText(factor: number, locale: string): string {
  const value = (factor / 100).toFixed(2)
  return locale.startsWith('de') ? value.replace('.', ',') : value
}

/** Problems of each row (by index) and the first pair of codes that cannot be billed together. */
export function checkDraft(rows: FeeDraftRow[], catalog: FeeState['catalog']) {
  const byCode = new Map(catalog.codes.map(item => [item.code, item]))
  const problems: Array<FeeProblem | null> = []
  const seen = new Set<string>()
  for (const row of rows) {
    const entry = byCode.get(row.code)
    const factor = hundredths(row.factor)
    const reason = row.justification.trim()
    if (!entry) problems.push('unknown')
    else if (seen.has(row.code)) problems.push('duplicate')
    else if (factor === null || factor < 100 || factor > entry.maximum) problems.push('factor')
    else if (reason.length > MAX_JUSTIFICATION) problems.push('tooLong')
    else if (factor > entry.threshold && !reason) problems.push('justification')
    else problems.push(null)
    seen.add(row.code)
  }
  let conflict: [string, string] | null = null
  const chosen = rows.map(row => byCode.get(row.code)).filter((item): item is FeeCode => Boolean(item))
  const clash = (a: FeeCode, b: FeeCode) => a.excludes.includes(b.code) || (a.onlyWith !== null && !a.onlyWith.includes(b.code))
  outer: for (let i = 0; i < chosen.length; i++) {
    for (let j = i + 1; j < chosen.length; j++) {
      if (chosen[i].code !== chosen[j].code && (clash(chosen[i], chosen[j]) || clash(chosen[j], chosen[i]))) { conflict = [chosen[i].code, chosen[j].code]; break outer }
    }
  }
  return { problems, conflict }
}

export function draftRows(current: FeeSelection | null, locale: string): FeeDraftRow[] {
  return (current?.items ?? []).map(item => ({ code: item.code, factor: factorText(item.factor, locale), justification: item.justification ?? '' }))
}

const path = (appointmentId: string) => `/api/v1/doctor/appointments/${encodeURIComponent(appointmentId)}/fees`
const version = (value: number) => ({ 'If-Match': `"${value}"` })

export const getAppointmentFees = (appointmentId: string, signal?: AbortSignal) => apiGet<unknown>(path(appointmentId), undefined, signal)

/** Replace the draft. The first save has no version yet; every later one sends the version it was based on. */
export function saveAppointmentFees(appointmentId: string, rows: FeeDraftRow[], basedOn: number | null) {
  const items = rows.map(row => {
    const factor = hundredths(row.factor)
    return { code: row.code, factor: factor === null ? row.factor : (factor / 100).toFixed(2), justification: row.justification.trim() || null }
  })
  return apiPut<unknown>(path(appointmentId), { items }, basedOn === null ? undefined : version(basedOn))
}

export const releaseAppointmentFees = (appointmentId: string, basedOn: number) =>
  apiPost<unknown>(`${path(appointmentId)}/release`, {}, version(basedOn))
