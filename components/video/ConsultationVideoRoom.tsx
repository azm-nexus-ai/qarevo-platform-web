'use client'

import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import ServicePanel from '@/components/branding/ServicePanel'
import { CLIENT_MESSAGES, REFUSAL_CODES } from '@/lib/client-errors'
import { ApiError, apiPost, getApiErrorCode, getApiErrorText } from '@/lib/api'
import { useAccountScope, usePatientResource } from '@/lib/use-patient-resource'
import { createSupportedVideoConnection, VideoJoinFailure } from '@/lib/video-provider'
import type { VideoConnection, VideoConnectionEvents, VideoState, VideoTile, VideoWarning } from '@/lib/video-connection'
import FeatureAvailability from '@/components/ui/FeatureAvailability'
import '@/components/doctor/doctor-clinical.css'
import './consultation-room.css'

type Props = { role: 'patient' | 'doctor' }
type Consultation = { consultation_id: string; status: string | null; scheduled_at: string | null; patient_name?: string | null; provider_names?: string[]; episode_id?: string | null }

function MediaTile({ tile, connection, local, name, camera }: { tile?: VideoTile; connection: VideoConnection | null; local: boolean; name: string; camera?: boolean }) {
  const t = useTranslations('videoRoom')
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => { if (tile && video.current) connection?.bindTile(tile.id, video.current) }, [connection, tile])
  return <figure className='consultation-media-tile'>
    {tile ? <video ref={video} autoPlay playsInline muted={local} aria-label={local ? t('localPreview') : t('remoteVideo', { name })} /> : <div className='consultation-media-placeholder'><span aria-hidden='true'>{name.split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join('')}</span><p>{local ? camera ? t('preparingCamera') : t('cameraOffSelf') : t('waitingOther')}</p></div>}
    <figcaption><strong>{local ? t('you') : name}</strong><span>{tile ? tile.active ? t('cameraOn') : t('cameraPaused') : t('cameraOff')}</span></figcaption>
  </figure>
}

export default function ConsultationVideoRoom({ role }: Props) {
  const t = useTranslations('videoRoom')
  const scope = useAccountScope()
  const [deniedId, setDeniedId] = useState<string | null>(null)
  const [suspended, setSuspended] = useState(false)
  const [restores, setRestores] = useState(0)
  useEffect(() => {
    // Drop private content and media before a history snapshot can be frozen.
    const hide = (event: PageTransitionEvent) => {
      if (event.persisted) flushSync(() => setSuspended(true))
    }
    const show = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      setRestores(count => count + 1)
      setSuspended(false)
    }
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    return () => {
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
    }
  }, [])
  const params = useSearchParams()
  const id = params.get('consultationId')
  const validId = Boolean(id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
  if (suspended) return null
  if (!validId || !id) return <FeatureAvailability title={t('selectAppointment')} description={t('selectAppointmentText')} actions={[
    { href: `/${role}/appointments`, label: t('viewAppointments') },
    ...(role === 'patient' ? [{ href: '/patient/video-consultation/device-check', label: t('checkDevices') }] : []),
  ]} />
  if (!scope) return null
  const roomKey = JSON.stringify([scope, role, id])
  if (deniedId === roomKey) return <ServicePanel titleId="video-room-title" busy={false} className="consultation-room">
    <h1 id="video-room-title">{t('title')}</h1>
    <p role="alert">{t('accessLost')}</p>
    <Link className="clinical-action" href={`/${role}/appointments`}>{t('backToAppointments')}</Link>
  </ServicePanel>
  return <VerifiedVideoRoom key={roomKey + restores} role={role} id={id} restored={restores > 0} onDenied={() => setDeniedId(roomKey)}/>
}

