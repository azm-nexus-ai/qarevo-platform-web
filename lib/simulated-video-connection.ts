/** Development video provider: synthetic media, real provider-event semantics.
 * The API's simulated provider acts as the media server. This client reports
 * connect and disconnect with its join token, reads presence from provider
 * events, and renders labelled synthetic tiles instead of camera or microphone
 * streams. It never asks for device permissions. Same surface as the Chime connection. */
import { ApiError, apiPost } from './api'
import type { ChimeJoinResponse } from './chime'
import type { VideoConnectionEvents } from './video-connection'

type Presence = { others_connected: number; roles: string[]; ended: boolean }

const LOCAL_TILE = 1, REMOTE_TILE = 2
export const SIMULATED_POLL_MS = 3000

function syntheticStream(label: string, host: HTMLElement): MediaStream | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 320; canvas.height = 180
  const context = canvas.getContext('2d')
  if (!context || typeof canvas.captureStream !== 'function') return null
  const css = getComputedStyle(host)
  const stream = canvas.captureStream(1)
  context.fillStyle = css.getPropertyValue('--brand-navy').trim()
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = css.getPropertyValue('--brand-paper').trim()
  context.font = '600 16px ' + css.getPropertyValue('--service-font-body').trim()
  context.textAlign = 'center'
  context.fillText(label, canvas.width / 2, canvas.height / 2, canvas.width - 32)
  const media = stream as MediaStream & { stopSynthetic?: () => void }
  media.stopSynthetic = () => stream.getTracks().forEach(track => track.stop())
  return stream
}

export async function createSimulatedConnection(payload: ChimeJoinResponse, _audio: HTMLAudioElement, events: VideoConnectionEvents) {
  let closed = false, camera = false, remote = false, timer: ReturnType<typeof setInterval> | undefined, stopping: Promise<void> | undefined
  const streams = new Map<number, MediaStream & { stopSynthetic?: () => void }>()
  const signal = (kind: 'CONNECTED' | 'DISCONNECTED') => apiPost('/api/v1/video/simulated/signal', { join_token: payload.join_token, signal: kind })
  const showRemote = (present: boolean) => {
    if (present && !remote) { remote = true; events.tile({ id: REMOTE_TILE, local: false, active: true }) }
    if (!present && remote) { remote = false; streams.get(REMOTE_TILE)?.stopSynthetic?.(); streams.delete(REMOTE_TILE); events.removeTile(REMOTE_TILE) }
  }
  function denied(error: unknown) {
    if (!(error instanceof ApiError) || ![401, 403, 404, 410].includes(error.status)) return false
    if (!closed) { events.state('closed', 'accessLost'); void stop(false) }
    return true
  }
  let polling = false
  async function poll() {
    if (closed || polling) return
    polling = true
    try {
      const presence = await apiPost<Presence>('/api/v1/video/simulated/presence', { join_token: payload.join_token })
      if (closed) return
      if (presence.ended) { events.state('closed', 'roomEnded'); void stop(false); return }
      events.participants(presence.others_connected)
      showRemote(presence.others_connected > 0)
    } catch (error) { if (!closed && !denied(error)) events.warning('presenceDelayed') }
    finally { polling = false }
  }
  const offline = () => { if (!closed) { events.state('reconnecting'); void signal('DISCONNECTED').catch(() => undefined) } }
  const online = async () => {
    if (closed) return
    try { await signal('CONNECTED'); if (!closed) { events.state('connected'); void poll() } }
    catch (error) { if (!closed && !denied(error)) { events.state('closed', 'connectionClosed'); void stop(false) } }
  }
  async function stop(report = true) {
    if (stopping) return stopping
    closed = true
    if (timer) clearInterval(timer)
    window.removeEventListener('offline', offline); window.removeEventListener('online', online)
    stopping = (async () => {
      streams.forEach(stream => stream.stopSynthetic?.()); streams.clear()
      if (report) await signal('DISCONNECTED').catch(() => undefined)
    })()
    return stopping
  }
  return {
    stop: () => stop(true),
    bindTile(id: number, video: HTMLVideoElement) {
      if (closed) return
      const stream = streams.get(id) ?? syntheticStream(events.simulationLabel, video)
      if (!stream) return
      streams.set(id, stream)
      video.srcObject = stream
      void video.play?.().catch(() => undefined)
    },
    setMicrophone(enabled: boolean) { return !closed && enabled },
    async setCamera(enabled: boolean) {
      if (closed) return false
      if (enabled && !camera) { camera = true; events.tile({ id: LOCAL_TILE, local: true, active: true }) }
      if (!enabled && camera) { camera = false; streams.get(LOCAL_TILE)?.stopSynthetic?.(); streams.delete(LOCAL_TILE); events.removeTile(LOCAL_TILE) }
      return camera
    },
    async start(enableCamera: boolean) {
      events.state('connecting')
      await signal('CONNECTED')
      if (closed) return false
      window.addEventListener('offline', offline); window.addEventListener('online', online)
      events.state('connected')
      if (enableCamera) { camera = true; events.tile({ id: LOCAL_TILE, local: true, active: true }) }
      await poll()
      if (!closed) timer = setInterval(() => void poll(), SIMULATED_POLL_MS)
      return camera
    },
  }
}
