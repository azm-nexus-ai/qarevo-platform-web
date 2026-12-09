'use client'

import { useLocale, useNow, useTranslations } from 'next-intl'
import { appointmentStatusKey } from '@/lib/appointment-status'
import { Suspense, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import PatientPortalShell from '@/components/patient/PatientPortalShell'
import AppointmentRescheduleDialog from '@/components/patient/AppointmentRescheduleDialog'
import AppointmentCancelDialog from '@/components/patient/AppointmentCancelDialog'
import { apiPost } from '@/lib/api'
import { usePatientResource } from '@/lib/use-patient-resource'
import { calendarFile } from '@/lib/calendar-file'
import { roomWindow } from '@/lib/appointment-room'
import { intakeAnswers } from '@/lib/intake-answers'
import IntakeAnswerList from '@/components/patient/IntakeAnswerList'
import AppointmentDocuments from '@/components/patient/AppointmentDocuments'

type Appointment = {
  id: string
  consultation_id: string | null
  episode_id?: string | null
  provider_id: string | null
  provider_name: string | null
  specialty: string | null
  start_at: string
  end_at: string
  time_zone: string | null
  status: string | null
}

type Step = { title: string; text: ReactNode; action: ReactNode }

/** Numbered steps with one action each: the preparation before a visit and what follows it. */
function StepList({ steps }: { steps: Step[] }) {
  return <ol className="mt-5 grid gap-3">
    {steps.map((step, index) => <li key={step.title} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-theme bg-surface-subtle p-4">
      <div className="flex min-w-0 flex-1 items-start gap-3" style={{ minWidth: 'min(100%, 240px)' }}>
        <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface text-sm font-bold text-link border border-theme">{index + 1}</span>
        <div className="min-w-0"><p className="m-0 font-semibold">{step.title}</p><p className="m-0 mt-1 text-sm text-muted">{step.text}</p></div>
      </div>
      {step.action}
    </li>)}
  </ol>
}

const stepLink = (href: string, label: string) => <Link className="inline-flex min-h-11 items-center rounded-xl border border-theme bg-surface px-4 text-link" href={href}>{label}</Link>
const PROVIDER_ID = /^[a-zA-Z0-9_-]{1,80}$/

/** What the patient said in the booking intake, so it can be checked or corrected before the visit. */
function AppointmentIntake({ episodeId, upcoming }: { episodeId: string; upcoming: boolean }) {
  const t = useTranslations('patientAppointmentDetails')
  const resource = usePatientResource<Record<string, unknown>>(`/api/v1/patient/episodes/${encodeURIComponent(episodeId)}/intake`, true)
  const answers = intakeAnswers(resource.data)
  if (resource.loading || (!resource.error && !answers.length)) return null
  return <div className="border-t border-theme py-6">
    <h3 className="text-lg font-semibold">{t('intake.title')}</h3>
    {resource.error ? <div role="alert" className="mt-2 flex flex-wrap items-center gap-3">
      <p className="m-0">{t('intake.loadFailed')}</p>
      <button className="min-h-11 rounded-xl border border-theme px-4 text-link" onClick={resource.retry}>{t('intake.retry')}</button>
    </div> : <>
      {upcoming && <p className="mt-2 max-w-2xl text-muted">{t('intake.text')}</p>}
      <div className="mt-4"><IntakeAnswerList answers={answers} clamp /></div>
      <Link className="mt-4 inline-flex min-h-11 items-center text-link underline" href={`/patient/episodes/${encodeURIComponent(episodeId)}`}>{t('intake.viewEpisode')}</Link>
    </>}
  </div>
}

function AppointmentDetails() {
  const t = useTranslations('patientAppointmentDetails')
  const tStatus = useTranslations('appointmentStatus')
  const appointmentStatus = (status?: string | null) => { const key = appointmentStatusKey(status); return key ? tStatus(key) : status?.replaceAll('_', ' ') || tStatus('unavailable') }
  const params = useSearchParams()
  const id = params.get('appointmentId')
  const resource = usePatientResource<Appointment>(id ? `/api/v1/patient/appointments/${encodeURIComponent(id)}` : null)
  const { data: appointment, loading } = resource
  const error = resource.error ? resource.errorMessage || t('yourAppointmentCouldNotBe') : ''
  const [rescheduleFor, setRescheduleFor] = useState<string | null>(null)
  const [cancelFor, setCancelFor] = useState<string | null>(null)
  const [cancelledId, setCancelledId] = useState<string | null>(null)
  const active = appointment && ['BOOKED', 'SCHEDULED', 'CONFIRMED'].includes(appointment.status || '')
  const finished = appointment?.status === 'COMPLETED'
  // A visit that did not take place: offer a new time instead of a dead end.
  const missed = appointment && ['CANCELLED', 'CANCELED', 'NO_SHOW', 'EXPIRED'].includes(appointment.status || '')
  const locale = useLocale(), dateLocale = locale.startsWith('de') ? 'de-DE' : 'en-GB'
  const now = useNow({ updateInterval: 60_000 })
  const formatTime = (value: string) => new Date(value).toLocaleString(dateLocale, {
    weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: appointment?.time_zone || 'Europe/Berlin',
  })
  /** "in 2 days" / "in 3 Stunden": the nearest sensible unit, only for upcoming appointments. */
  const startsIn = (value: string) => {
    const minutes = Math.round((new Date(value).getTime() - now.getTime()) / 60000)
    if (!Number.isFinite(minutes) || minutes < 0) return null
    const format = new Intl.RelativeTimeFormat(dateLocale, { numeric: 'auto' })
    return minutes < 90 ? format.format(minutes, 'minute') : minutes < 36 * 60 ? format.format(Math.round(minutes / 60), 'hour') : format.format(Math.round(minutes / 1440), 'day')
  }
  const zone = appointment?.time_zone || 'Europe/Berlin'
  const clock = (value: Date) => value.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit', timeZone: zone })
  // The room follows the API's joining window; before and after it there is nothing to open.
  const room = appointment ? roomWindow(appointment.start_at, appointment.end_at, now) : null
  const roomHref = appointment?.consultation_id ? `/patient/video-consultation/waiting-room?consultationId=${encodeURIComponent(appointment.consultation_id)}` : null
  const joinHelp = `/support?q=${encodeURIComponent(t('room.helpTopic'))}`
  const doctor = appointment?.provider_name || t('assignedClinician')
  // Booking again starts with the same physician; a follow-up after a completed visit, otherwise a new video visit.
  const bookAgainHref = appointment?.provider_id && PROVIDER_ID.test(appointment.provider_id)
    ? `/patient/consultation-booking?physicianId=${encodeURIComponent(appointment.provider_id)}&service=${finished ? 'follow-up' : 'video'}`
    : '/patient/find-doctor'
  const joinStep = active && roomHref && room ? {
    title: t('steps.join'),
    text: <>{room.phase === 'before' ? t('room.opensText', { time: clock(room.opensAt) }) : room.phase === 'open' ? t('room.openText', { time: clock(room.closesAt) }) : t('room.closedText', { time: clock(room.closesAt) })}{' '}
      <Link className="text-link underline" href={joinHelp}>{t('room.help')}</Link></>,
    action: room.phase === 'open'
      ? <Link className="inline-flex min-h-11 items-center rounded-xl border border-theme bg-surface px-4 text-link" href={roomHref}>{t('openVideoRoom')}</Link>
      : <span className="inline-flex min-h-11 items-center rounded-xl border border-dashed border-theme px-4 text-sm text-muted">{room.phase === 'before' ? t('room.opensAt', { time: clock(room.opensAt) }) : t('room.closed')}</span>,
  } : null
  // The API refuses once the consultation has started; until the room closes the patient may still call it off.
  const cancellable = active && room?.phase !== 'closed'
  const cancel = async (reason: string) => {
    if (!appointment) return
    await apiPost(`/api/v1/appointments/${encodeURIComponent(appointment.id)}/cancel`, { reason })
    setCancelFor(null)
    setCancelledId(appointment.id)
    resource.retry()
  }
  const addToCalendar = () => {
    if (!appointment) return
    const url = `${window.location.origin}/patient/appointment-details?appointmentId=${encodeURIComponent(appointment.id)}`
    const body = calendarFile({ uid: appointment.id, start: appointment.start_at, end: appointment.end_at, title: t('calendarTitle', { doctor }), description: t('calendarDescription', { url }), url })
    const link = document.createElement('a'), href = URL.createObjectURL(new Blob([body], { type: 'text/calendar;charset=utf-8' }))
    link.href = href; link.download = `qarevo-appointment-${appointment.start_at.slice(0, 10)}.ics`; link.click()
    window.setTimeout(() => URL.revokeObjectURL(href), 1000)
  }
  return <PatientPortalShell title={t('appointmentDetails')} description={t('yourSavedAppointmentCareTeam')}>
    <section className="rounded-3xl border border-theme bg-surface p-6 md:p-8" aria-busy={loading}>
      {loading && <p role="status">{t('loadingYourAppointment')}</p>}
      {!id && <p>{t('selectAnAppointmentToView')}</p>}
      {error && <div role="alert"><p>{error}</p><button className="mt-4 min-h-11 text-link underline" onClick={() => resource.retry()}>{t('retryLoadingAppointment')}</button></div>}
      {appointment && <>
        {cancelledId === appointment.id && <p role="status" className="mb-5 rounded-2xl border border-theme bg-surface-subtle p-4">{t('cancelledNotice')}</p>}
        <p className="text-sm font-medium text-muted">{appointmentStatus(appointment.status)}{active && startsIn(appointment.start_at) ? ` · ${t('startsIn', { relative: startsIn(appointment.start_at) as string })}` : ''}</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">{appointment.provider_name || t('assignedClinician')}</h2>
        {appointment.specialty && <p className="mt-2 text-muted">{appointment.specialty}</p>}
        {active && roomHref && room?.phase === 'open' && <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4" style={{ borderColor: 'var(--success, #09ad70)', background: 'var(--success-soft, rgba(9,173,112,0.08))' }}>
          <p className="m-0 min-w-0 flex-1" style={{ minWidth: 'min(100%, 220px)' }}><strong>{t('room.openNow')}</strong> {t('room.openUntil', { time: clock(room.closesAt) })}</p>
          <Link className="inline-flex min-h-11 items-center rounded-xl px-5 font-semibold text-white" style={{ background: 'linear-gradient(135deg, var(--brand-cyan, #20B5DF) 0%, var(--primary-end, #348CEA) 100%)' }} href={roomHref}>{t('room.joinNow')}</Link>
        </div>}
        <dl className="my-6 grid gap-5 sm:grid-cols-2">
          <div><dt className="text-sm text-muted">{t('starts')}</dt><dd className="mt-1 font-medium">{formatTime(appointment.start_at)}</dd></div>
          <div><dt className="text-sm text-muted">{t('ends')}</dt><dd className="mt-1 font-medium">{formatTime(appointment.end_at)}</dd></div>
          <div><dt className="text-sm text-muted">{t('timeZone')}</dt><dd className="mt-1">{appointment.time_zone || 'Europe/Berlin'}</dd></div>
          <div><dt className="text-sm text-muted">{t('bookingReference')}</dt><dd className="mt-1 break-all">QRV-{appointment.id.slice(0, 8)}</dd></div>
        </dl>
        {appointment.episode_id && <AppointmentIntake episodeId={appointment.episode_id} upcoming={Boolean(active)} />}
        <AppointmentDocuments appointmentId={appointment.id} doctor={doctor} visitNotHeld={Boolean(missed)} />
        {active && <div className="border-t border-theme pt-6">
          <h3 className="text-lg font-semibold">{t('prepareForYourConsultation')}</h3>
          <p className="mt-2 max-w-2xl text-muted">{t('haveYourIdentificationAndMedication')}</p>
          {/* One page per appointment: what to do before, the room itself, and the summary afterwards. */}
          <StepList steps={[
            ...[
              { title: t('steps.device'), text: t('steps.deviceText'), href: '/patient/video-consultation/device-check', label: t('checkCameraAndMicrophone') },
              { title: t('steps.documents'), text: t('steps.documentsText'), href: '/patient/medical-records', label: t('steps.documentsAction') },
              { title: t('steps.questions'), text: t('steps.questionsText'), href: '/patient/messages', label: t('steps.questionsAction') },
            ].map(step => ({ title: step.title, text: step.text, action: stepLink(step.href, step.label) })),
            ...(joinStep ? [joinStep] : []),
          ]} />
          <div className="mt-5 flex flex-wrap gap-3">
            <button className="min-h-11 rounded-xl border border-theme px-4 text-link" onClick={addToCalendar}>{t('addToCalendar')}</button>
            <button className="min-h-11 rounded-xl border border-theme px-4 text-link" onClick={() => setRescheduleFor(id)}>{t('rescheduleAppointment')}</button>
            {cancellable && <button className="min-h-11 rounded-xl border border-theme px-4 font-semibold text-[var(--danger)]" onClick={() => setCancelFor(id)}>{t('cancelAppointment')}</button>}
          </div>
        </div>}
        {finished && <div className="border-t border-theme pt-6">
          <h3 className="text-lg font-semibold">{t('after.title')}</h3>
          <p className="mt-2 max-w-2xl text-muted">{t('after.intro')}</p>
          <StepList steps={[
            ...(appointment.consultation_id ? [{ title: t('yourCareSummary'), text: t('reviewYourClinicianSPublished'),
              action: stepLink(`/patient/consultation-summary?consultationId=${encodeURIComponent(appointment.consultation_id)}`, t('viewCareSummary')) }] : []),
            { title: t('after.followUp'), text: t('after.followUpText'), action: stepLink('/patient/follow-up', t('after.followUpAction')) },
            { title: t('after.prescriptions'), text: t('after.prescriptionsText'), action: stepLink('/patient/prescription-care-plan', t('after.prescriptionsAction')) },
            { title: t('after.book'), text: t('after.bookText', { doctor }), action: stepLink(bookAgainHref, t('after.bookAction')) },
            { title: t('after.questions'), text: t('after.questionsText'), action: stepLink('/patient/messages', t('steps.questionsAction')) },
          ]} />
        </div>}
        {missed && <div className="border-t border-theme pt-6">
          <h3 className="text-lg font-semibold">{t('after.missedTitle')}</h3>
          <p className="mt-2 max-w-2xl text-muted">{t('after.missedText', { doctor })}</p>
          <Link className="mt-4 inline-flex min-h-11 items-center rounded-xl px-5 font-semibold text-white" style={{ background: 'linear-gradient(135deg, var(--brand-cyan, #20B5DF) 0%, var(--primary-end, #348CEA) 100%)' }} href={bookAgainHref}>{t('after.missedAction')}</Link>
        </div>}
        <p className="mt-6 text-sm text-muted">{t('paymentAndInsuranceVerificationAre')}</p>
      </>}
      <Link className="mt-6 inline-flex min-h-11 items-center text-link underline" href="/patient/appointments">{t('backToAppointments')}</Link>
    </section>
    {cancelFor === id && appointment && cancellable && <AppointmentCancelDialog summary={`${doctor} · ${formatTime(appointment.start_at)}`} onClose={() => setCancelFor(null)} onConfirm={cancel} />}
    {rescheduleFor === id && appointment && <AppointmentRescheduleDialog appointment={{ id: appointment.id, providerId: appointment.provider_id, physician: appointment.provider_name || t('assignedClinician') }} onClose={() => setRescheduleFor(null)} onSaved={() => { setRescheduleFor(null); resource.retry() }} />}
  </PatientPortalShell>
}

export default function AppointmentDetailsPage() {
  const t = useTranslations('patientAppointmentDetails')
  return <Suspense fallback={<p role="status" className="p-8">{t('loadingAppointment')}</p>}><AppointmentDetails /></Suspense>
}
