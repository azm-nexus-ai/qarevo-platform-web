/**
 * When the video room of one appointment can be joined, as the API enforces it
 * (platform API `src/use_cases/join_video_session.py`): from 15 minutes before the start
 * until 30 minutes after the end. Before that the room refuses; afterwards it is closed.
 */
export const ROOM_OPENS_MINUTES_BEFORE = 15
export const ROOM_CLOSES_MINUTES_AFTER = 30

export type RoomPhase = 'before' | 'open' | 'closed'
export type RoomWindow = { phase: RoomPhase; opensAt: Date; closesAt: Date }

export function roomWindow(start: string, end: string, now: Date): RoomWindow | null {
  const startAt = Date.parse(start), endAt = Date.parse(end)
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) return null
  const opensAt = new Date(startAt - ROOM_OPENS_MINUTES_BEFORE * 60_000), closesAt = new Date(endAt + ROOM_CLOSES_MINUTES_AFTER * 60_000)
  const phase: RoomPhase = now < opensAt ? 'before' : now > closesAt ? 'closed' : 'open'
  return { phase, opensAt, closesAt }
}
