/** A consultation's place in its day's queue, and the workspace keyboard shortcuts. */
export type QueueNeighbour = { id: string; patientName: string; scheduledTime: string | null; status: string; queueState: string | null; waitingMinutes: number | null }
export type QueuePosition = {
  consultationId: string; day: string; timezone: string; position: number; total: number
  previous: QueueNeighbour | null; next: QueueNeighbour | null; nextWaiting: QueueNeighbour | null; waitingCount: number
}

const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const count = (value: unknown, minimum = 0): value is number => Number.isSafeInteger(value) && Number(value) >= minimum
const reference = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
const instant = (value: unknown): value is string => typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value))
const STATES = ['UPCOMING', 'WAITING', 'DUE', 'IN_PROGRESS', 'MISSED']

export const queuePath = (consultationId: string) => `/api/v1/doctor/workspace/${encodeURIComponent(consultationId)}/queue`

function neighbour(value: unknown, self: string): QueueNeighbour | null | undefined {
  if (value === null || value === undefined) return null
  if (!object(value) || !reference(value.consultation_id) || value.consultation_id === self || typeof value.patient_name !== 'string' || !value.patient_name.trim() ||
    value.patient_name.length > 200 || typeof value.status !== 'string' || (value.scheduled_time !== null && value.scheduled_time !== undefined && !instant(value.scheduled_time)) ||
    (value.queue_state !== null && value.queue_state !== undefined && !STATES.includes(value.queue_state as string)) ||
    (value.waiting_duration_minutes !== null && value.waiting_duration_minutes !== undefined && !count(value.waiting_duration_minutes))) return undefined
  return { id: value.consultation_id, patientName: value.patient_name.trim(), scheduledTime: (value.scheduled_time as string | null | undefined) ?? null, status: value.status,
    queueState: (value.queue_state as string | null | undefined) ?? null, waitingMinutes: (value.waiting_duration_minutes as number | null | undefined) ?? null }
}

/** The API reply, bound to the consultation on screen; anything inconsistent is refused, not shown. */
export function queuePosition(value: unknown, consultationId: string): QueuePosition | null {
  if (!object(value) || value.consultation_id !== consultationId || typeof value.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.day) ||
    typeof value.timezone !== 'string' || !count(value.position, 1) || !count(value.total, 1) || value.position > value.total || !count(value.waiting_count)) return null
  const previous = neighbour(value.previous, consultationId), next = neighbour(value.next, consultationId), nextWaiting = neighbour(value.next_waiting, consultationId)
  if (previous === undefined || next === undefined || nextWaiting === undefined) return null
  if ((value.position === 1) !== (previous === null) || (value.position === value.total) !== (next === null)) return null
  return { consultationId, day: value.day, timezone: value.timezone, position: value.position, total: value.total, previous, next, nextWaiting, waitingCount: value.waiting_count }
}

export type ShortcutAction = 'next' | 'previous' | 'waiting' | 'video' | 'documentation' | 'help'
/** Single keys, the same in English and German: N next, P previous, W waiting room, V video, D documentation. */
export const SHORTCUTS: { key: string; action: ShortcutAction }[] = [
  { key: 'n', action: 'next' }, { key: 'p', action: 'previous' }, { key: 'w', action: 'waiting' },
  { key: 'v', action: 'video' }, { key: 'd', action: 'documentation' }, { key: '?', action: 'help' },
]
export type KeyInput = { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; isComposing?: boolean; repeat?: boolean; defaultPrevented?: boolean; editable: boolean }

/** Never while typing, composing, holding a key down, or with Ctrl, Cmd or Alt (those belong to the browser and the system). */
export function shortcutAction(input: KeyInput): ShortcutAction | null {
  if (input.editable || input.isComposing || input.repeat || input.defaultPrevented || input.ctrlKey || input.metaKey || input.altKey) return null
  return SHORTCUTS.find(shortcut => shortcut.key === input.key.toLowerCase())?.action ?? null
}

/** The "save" chord: Ctrl+S, or Cmd+S on a Mac. */
export const isSaveChord = (input: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey?: boolean }) =>
  (input.ctrlKey || input.metaKey) && !input.altKey && !input.shiftKey && input.key.toLowerCase() === 's'

/** Single-key shortcuts can be switched off on a device (WCAG 2.1.4); on by default. */
export const SHORTCUT_PREFERENCE = 'qarevo.doctor.shortcuts.v1'
export function readShortcutsEnabled(): boolean {
  try { return localStorage.getItem(SHORTCUT_PREFERENCE) !== 'off' } catch { return true }
}
export const SHORTCUT_PREFERENCE_CHANGED = 'qarevo:doctor-shortcuts-changed'
export function writeShortcutsEnabled(enabled: boolean) {
  try { if (enabled) localStorage.removeItem(SHORTCUT_PREFERENCE); else localStorage.setItem(SHORTCUT_PREFERENCE, 'off') } catch { /* stays as it is for this page */ }
  window.dispatchEvent(new Event(SHORTCUT_PREFERENCE_CHANGED))
}
export function subscribeShortcutPreference(changed: () => void) {
  window.addEventListener(SHORTCUT_PREFERENCE_CHANGED, changed); window.addEventListener('storage', changed)
  return () => { window.removeEventListener(SHORTCUT_PREFERENCE_CHANGED, changed); window.removeEventListener('storage', changed) }
}
