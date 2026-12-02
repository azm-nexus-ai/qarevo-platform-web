/** A physician's practice location as administrators see and edit it. No geocoding: coordinates are typed or pasted. */
export type CoordinatesStatus = 'set' | 'missing' | 'invalid'
export type PracticeLocation = {
  providerId: string; line1: string; line2: string; zip: string; city: string; state: string; country: string
  latitude: number | null; longitude: number | null; coordinatesStatus: CoordinatesStatus; canEdit: boolean; changed: string[] | null
}
export type LocationDraft = { line1: string; line2: string; zip: string; city: string; state: string; country: string; latitude: string; longitude: string; reason: string }
export type LocationPayload = {
  address_line1: string; address_line2: string | null; address_zip: string; address_city: string; address_state: string | null
  address_country: string; latitude: number | null; longitude: number | null; reason: string
}
export type LocationErrorKey = 'line1' | 'line2' | 'zip' | 'city' | 'state' | 'country' | 'latitude' | 'longitude' | 'reason'

const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const text = (value: unknown, max: number): value is string | null => value === null || value === undefined || (typeof value === 'string' && value.length <= max)
const coordinate = (value: unknown, limit: number): value is number | null => value === null || (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit)
const STATUSES: CoordinatesStatus[] = ['set', 'missing', 'invalid']
const FIELDS = ['address_line1', 'address_line2', 'address_zip', 'address_city', 'address_state', 'address_country', 'latitude', 'longitude']

export const locationPath = (providerId: string) => `/api/v1/admin/doctors/${encodeURIComponent(providerId)}/practice-location`

/** The API response, bound to one physician; anything unexpected is refused rather than shown. */
export function practiceLocation(value: unknown, providerId: string): PracticeLocation | null {
  if (!object(value) || value.provider_id !== providerId || typeof value.can_edit !== 'boolean' || !STATUSES.includes(value.coordinates_status as CoordinatesStatus)) return null
  if (!text(value.address_line1, 255) || !text(value.address_line2, 255) || !text(value.address_zip, 20) || !text(value.address_city, 100) ||
    !text(value.address_state, 100) || !text(value.address_country, 100) || !coordinate(value.latitude, 90) || !coordinate(value.longitude, 180)) return null
  if (value.changed !== undefined && (!Array.isArray(value.changed) || value.changed.some(field => !FIELDS.includes(field as string)))) return null
  return {
    providerId, line1: value.address_line1 ?? '', line2: value.address_line2 ?? '', zip: value.address_zip ?? '', city: value.address_city ?? '',
    state: value.address_state ?? '', country: value.address_country ?? '', latitude: value.latitude, longitude: value.longitude,
    coordinatesStatus: value.coordinates_status as CoordinatesStatus, canEdit: value.can_edit, changed: (value.changed as string[] | undefined) ?? null,
  }
}

export const draftFrom = (location: PracticeLocation): LocationDraft => ({
  line1: location.line1, line2: location.line2, zip: location.zip, city: location.city, state: location.state, country: location.country,
  latitude: location.coordinatesStatus === 'set' && location.latitude !== null ? String(location.latitude) : '',
  longitude: location.coordinatesStatus === 'set' && location.longitude !== null ? String(location.longitude) : '', reason: '',
})

/** "52.52" or the German "52,52"; at most 12 decimals. NaN for anything else. */
export function parseCoordinate(input: string): number {
  const value = input.trim().replace(/^\+/, '').replace(/[−–]/, '-')
  const normal = value.includes('.') ? value : value.replace(',', '.')
  return /^-?\d{1,3}(?:\.\d{1,12})?$/.test(normal) ? Number(normal) : Number.NaN
}

/** A pair copied from a map ("52.520008, 13.404954" or "52.520008 13.404954"): latitude first. */
export function splitCoordinatePair(input: string): [string, string] | null {
  const match = input.trim().match(/^\(?\s*([+\-−]?\d{1,2}\.\d+)\s*[,;\s]\s*([+\-−]?\d{1,3}\.\d+)\s*\)?$/)
  return match ? [match[1], match[2]] : null
}

const round5 = (value: number) => Math.round(value * 1e5) / 1e5
const squash = (value: string) => value.split(/\s+/).filter(Boolean).join(' ')

export const LOCATION_TEXT: Record<LocationErrorKey | 'pair' | 'zero', string> = {
  line1: 'Enter the street and number (2 to 255 characters).', line2: 'Keep the second address line under 256 characters.',
  zip: 'Enter the postcode (2 to 20 characters).', city: 'Enter the city.', state: 'Keep the state or region under 101 characters.',
  country: 'Enter the country.', latitude: 'Latitude is a number between -90 and 90.', longitude: 'Longitude is a number between -180 and 180.',
  reason: 'Give a reason of 4 to 500 characters; it is kept in the audit trail.', pair: 'Enter both latitude and longitude, or leave both empty.',
  zero: '0, 0 is not a practice location. Leave the coordinates empty instead.',
}

/** Mirrors the API's rules so mistakes are named before anything is sent. */
export function locationRequest(draft: LocationDraft, messages: Record<LocationErrorKey | 'pair' | 'zero', string> = LOCATION_TEXT): { payload: LocationPayload | null; errors: Partial<Record<LocationErrorKey, string>> } {
  const errors: Partial<Record<LocationErrorKey, string>> = {}
  const line1 = squash(draft.line1), line2 = squash(draft.line2), zip = squash(draft.zip), city = squash(draft.city), state = squash(draft.state), country = squash(draft.country), reason = squash(draft.reason)
  if (line1.length < 2 || line1.length > 255) errors.line1 = messages.line1
  if (line2.length > 255) errors.line2 = messages.line2
  if (zip.length < 2 || zip.length > 20) errors.zip = messages.zip
  if (!city || city.length > 100) errors.city = messages.city
  if (state.length > 100) errors.state = messages.state
  if (country.length < 2 || country.length > 100) errors.country = messages.country
  if (reason.length < 4 || reason.length > 500) errors.reason = messages.reason
  let latitude: number | null = null, longitude: number | null = null
  const hasLatitude = Boolean(draft.latitude.trim()), hasLongitude = Boolean(draft.longitude.trim())
  if (hasLatitude !== hasLongitude) errors[hasLatitude ? 'longitude' : 'latitude'] = messages.pair
  if (hasLatitude) {
    const value = parseCoordinate(draft.latitude)
    if (!Number.isFinite(value) || Math.abs(value) > 90) errors.latitude = messages.latitude; else latitude = round5(value)
  }
  if (hasLongitude) {
    const value = parseCoordinate(draft.longitude)
    if (!Number.isFinite(value) || Math.abs(value) > 180) errors.longitude = messages.longitude; else longitude = round5(value)
  }
  if (latitude === 0 && longitude === 0) errors.latitude = messages.zero
  if (Object.keys(errors).length || (hasLatitude && latitude === null) || (hasLongitude && longitude === null)) return { payload: null, errors }
  return {
    payload: { address_line1: line1, address_line2: line2 || null, address_zip: zip, address_city: city, address_state: state || null, address_country: country, latitude, longitude, reason },
    errors,
  }
}

/** A link to check the pin on OpenStreetMap; opened only when the administrator chooses to. */
export const mapCheckUrl = (latitude: number, longitude: number) => `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`
