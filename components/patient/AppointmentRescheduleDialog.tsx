'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { apiPost, getApiErrorDetail, getPatientBookingAvailability, getPatientBookingSlots, type PatientBookingSlot } from '@/lib/api'
import { resolveBookingSlot } from '@/lib/booking-slot'
import { useModalDialog } from '@/lib/use-modal-dialog'

type Props = {
  appointment: { id: string; providerId?: string | null; physician: string }
  onClose: () => void
  onSaved: () => void
}

export default function AppointmentRescheduleDialog({ appointment, onClose, onSaved }: Props) {
  const t = useTranslations('reschedule')
  const locale = useLocale().startsWith('de') ? 'de-DE' : 'en-GB'
  // Opens as a modal and returns focus to the button that opened it.
  const dialog = useModalDialog()
  const [dates, setDates] = useState<string[]>([])
  const [date, setDate] = useState('')
  const [slots, setSlots] = useState<PatientBookingSlot[]>([])
  const [selected, setSelected] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    if (!appointment.providerId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- an appointment without a clinician cannot be rescheduled
      setLoading(false)
      setError(t('thisAppointmentHasNoAssigned'))
      return
    }
    getPatientBookingAvailability(appointment.providerId).then(data => {
      if (!active) return
      const available = data.availability.filter(day => (day.slot_count || 0) > 0).map(day => day.date)
      setDates(available)
      if (!available.length) setError(t('noNewTimesAreAvailable'))
    }).catch(error => {
      if (active) setError(getApiErrorDetail(error) || t('availabilityCouldNotBeLoaded'))
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [appointment.providerId, t])

  useEffect(() => {
    if (!date || !appointment.providerId) return
    let active = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading state of the times request this effect starts
    setLoading(true)
    setError('')
    getPatientBookingSlots(appointment.providerId, date).then(data => {
      if (!active) return
      setSlots(data.slot_details || [])
      if (!data.slot_details?.length) setError(t('noTimesRemainOnThis'))
    }).catch(error => {
      if (active) setError(getApiErrorDetail(error) || t('timesCouldNotBeLoaded'))
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [date, appointment.providerId, t])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (saving) return
    if (!date || !selected || !appointment.providerId) {
      setError(t('selectAnAvailableDateAnd'))
      return
    }
    setSaving(true)
    setError('')
    try {
      const fresh = await getPatientBookingSlots(appointment.providerId, date)
      const label = slots.find(slot => slot.start_at === selected)?.label || ''
      const slot = resolveBookingSlot(fresh.slot_details || [], label, selected)
      await apiPost(`/api/v1/appointments/${encodeURIComponent(appointment.id)}/reschedule`, {
        start_at: slot.start_at, end_at: slot.end_at, reason: 'Patient requested reschedule',
      })
      onSaved()
    } catch (error) {
      setError(getApiErrorDetail(error) || t('reschedulingFailedYourExistingAppointment'))
    } finally { setSaving(false) }
  }

  return <dialog ref={dialog} onCancel={event => { if (saving) event.preventDefault(); else onClose() }}
    aria-labelledby="reschedule-title" className="qarevo-reschedule-dialog">
    <style>{`
      .qarevo-reschedule-dialog { margin: auto; width: min(520px, calc(100% - 24px)); max-height: 90dvh; overflow: auto; padding: clamp(20px, 4vw, 32px); border-radius: 24px; border: 1px solid var(--border); background: var(--surface); color: var(--ink); box-shadow: 0 24px 80px #0003; }
      .qarevo-reschedule-dialog::backdrop { background: #061b2abb; backdrop-filter: blur(4px); }
      .qarevo-reschedule-dialog label { display: grid; gap: 8px; font-weight: 600; margin-top: 20px; }
      .qarevo-reschedule-dialog select, .qarevo-reschedule-dialog button { min-height: 44px; padding: 10px 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface-subtle); color: var(--ink); }
    `}</style>
    <form onSubmit={save} noValidate aria-busy={saving || loading}>
      <h2 id="reschedule-title" className="text-2xl font-semibold tracking-tight">{t('rescheduleAppointment')}</h2>
      <p className="mt-2 text-muted">{appointment.physician}. {t('currentTimeStaysBooked')}</p>
      <label><span id="reschedule-date-label">{t('dateRequired')}</span>
        <select id="reschedule-date" aria-labelledby="reschedule-date-label" value={date} disabled={saving} onChange={event => { setDate(event.target.value); setSelected(''); setSlots([]); setError('') }}>
          <option value="">{t('selectADate')}</option>
          {dates.map(value => <option key={value} value={value}>{new Date(`${value}T12:00:00Z`).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' })}</option>)}
        </select>
      </label>
      <label><span id="reschedule-time-label">{t('timeRequired')}</span>
        <select id="reschedule-time" aria-labelledby="reschedule-time-label" value={selected} disabled={saving} onChange={event => { setSelected(event.target.value); setError('') }}>
          <option value="">{t('selectATime')}</option>
          {slots.map(slot => <option key={slot.start_at} value={slot.start_at}>{slot.label} · {slot.time_zone} · {slot.duration_minutes} min</option>)}
        </select>
      </label>
      {loading && <p role="status" className="mt-4">{t('loadingCurrentAvailability')}</p>}
      {error && <p role="alert" className="mt-4 text-[var(--danger)]">{error}</p>}
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="submit" disabled={saving} className="font-semibold">{saving ? t('savingAppointment') : t('confirmReschedule')}</button>
        <button type="button" disabled={saving} onClick={onClose}>{t('keepCurrentAppointment')}</button>
      </div>
    </form>
  </dialog>
}
