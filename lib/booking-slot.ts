import type { PatientBookingSlot } from './api'

/**
 * A slot's start on the reader's clock, in the slot's own zone (9:00 in German, 9:00 AM in English), formatted
 * like the end times. The API's label stays the slot's key and is the fallback when no exact instant is known.
 */
export function slotClock(slot: Pick<PatientBookingSlot, 'start_at' | 'time_zone'> | null | undefined, fallback: string, locale: string) {
  const start = slot ? Date.parse(slot.start_at) : Number.NaN
  if (!slot || !Number.isFinite(start)) return fallback
  try { return new Date(start).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone: slot.time_zone || 'Europe/Berlin' }) }
  catch { return fallback }
}

/** Carry the server's exact instants through booking; never parse a clock label in the browser's timezone. */
export function resolveBookingSlot(slots: PatientBookingSlot[], label: string, startAt?: string | null) {
  const matches = slots.filter(slot => slot.label === label && (!startAt || slot.start_at === startAt))
  if (matches.length !== 1) throw new Error('This appointment time is no longer available. Go back and choose another time.')
  const slot = matches[0]
  const explicitOffset = /(?:Z|[+-]\d{2}:\d{2})$/
  if (!explicitOffset.test(slot.start_at) || !explicitOffset.test(slot.end_at)
    || !Number.isFinite(Date.parse(slot.start_at)) || !Number.isFinite(Date.parse(slot.end_at))
    || Date.parse(slot.end_at) <= Date.parse(slot.start_at)) {
    throw new Error('The appointment time could not be verified. Please choose another time.')
  }
  return slot
}
