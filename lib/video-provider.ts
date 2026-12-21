/** Validate the API handshake before selecting or loading any media client.
 * Current responses without a provider marker remain compatible with the legacy Chime API.
 * New providers require an explicit adapter; they must never fall through to Chime.
 */
import type { ChimeJoinResponse } from './chime'
import type { VideoConnection, VideoConnectionEvents } from './video-connection'

type Provider = 'chime' | 'simulated'
type FailureCode = 'INVALID_RESPONSE' | 'UNSUPPORTED_PROVIDER'
type MediaClients = {
  chime: () => Promise<Pick<typeof import('./video-connection'), 'createVideoConnection'>>
  simulated: () => Promise<Pick<typeof import('./simulated-video-connection'), 'createSimulatedConnection'>>
}
const mediaClients: MediaClients = {
  chime: () => import('./video-connection'),
  simulated: () => import('./simulated-video-connection'),
}

export class VideoJoinFailure extends Error {
  readonly code: FailureCode
  constructor(code: FailureCode) {
    // Never echo payload values: they contain short-lived room credentials.
    super('The video service returned an unsupported or invalid room configuration.')
    this.name = 'VideoJoinFailure'
    this.code = code
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function nonblank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function resolveVideoJoin(value: unknown): { provider: Provider; payload: ChimeJoinResponse } {
  if (!record(value) || !nonblank(value.meeting_id) || !nonblank(value.attendee_id)
    || !nonblank(value.join_token) || !record(value.media_placement)
    || Object.values(value.media_placement).some(item => typeof item !== 'string')
    || (value.join_url !== undefined && typeof value.join_url !== 'string')) {
    throw new VideoJoinFailure('INVALID_RESPONSE')
  }
  const placement = value.media_placement
  // The backend owns transport selection. Never ignore a newer or unsupported
  // launch mode and accidentally start the legacy SDK (and browser devices).
  const launch = value.launch
  if (launch !== undefined) {
    if (!record(launch) || !Number.isSafeInteger(launch.version) || Number(launch.version) < 1
      || !nonblank(launch.mode) || !nonblank(launch.provider)) throw new VideoJoinFailure('INVALID_RESPONSE')
    if (launch.version !== 1 || launch.mode !== 'sdk') throw new VideoJoinFailure('UNSUPPORTED_PROVIDER')
  }
  const markers = [record(launch) ? launch.provider : undefined, value.provider, placement.Provider].filter(item => item !== undefined)
  if (markers.some(item => item !== 'chime' && item !== 'simulated')) throw new VideoJoinFailure('UNSUPPORTED_PROVIDER')
  if (new Set(markers).size > 1) throw new VideoJoinFailure('INVALID_RESPONSE')
  const provider: Provider = markers[0] === 'simulated' ? 'simulated' : 'chime'
  if (provider === 'simulated' && (placement.SignalUrl !== '/api/v1/video/simulated/signal' || placement.MeetingId !== value.meeting_id)) {
    throw new VideoJoinFailure('INVALID_RESPONSE')
  }
  return { provider, payload: value as ChimeJoinResponse }
}

export async function createSupportedVideoConnection(
  value: unknown, audio: HTMLAudioElement, events: VideoConnectionEvents, clients: MediaClients = mediaClients,
): Promise<VideoConnection> {
  const { provider, payload } = resolveVideoJoin(value)
  if (provider === 'simulated') return (await clients.simulated()).createSimulatedConnection(payload, audio, events)
  return (await clients.chime()).createVideoConnection(payload, audio, events)
}
