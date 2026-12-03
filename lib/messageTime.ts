import { TIME_ZONE } from '@/i18n/locale'

const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
const parse = (iso?: string | null) => {
  if (!iso) return null
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

/**
 * When a message was sent, on the Berlin clock and in the reader's language: the time for today, the day
 * for this year, the full date before that. Without the API's ISO time the server's own label is shown.
 */
export function messageTime(iso: string | null | undefined, fallback: string, locale: string, now = new Date()): string {
  const date = parse(iso)
  if (!date) return fallback
  const day = DAY.format(date), today = DAY.format(now)
  if (day === today) return date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone: TIME_ZONE })
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }), timeZone: TIME_ZONE })
}

/** How long ago someone was last seen: relative within a day ("5 minutes ago", "vor 5 Minuten"), otherwise the day. */
export function lastSeenAgo(iso: string | null | undefined, locale: string, now = new Date()): { relative: string } | { date: string } | null {
  const date = parse(iso)
  if (!date) return null
  const seconds = Math.max(0, (now.getTime() - date.getTime()) / 1000)
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (seconds < 3600) return { relative: relative.format(-Math.max(1, Math.floor(seconds / 60)), 'minute') }
  if (seconds < 86400) return { relative: relative.format(-Math.floor(seconds / 3600), 'hour') }
  return { date: date.toLocaleDateString(locale, { day: 'numeric', month: 'long', timeZone: TIME_ZONE }) }
}