function VerifiedVideoRoom({ role, id, restored, onDenied }: Props & { id: string; restored: boolean; onDenied: () => void }) {
  const t = useTranslations('videoRoom'), dateLocale = useLocale().startsWith('de') ? 'de-DE' : []
  const {data, loading, error:metadataError, errorStatus, retry} = usePatientResource<Consultation>(
    `/api/v1/consultations/${id}`, false, { abortOnCleanup: true }
  )
  const consultation = data?.consultation_id === id ? data : null
  const mismatched = !loading && !metadataError && !consultation
  const [state, setState] = useState<VideoState | 'ready'>('ready')
  const [error, setError] = useState('')
  const clientText = useTranslations('clientErrors')
  const [warning, setWarning] = useState<VideoWarning | null>(null)
  function localFailure(failure: unknown) {
    const code = getApiErrorCode(failure)
    if (code && Object.hasOwn(REFUSAL_CODES, code)) return clientText(REFUSAL_CODES[code])
    // The existing disabled development service has no structured refusal code.
    if (failure instanceof ApiError && failure.status === 503 &&
        getApiErrorText(failure) === 'Live video is not enabled in this development environment. Your appointment remains saved.') {
      return t('videoDisabled')
    }
    if (failure instanceof Error && Object.hasOwn(CLIENT_MESSAGES, failure.message)) return clientText(CLIENT_MESSAGES[failure.message])
    return null
  }
  const [notice, setNotice] = useState('')
  const [tiles, setTiles] = useState<VideoTile[]>([])
  const [others, setOthers] = useState(0)
  const [microphone, setMicrophone] = useState(true)
  const [camera, setCamera] = useState(false)
  const [cameraOnJoin, setCameraOnJoin] = useState(!restored)
  const [cameraBusy, setCameraBusy] = useState(false)
  const [ending, setEnding] = useState(false)
  const [ended, setEnded] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const audio = useRef<HTMLAudioElement>(null)
  const endDialog = useRef<HTMLDialogElement>(null)
  const connection = useRef<VideoConnection | null>(null)
  // The media tiles bind to the connection that is in use; the ref serves the handlers, this state the render.
  const [activeConnection, setActiveConnection] = useState<VideoConnection | null>(null)
  const attempt = useRef(0)
  const busy = useRef(false)

  useEffect(() => {
    const stop = () => { attempt.current++; void connection.current?.stop(); connection.current = null; setActiveConnection(null); busy.current = false }
    window.addEventListener('pagehide', stop)
    return () => { window.removeEventListener('pagehide', stop); stop() }
  }, [])
  useEffect(() => { const dialog=endDialog.current; if(confirmEnd) dialog?.showModal(); return()=>dialog?.close() },[confirmEnd])
  // Patients check in when they open the room, so their clinician's queue shows them as waiting.
  // Best effort: joining the call never depends on it. Before the room opens, check in again at the opening time.
  const [checkIn, setCheckIn] = useState<{ checked_in_at: string | null; opens_at: string | null } | null>(null)
  const consultationStatus = consultation?.status ?? null, consultationLoaded = Boolean(consultation)
  useEffect(() => {
    if (role !== 'patient' || !consultationLoaded || ['ENDED', 'CANCELLED', 'COMPLETED'].includes(consultationStatus || '')) return
    let live = true, timer: number | undefined
    const attemptCheckIn = () => apiPost<{ checked_in_at: string | null; opens_at: string | null }>(`/api/v1/consultations/${encodeURIComponent(id)}/check-in`, {})
      .then(result => {
        if (!live) return
        setCheckIn(result)
        const wait = result.opens_at ? new Date(result.opens_at).getTime() - Date.now() : NaN
        if (!result.checked_in_at && wait > 0 && wait < 3 * 3_600_000) timer = window.setTimeout(attemptCheckIn, wait + 1_000)
      })
      .catch(() => { /* the call itself still works; the clinician sees the patient when they join */ })
    void attemptCheckIn()
    return () => { live = false; window.clearTimeout(timer) }
  }, [role, id, consultationLoaded, consultationStatus])

  async function join() {
    if (!consultation || busy.current || !audio.current || ended) return
    busy.current = true
    const version = ++attempt.current
    setState('connecting'); setWarning(null); setError(''); setNotice(''); setTiles([]); setOthers(0)
    try {
      await connection.current?.stop()
      if (version !== attempt.current) return
      // Only an explicit join starts these tasks. The join payload names the provider,
      // so its media client (Chime SDK or the simulated one) loads after the handshake.
      const payload = await apiPost<unknown>(`/api/v1/consultations/${id}/video-session/join`, {})
      if (version !== attempt.current) return
      const current = () => version === attempt.current
      const callbacks: VideoConnectionEvents = {
        simulationLabel: t('simulationLabel'),
        state(next, reason) {
          if (!current()) return
          setState(next)
          if (next === 'closed') {
            setTiles([]); setOthers(0); setCamera(false); setActiveConnection(null)
            if (reason === 'accessLost') { onDenied(); return }
            if (reason === 'roomEnded') setEnded(true)
            setNotice(t(reason === 'roomEnded' ? 'roomEnded' : 'connectionClosed'))
          }
        },
        tile(tile: VideoTile) { if (current()) setTiles(items => [...items.filter(item => item.id !== tile.id), tile]) },
        removeTile(tileId: number) { if (current()) setTiles(items => items.filter(item => item.id !== tileId)) },
        participants(count) {
          if (!current()) return
          setOthers(count)
          setWarning(previous => previous === 'presenceDelayed' ? null : previous)
        },
        warning(reason) { if (current()) setWarning(reason) },
      }
      // The shared boundary validates the response before either lazy media client loads.
      const room = await createSupportedVideoConnection(payload, audio.current, callbacks)
      if (!current()) { await room.stop(); return }
      connection.current = room
      setActiveConnection(room)
      const enabled = await room.start(cameraOnJoin)
      if (current()) { setCamera(Boolean(enabled)); setMicrophone(true) }
    } catch (failure) {
      if (version === attempt.current) {
        setState('closed')
        if (failure instanceof ApiError && [401, 403, 404, 410].includes(failure.status)) { onDenied(); return }
        setError(failure instanceof VideoJoinFailure
          ? t(failure.code === 'UNSUPPORTED_PROVIDER' ? 'unsupportedProvider' : 'invalidJoinResponse')
          : localFailure(failure) || (failure instanceof Error && failure.name === 'NotAllowedError'
            ? t('micDenied') : t('connectFailed')))
      }
    } finally { if (version === attempt.current) busy.current = false }
  }
  async function leave() {
    attempt.current++; busy.current = false
    const room = connection.current; connection.current = null; setActiveConnection(null)
    setState('closed'); setTiles([]); setOthers(0); setCamera(false); setNotice(t('leftCall'))
    await room?.stop()
  }
  async function toggleCamera() {
    if (cameraBusy) return
    setCameraBusy(true); setWarning(null); setError('')
    try { setCamera(Boolean(await connection.current?.setCamera(!camera))) }
    catch { setError(t('cameraFailed')) }
    finally { setCameraBusy(false) }
  }
  async function endCall() {
    if (ending) return
    setEnding(true); setError('')
    try {
      await apiPost(`/api/v1/consultations/${id}/video-session/end`, { consultation_id: id })
      await leave(); setConfirmEnd(false); setEnded(true)
      setNotice(t('endedDoctor'))
    } catch (failure) {
      if (failure instanceof ApiError && [401, 403, 404, 410].includes(failure.status)) {
        onDenied()
        return
      }
      setConfirmEnd(false)
      setError(localFailure(failure) || t('endFailed'))
    }
    finally { setEnding(false) }
  }
  if (mismatched || metadataError) {
    const denied = mismatched || (errorStatus !== null && [401, 403, 404, 410].includes(errorStatus))
    return <ServicePanel titleId="video-room-title" busy={loading} className="consultation-room">
      <h1 id="video-room-title">{t('title')}</h1>
      <p role="alert">{t(errorStatus === 404 ? 'notFound' : denied ? 'accessLost' : 'checkFailed')}</p>
      {denied ? <Link className="clinical-action" href={`/${role}/appointments`}>{t('backToAppointments')}</Link>
        : <button className="clinical-action" disabled={loading} onClick={retry}>{t('retryCheck')}</button>}
    </ServicePanel>
  }
  const connected = state === 'connected' || state === 'reconnecting'
  const closedByServer = ['ENDED','CANCELLED','COMPLETED'].includes(consultation?.status || '')
  const canJoin = Boolean(consultation && !ended && !closedByServer)
  const otherName = role === 'doctor' ? consultation?.patient_name || t('patient') : consultation?.provider_names?.join(', ') || t('clinician')
  const localTile=tiles.find(tile=>tile.local)
  const remoteTiles=tiles.filter(tile=>!tile.local)
  const status = loading ? t('statusVerifying') : ended || closedByServer ? t('statusEnded') : state === 'connecting' ? t('statusConnecting') : state === 'reconnecting' ? t('statusReconnecting') : connected ? t('statusConnected') : t('statusNotConnected')
  return <ServicePanel className='consultation-room' titleId='video-room-title' busy={loading}>
    <header className='consultation-room-header'><div><p className='consultation-eyebrow'>{t('eyebrow')}</p><h1 id='video-room-title'>{t('title')}</h1><p className='consultation-room-subtitle'>{t('privacyNote')}</p></div><span className='consultation-connection-status' data-connected={connected}>{status}</span></header>
    <audio ref={audio} autoPlay/>
    <div className='consultation-context'><div><span>{role==='doctor'?t('patient'):t('clinician')}</span><strong>{otherName}</strong></div><div><span>{t('appointment')}</span><strong>{consultation?.scheduled_at?new Date(consultation.scheduled_at).toLocaleString(dateLocale, {dateStyle:'medium',timeStyle:'short'}):t('timeAtJoin')}</strong></div><div><span>{t('participants')}</span><strong>{connected?t('connectedCount', { count: others + 1 }):t('waitingToJoin')}</strong></div></div>
    <p className='consultation-live-status' role='status' aria-live='polite'>{loading?t('verifyingAppointment'):state==='connecting'?t('connectingDevices'):state==='reconnecting'?t('interrupted'):state==='connected'&&warning?t(warning):state==='connected'?(others?t('connectedPresent'):t('connectedWaiting')):notice||(closedByServer?t('closed'):restored?t('restored'):t('readyToJoin'))}</p>
    {role==='patient'&&!connected&&checkIn&&(checkIn.checked_in_at||checkIn.opens_at)&&<p className='consultation-checkin' role='status'>{checkIn.checked_in_at?t('checkedIn',{time:new Date(checkIn.checked_in_at).toLocaleTimeString(dateLocale,{hour:'2-digit',minute:'2-digit'})}):t('checkInOpens',{time:new Date(checkIn.opens_at!).toLocaleTimeString(dateLocale,{hour:'2-digit',minute:'2-digit'})})}</p>}
    {error&&<div role='alert' className='consultation-error'>{error}</div>}
    <div className='consultation-video-grid' aria-label={t('participantsLabel')}>
      <MediaTile tile={localTile} connection={activeConnection} local name={t('you')} camera={camera}/>
      {remoteTiles.length?remoteTiles.map(tile=><MediaTile key={tile.id} tile={tile} connection={activeConnection} local={false} name={otherName}/>):<MediaTile connection={activeConnection} local={false} name={otherName}/>}
    </div>
    {!connected && state!=='connecting' && canJoin&&<div className='consultation-prejoin'><label><input type='checkbox' checked={cameraOnJoin} onChange={event=>setCameraOnJoin(event.target.checked)}/>{t('enableCamera')}</label><button className='clinical-action clinical-action--primary' disabled={loading} onClick={join}>{t('join')}</button></div>}
    {(connected||state==='connecting')&&<div className='consultation-controls' aria-label={t('controls')}>
      {connected&&<><button className='clinical-action' aria-pressed={!microphone} onClick={()=>setMicrophone(connection.current?.setMicrophone(!microphone)||false)}>{microphone?t('mute'):t('unmute')}</button><button className='clinical-action' aria-pressed={camera} disabled={cameraBusy} onClick={toggleCamera}>{cameraBusy?t('updatingCamera'):camera?t('cameraTurnOff'):t('cameraTurnOn')}</button><button className='clinical-action' onClick={()=>{void audio.current?.play().catch(()=>setError(t('audioBlocked')))}}>{t('enableAudio')}</button></>}
      <button className='clinical-action clinical-action--danger' onClick={leave}>{t('leave')}</button>{role==='doctor'&&connected&&<button className='clinical-action clinical-action--danger' onClick={()=>setConfirmEnd(true)}>{t('endForAll')}</button>}
    </div>}
    <dialog ref={endDialog} className='consultation-end-dialog' aria-labelledby='end-call-title' onCancel={()=>setConfirmEnd(false)}><h2 id='end-call-title'>{t('confirmTitle')}</h2><p>{t('confirmText')}</p><div className='clinical-actions'><button className='clinical-action' disabled={ending} onClick={()=>setConfirmEnd(false)}>{t('keepOpen')}</button><button className='clinical-action clinical-action--danger' disabled={ending} onClick={endCall}>{ending?t('ending'):t('confirmEnd')}</button></div></dialog>
    <footer className='consultation-room-footer'><Link className='clinical-action' href={`/${role}/appointments`}>{t('backToAppointments')}</Link>{role==='doctor'&&<Link className='clinical-action' href={`/doctor/workspace/${id}`}>{t('openWorkspace')}</Link>}{role==='doctor'&&consultation?.episode_id&&<Link className='clinical-action clinical-action--ai' href={`/doctor/episodes/${consultation.episode_id}`}>{t('viewDraft')}</Link>}</footer>
  </ServicePanel>
}
