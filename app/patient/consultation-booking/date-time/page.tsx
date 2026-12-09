'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Suspense, useMemo, useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { T, Sh, Glass, PAGE_BG } from '@/lib/tokens'
import { bookingService, buildBookingQueryParams, buildDoctorDiscoveryHref, getBookingPhysician, readBookingProviderId } from '@/lib/booking'
import { useBookingPhysicianLabels } from '@/lib/use-booking-physician-labels'
import { declaredDoctorFundingOptions } from '@/lib/insurance-presentation'
import ActionLink from '@/components/ui/ActionLink'
import { ICONS } from '@/constants/icons'
import Ico from '@/components/ui/Ico'
import HoverBtn from '@/components/buttons/HoverBtn'
import { useBookingContext } from '@/contexts/BookingContext'
import { useSafetyScreenGate } from '@/components/patient/useSafetyScreenGate'
import { physicianPath } from '@/lib/physician-slug'
import { slotClock } from '@/lib/booking-slot'
import {
  getPatientDoctor,
  getPatientBookingAvailability,
  getPatientBookingSlots,
  type PatientDoctor,
  type PatientBookingSlot,
  type PatientBookingAvailabilityDay,
  type PatientBookingWorkingHours,
} from '@/lib/api'
import { intlLocale } from '@/lib/intl-locale'

/** Message key for the consultation type shown to the patient. */
function serviceKey(service: string | null) {
  switch (service) {
    case 'physical':
      return 'serviceInPerson'
    case 'follow-up':
      return 'serviceFollowUp'
    default:
      return 'serviceVideo'
  }
}

function formatDateKey(date: Date) {
  const year = date.getFullYear()
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatDateLabel(date: Date, locale = 'en', timeZone?: string) {
  return date.toLocaleDateString(intlLocale(locale), { month: 'short', day: 'numeric', year: 'numeric', timeZone })
}

const WEEKDAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']
/** API weekday codes (MONDAY…) as names in the active language. 7 January 2024 was a Sunday. */
function weekdayLabel(day: string, locale: string) {
  const index = WEEKDAYS.indexOf(day)
  return index < 0 ? day : new Date(Date.UTC(2024, 0, 7 + index)).toLocaleDateString(locale, { weekday: 'long', timeZone: 'UTC' })
}

function addDays(date: Date, days: number) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

/** 12-hour clock for English, 24-hour for German. */
function formatWorkingTime(value: string | null | undefined, notSet: string, twelveHour: boolean) {
  if (!value) return notSet
  const [hourValue, minuteValue = '00'] = value.split(':')
  const hour = Number(hourValue)
  if (!Number.isFinite(hour)) return value
  if (!twelveHour) return `${String(hour).padStart(2, '0')}:${minuteValue.padStart(2, '0')}`
  const suffix = hour >= 12 ? 'PM' : 'AM'
  const displayHour = hour % 12 || 12
  return `${displayHour}:${minuteValue.padStart(2, '0')} ${suffix}`
}


function groupSlots(slots: string[]) {
  const groups = [
    { label: 'morning', slots: [] as string[] },
    { label: 'afternoon', slots: [] as string[] },
    { label: 'evening', slots: [] as string[] },
  ]

  slots.forEach((slot) => {
    const [timePart, meridiem] = slot.split(' ')
    const [hourPart] = timePart.split(':')
    let hour = Number(hourPart)
    if (meridiem === 'PM' && hour !== 12) hour += 12
    if (meridiem === 'AM' && hour === 12) hour = 0

    if (hour < 12) groups[0].slots.push(slot)
    else if (hour < 17) groups[1].slots.push(slot)
    else groups[2].slots.push(slot)
  })

  return groups.filter((group) => group.slots.length > 0)
}

function profileServices(doctor: PatientDoctor | null) {
  // Use the new services field from the API, fall back to profile.services for compatibility
  const services = doctor?.services ?? doctor?.profile?.services
  if (!Array.isArray(services)) return []

  return services
    .map((service) => {
      if (!service || typeof service !== 'object') return null
      const item = service as Record<string, unknown>
      return {
        type: typeof item.type === 'string' ? item.type : '',
        duration: typeof item.duration === 'number' ? `${item.duration} min` : (typeof item.duration === 'string' ? item.duration : ''),
        price: typeof item.price === 'number' ? item.price : null,
      }
    })
    .filter((service): service is { type: string; duration: string; price: number | null } => Boolean(service))
}

function doctorToBookingFallback(doctor: PatientDoctor | null) {
  if (!doctor) return undefined
  return {
    id: doctor.id,
    name: doctor.name,
    specialty: doctor.specialty,
    hospital: doctor.hospital,
    imageUrl: doctor.imageUrl || '',
    consultationFee: doctor.consultationFee,
    experienceYears: doctor.experienceYears,
    rating: doctor.rating,
    languages: doctor.languages,
    insurance: doctor.insurance,
  }
}

function DateTimeSelectionPageContent() {
  const t = useTranslations('bookingDateTime'), german = useLocale().startsWith('de'), dateLocale = german ? 'de-DE' : 'en'
  const router = useRouter()
  const searchParams = useSearchParams()
  useSafetyScreenGate()
  const { bookingState, updateBookingState } = useBookingContext()

  const physicianId = readBookingProviderId(searchParams)
  const matchingDraft = bookingState.physicianId === physicianId
  const [remoteDoctor, setRemoteDoctor] = useState<PatientDoctor | null>(null)
  const [doctorLoadError, setDoctorLoadError] = useState('')
  const [doctorLoading, setDoctorLoading] = useState(true)
  const [doctorReload, setDoctorReload] = useState(0)
  const bookingFallback = useMemo(() => doctorToBookingFallback(remoteDoctor), [remoteDoctor])
  const physicianLabels = useBookingPhysicianLabels()
  const physicianData = useMemo(() => getBookingPhysician(searchParams, bookingFallback, physicianLabels), [searchParams, bookingFallback, physicianLabels])
  const service = bookingService(searchParams)
  const [selectedServiceType, setSelectedServiceType] = useState(service)
  const serviceDetail = useMemo(() => {
    const services = profileServices(remoteDoctor)
    return services.find((item) => item.type === selectedServiceType) ?? services[0]
  }, [remoteDoctor, selectedServiceType])
  const duration = serviceDetail?.duration ?? t('durationNotConfigured')
  const insurance = declaredDoctorFundingOptions(physicianData.insurance, t('notProvided'))
  const initialDateParam = searchParams.get('date') ?? (matchingDraft ? bookingState.date : undefined)
  const initialDate = useMemo(() => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(initialDateParam ?? '')) {
      const parsed = new Date(`${initialDateParam}T00:00:00`)
      if (!Number.isNaN(parsed.getTime())) {
        return parsed
      }
    }
    return new Date()
  }, [initialDateParam])

  const [selectedDate, setSelectedDate] = useState(initialDate)
  const [selectedSlot, setSelectedSlot] = useState(searchParams.get('slot') ?? (matchingDraft ? bookingState.slot : '') ?? '')
  const [showTimeSheet, setShowTimeSheet] = useState(false)
  const [dateValidationError, setDateValidationError] = useState('')
  const [availability, setAvailability] = useState<PatientBookingAvailabilityDay[]>([])
  const [workingHours, setWorkingHours] = useState<PatientBookingWorkingHours | null>(null)
  const [availableDays, setAvailableDays] = useState<string[]>([])
  const [availableSlots, setAvailableSlots] = useState<string[]>([])
  const [slotDetails, setSlotDetails] = useState<PatientBookingSlot[]>([])
  const selectedSlotDetail = slotDetails.find(item => item.label === selectedSlot)
  const clock = (label: string) => slotClock(slotDetails.find(item => item.label === label), label, dateLocale)
  const [loadingAvailability, setLoadingAvailability] = useState(false)
  const [loadingSlots, setLoadingSlots] = useState(false)
  const [availabilityError, setAvailabilityError] = useState('')
  const preservedParams = useMemo(() => {
    const next = buildBookingQueryParams(searchParams, physicianData, service)
    return next.toString()
  }, [searchParams, physicianData, service])

  const discoveryHref = buildDoctorDiscoveryHref(searchParams, selectedServiceType)
  const summaryHref = physicianData.id
    ? physicianPath(physicianData.id, physicianData.name, preservedParams || undefined)
    : discoveryHref
  const backDestination = searchParams.get('from') === 'find-doctor' ? discoveryHref : summaryHref

  const handleBack = () => {
    router.push(backDestination)
  }

  const selectedDateKey = formatDateKey(selectedDate)
  const quickShortcuts = [
    { label: t('today'), date: new Date() },
    { label: t('tomorrow'), date: addDays(new Date(), 1) },
    { label: t('nextWeek'), date: addDays(new Date(), 7) },
  ]

  const slotGroups = useMemo(() => groupSlots(availableSlots), [availableSlots])
  const firstAvailableDay = availability.find((day) => day.status === 'available')
  const selectedAvailability = availability.find((day) => day.date === selectedDateKey)

  const continueHref = useMemo(() => {
    const next = buildBookingQueryParams(searchParams, physicianData, selectedServiceType)
    next.set('date', formatDateKey(selectedDate))
    if (selectedSlot) next.set('slot', selectedSlot)
    if (selectedSlotDetail) { next.set('start_at', selectedSlotDetail.start_at); next.set('end_at', selectedSlotDetail.end_at) }
    else { next.delete('start_at'); next.delete('end_at') }
    return `/patient/consultation-booking/intake?${next.toString()}`
  }, [searchParams, physicianData, selectedDate, selectedSlot, selectedServiceType, selectedSlotDetail])

  useEffect(() => {
    const safe = buildBookingQueryParams(searchParams, null, null).toString()
    if (safe !== searchParams.toString()) router.replace(`/patient/consultation-booking/date-time${safe ? `?${safe}` : ''}`, {scroll: false})
  }, [router, searchParams])

  // Save booking state to context when selections change
  useEffect(() => {
    if (remoteDoctor && physicianData.id) {
      updateBookingState({
        physicianId: physicianData.id,
        physicianName: physicianData.name,
        service: selectedServiceType,
        date: formatDateKey(selectedDate),
        slot: selectedSlot,
        step: 'datetime',
      })
    }
  }, [remoteDoctor, physicianData.id, physicianData.name, selectedServiceType, selectedDate, selectedSlot, updateBookingState])

  useEffect(() => {
    if (!physicianData.id) return

    let cancelled = false
    const fetchData = async () => {
      setLoadingAvailability(true)
      try {
        const response = await getPatientBookingAvailability(physicianData.id)
        if (cancelled) return
        setAvailabilityError('')
        setAvailability(response.availability)
        setWorkingHours(response.working_hours ?? null)
        setAvailableDays(response.available_days ?? [])
      } catch (error) {
        console.error('Failed to load provider availability', error)
        if (!cancelled) {
          setAvailability([])
          setAvailableDays([])
          setAvailabilityError(t('scheduleLoadFailed'))
        }
      } finally {
        if (!cancelled) setLoadingAvailability(false)
      }
    }

    fetchData()

    return () => {
      cancelled = true
    }
  }, [physicianData.id, t])

  // Validate selected date against available days
  useEffect(() => {
    if (!selectedDateKey || availableDays.length === 0) {
      setDateValidationError('')
      return
    }

    const selectedDayOfWeek = selectedDate.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase()
    const isAvailable = availableDays.includes(selectedDayOfWeek)

    if (!isAvailable) {
      const nextAvailableDay = availableDays[0]
      const unavailable = t('notAvailableOn', { name: physicianData.name, date: formatDateLabel(selectedDate, dateLocale) })
      const errorMessage = nextAvailableDay
        ? `${unavailable} ${t('availableDays', { days: availableDays.map(day => weekdayLabel(day, dateLocale)).join(', ') })}`
        : `${unavailable} ${t('checkAvailability')}`

      setDateValidationError(errorMessage)
    } else {
      setDateValidationError('')
    }
  }, [selectedDateKey, availableDays, physicianData.name, selectedDate, t, dateLocale])

  useEffect(() => {
    if (!physicianData.id || !selectedDateKey) return

    let cancelled = false
    setLoadingSlots(true)
    setSlotDetails([])
    setAvailableSlots([])
    getPatientBookingSlots(physicianData.id, selectedDateKey)
      .then((response) => {
        if (cancelled) return
        setAvailableSlots(response.slots)
        setSlotDetails(response.slot_details ?? [])
        setAvailabilityError(response.schedule_ready === false ? t('calendarIncomplete') : '')
        setWorkingHours((current) => response.working_hours ?? current)
        setSelectedSlot((current) => response.slots.includes(current) ? current : response.slots[0] ?? '')
      })
      .catch((error) => {
        console.error('Failed to load provider slots', error)
        if (!cancelled) {
          setAvailableSlots([])
          setSlotDetails([])
          setAvailabilityError(t('slotsLoadFailed'))
          setSelectedSlot('')
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false)
      })

    return () => {
      cancelled = true
    }
  }, [physicianData.id, selectedDateKey, t])

  const endTime = selectedSlotDetail
    ? new Date(selectedSlotDetail.end_at).toLocaleTimeString(dateLocale, { hour: 'numeric', minute: '2-digit', timeZone: selectedSlotDetail.time_zone })
    : ''
  const displayDuration = selectedSlotDetail ? t('minutes', { minutes: selectedSlotDetail.duration_minutes }) : t('selectATime')
  const canContinue = Boolean(remoteDoctor?.id === physicianId && !doctorLoading && !loadingSlots && selectedSlotDetail && availableSlots.includes(selectedSlot))

  useEffect(() => {
    if (!physicianId) return

    let cancelled = false
    setDoctorLoading(true)
    setRemoteDoctor(null)
    setDoctorLoadError('')
    getPatientDoctor(physicianId)
      .then((doctor) => {
        if (cancelled) return
        if (doctor.id !== physicianId) throw new Error(t('clinicianUnconfirmed'))
        setRemoteDoctor(doctor)
        setDoctorLoadError('')
      })
      .catch((error) => {
        console.error('Failed to load selected doctor', error)
        if (!cancelled) {
          setRemoteDoctor(null)
          setDoctorLoadError(t('doctorUnconfirmed'))
        }
      })
      .finally(() => { if (!cancelled) setDoctorLoading(false) })

    return () => { cancelled = true }
  }, [physicianId, doctorReload, t])

  if (!physicianId || !remoteDoctor || doctorLoading) {
    const missing = !physicianId
    const failed = !missing && !doctorLoading && Boolean(doctorLoadError)
    return <main className='bg-surface-subtle px-4 py-8 sm:px-6'>
      <section className='mx-auto max-w-xl rounded-2xl border border-theme bg-surface p-6 sm:p-8' aria-labelledby='booking-doctor-title'>
        <h1 id='booking-doctor-title' className='text-xl font-bold text-ink'>{missing ? t('chooseDoctorTitle') : failed ? t('doctorUnavailableTitle') : t('checkingDoctorTitle')}</h1>
        <p className='mt-3 text-sm leading-relaxed text-muted' role={failed ? 'alert' : 'status'}>{missing ? t('chooseDoctorText') : failed ? doctorLoadError : t('loadingDoctor')}</p>
        <div className='mt-6 flex flex-wrap gap-3'>
          {failed && <button type='button' className='q-button q-button-primary' onClick={() => setDoctorReload(value => value + 1)}>{t('retryDoctorDetails')}</button>}
          <ActionLink href={discoveryHref} pendingLabel={t('openingSelection')} tone={missing ? 'primary' : 'secondary'}>{missing ? t('chooseDoctor') : t('chooseAnotherDoctor')}</ActionLink>
          <ActionLink href='/patient/dashboard'>{t('returnToDashboard')}</ActionLink>
        </div>
      </section>
    </main>
  }

  return (
    <main style={{ minHeight: '100vh', background: PAGE_BG }}>
      <div className='dt-page' style={{ maxWidth: '1440px', margin: '0 auto', padding: '24px 20px 40px' }}>
        <style>{`
          .dt-grid { display: grid; gap: 16px; grid-template-columns: 280px minmax(0, 1fr) 340px; align-items: start; }
          .dt-detail-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
          .dt-slot-grid { display: grid; gap: 8px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
          @media (max-width: 1120px) {
            .dt-grid { grid-template-columns: 1fr; }
            .dt-side { position: static !important; }
          }
          @media (max-width: 640px) {
            .dt-page { padding: 14px 12px 28px !important; }
            .dt-detail-grid, .dt-slot-grid { grid-template-columns: 1fr; }
          }
        `}</style>
        <button type='button' onClick={handleBack} style={{ minHeight: '42px', marginBottom: '12px', display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '0 14px', borderRadius: '12px', border: "1px solid var(--border)", background: "var(--surface-glass)", boxShadow: '0 10px 24px rgba(4,53,77,0.08)', color: T.navy, fontFamily: 'inherit', fontSize: '13px', fontWeight: 800, cursor: 'pointer' }}>
          <Ico p={ICONS.arrowBack} size={15} sw={2} color={T.navy} />
          {t('back')}
        </button>
        <div className='dt-grid'>
          <aside style={{ display: 'grid', gap: '12px' }}>
            <section style={{ ...Glass.nav, borderRadius: '20px', border: "1px solid var(--border)", padding: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <p style={{ margin: 0, fontSize: "13px", fontWeight: 700, color: T.slate2, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{t('bookingProgress')}</p>
                <p style={{ margin: 0, fontSize: '13px', fontWeight: 700, color: T.link }}>60%</p>
              </div>
              <div style={{ width: '100%', height: '6px', borderRadius: '999px', background: "var(--surface-hover)", marginBottom: '12px', overflow: 'hidden' }}>
                <div style={{ width: '60%', height: '100%', background: 'linear-gradient(90deg, #20B5DF 0%, var(--primary-end) 100%)', borderRadius: '999px', transition: 'width 0.3s ease' }} />
              </div>
              <div style={{ display: 'grid', gap: '8px' }}>
                {[t('stepDoctor'), t('consultationType'), t('stepDateTime'), t('stepReview'), t('stepConfirmation')].map((step, index) => {
                  const completed = index < 2
                  const active = index === 2
                  return (
                    <div key={step} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '12px', background: active ? 'rgba(32,181,223,0.08)' : completed ? 'rgba(15,158,119,0.08)' : "var(--surface-glass)", border: `1px solid ${active ? 'rgba(32,181,223,0.16)' : completed ? 'rgba(15,158,119,0.16)' : "var(--border)"}` }}>
                      <span style={{ width: '20px', height: '20px', borderRadius: '50%', display: 'grid', placeItems: 'center', background: completed ? T.greenLight : active ? T.blueLight : "var(--surface-glass)", color: completed ? T.green : active ? T.link : T.slate2, fontSize: "13px", fontWeight: 700 }}>
                        {completed ? <Ico p={ICONS.check} size={10} sw={2.2} color={T.green} /> : index + 1}
                      </span>
                      <span style={{ fontSize: "13px", color: active ? T.navy : T.slate, fontWeight: active ? 700 : 600 }}>{step}</span>
                    </div>
                  )
                })}
              </div>
            </section>

            <section style={{ ...Glass.pill, borderRadius: '20px', border: "1px solid var(--border)", padding: '18px' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 9px', borderRadius: '999px', background: 'rgba(32,181,223,0.1)', color: T.link, fontSize: "13px", fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: '10px' }}>
                <Ico p={ICONS.lock} size={11} sw={2.2} color={T.blue} />
                {t('protectedScheduling')}
              </div>
              <h2 style={{ margin: '0 0 8px', fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '18px', fontWeight: 800, color: T.navy, letterSpacing: '-0.02em' }}>{physicianData.name}</h2>
              {doctorLoadError && (
                <div style={{ marginBottom: '10px', borderRadius: '12px', border: '1px solid rgba(220,38,38,0.2)', background: 'rgba(254,242,242,0.9)', color: '#B91C1C', padding: '10px 11px', fontSize: "13px", fontWeight: 700, lineHeight: 1.5 }}>
                  {doctorLoadError}
                </div>
              )}
              <p style={{ margin: '0 0 8px', fontSize: '13px', color: T.slate, lineHeight: 1.6 }}>{physicianData.specialty} · {physicianData.hospital}</p>
              <div style={{ display: 'grid', gap: '7px', fontSize: "13px", color: T.slate2 }}>
	                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}><span>{t('consultation')}</span><strong style={{ color: T.navy }}>{t(serviceKey(selectedServiceType))}</strong></div>
	                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}><span>{t('duration')}</span><strong style={{ color: T.navy }}>{displayDuration}</strong></div>
	                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}><span>{t('workingHours')}</span><strong style={{ color: T.navy }}>{formatWorkingTime(workingHours?.start, t('notSet'), !german)} - {formatWorkingTime(workingHours?.end, t('notSet'), !german)}</strong></div>
	                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}><span>{t('days')}</span><strong style={{ color: T.navy }}>{availableDays.length ? availableDays.map(day => weekdayLabel(day, dateLocale)).join(', ') : t('notConfigured')}</strong></div>
	                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}><span>{t('fee')}</span><strong style={{ color: T.navy }}>{t('pricingPending')}</strong></div>
	                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}><span>{t('insurance')}</span><strong style={{ color: T.green }}>{insurance}</strong></div>
              </div>
            </section>
          </aside>

          <section style={{ display: 'grid', gap: '14px' }}>
            <header style={{ background: "var(--surface-glass)", borderRadius: '24px', border: "1px solid var(--border)", boxShadow: Sh.float, padding: '22px 24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
                <div>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 10px', borderRadius: '999px', background: 'rgba(32,181,223,0.1)', color: T.link, fontSize: "13px", fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: '8px' }}>
                    <Ico p={ICONS.calendar} size={11} sw={2.2} color={T.blue} />
                    {t('premiumScheduling')}
                  </div>
                  <h1 style={{ margin: '0 0 8px', fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '28px', fontWeight: 800, color: T.navy, letterSpacing: '-0.03em' }}>{t('chooseYourAppointment')}</h1>
                  <p style={{ margin: 0, fontSize: '14px', color: T.slate, lineHeight: 1.7, maxWidth: '760px' }}>{t('selectYourPreferredConsultationDate')}</p>
                </div>
                <button type='button' onClick={handleBack} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', border: 'none', background: 'transparent', color: T.link, fontFamily: 'inherit', fontSize: '13px', fontWeight: 700, cursor: 'pointer', padding: 0 }}>
                  <Ico p={ICONS.arrowBack} size={14} sw={1.8} color={T.blue} />
                  {t('backToConsultationOptions')}
                </button>
              </div>
            </header>

            <section style={{ background: "var(--surface-glass)", borderRadius: '24px', border: "1px solid var(--border)", boxShadow: Sh.card, padding: '18px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
                <button
	                  type='button'
	                  onClick={() => {
	                    const firstAvailable = firstAvailableDay?.date
	                    if (firstAvailable) {
	                      setSelectedDate(new Date(`${firstAvailable}T00:00:00`))
	                    }
	                  }}
	                  disabled={!firstAvailableDay}
	                  style={{ borderRadius: '999px', border: '1px solid rgba(32,181,223,0.34)', background: 'linear-gradient(135deg, rgba(32,181,223,0.12) 0%, rgba(52,140,234,0.12) 100%)', color: T.link, fontSize: '14px', fontWeight: 700, padding: '12px 16px', cursor: firstAvailableDay ? 'pointer' : 'not-allowed', opacity: firstAvailableDay ? 1 : 0.5, display: 'flex', alignItems: 'center', gap: '6px', minHeight: '44px' }}
                >
                  <Ico p={ICONS.check} size={12} sw={2.2} color={T.blue} />
                  {t('firstAvailable')}
                </button>
	                {quickShortcuts.map((shortcut) => {
	                  const active = selectedDateKey === formatDateKey(shortcut.date)
	                  const available = availability.some((day) => day.date === formatDateKey(shortcut.date) && day.status === 'available')
	                  return (
	                    <button
	                      key={shortcut.label}
	                      type='button'
	                      disabled={!available}
	                      onClick={() => setSelectedDate(shortcut.date)}
	                      style={{ borderRadius: '999px', border: active ? '1px solid rgba(32,181,223,0.34)' : "1px solid var(--border)", background: active ? 'rgba(32,181,223,0.1)' : "var(--surface-glass)", color: active ? T.link : T.slate, fontSize: '14px', fontWeight: 700, padding: '12px 16px', cursor: available ? 'pointer' : 'not-allowed', opacity: available ? 1 : 0.5, minHeight: '44px' }}
                    >
                      {shortcut.label}
                    </button>
                  )
                })}
              </div>

              <div style={{ display: 'grid', gap: '12px' }}>
                <div>
                  <p style={{ margin: '0 0 4px', fontSize: "13px", fontWeight: 700, color: T.slate2, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{t('consultationType')}</p>
                  <h2 style={{ margin: 0, fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '20px', fontWeight: 800, color: T.navy, letterSpacing: '-0.03em' }}>{t('chooseConsultationType')}</h2>
                </div>

                <div style={{ display: 'flex', gap: '12px', marginBottom: '16px' }}>
                  {profileServices(remoteDoctor).map((svc) => (
                    <button
                      key={svc.type}
                      type='button'
                      onClick={() => setSelectedServiceType(svc.type)}
                      style={{
                        flex: 1,
                        minHeight: '52px',
                        borderRadius: '12px',
                        border: selectedServiceType === svc.type ? '2px solid rgba(32,181,223,0.5)' : "1px solid var(--border)",
                        background: selectedServiceType === svc.type ? 'rgba(32,181,223,0.08)' : "var(--surface-glass)",
                        color: selectedServiceType === svc.type ? T.link : T.navy,
                        fontSize: '14px',
                        fontWeight: selectedServiceType === svc.type ? 700 : 500,
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px',
                        transition: 'all 0.16s ease',
                      }}
                    >
                      <span style={{ textTransform: 'capitalize' }}>{svc.type}</span>
                      <span style={{ fontSize: "13px", color: T.slate2 }}>{svc.duration} · {t('pricingPending')}</span>
                    </button>
                  ))}
                </div>

                <div>
                  <label htmlFor='booking-appointment-date' style={{ display: 'block', margin: '0 0 4px', fontSize: "13px", fontWeight: 700, color: T.slate2, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{t('appointmentDate')}</label>
                  <h2 style={{ margin: 0, fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '20px', fontWeight: 800, color: T.navy, letterSpacing: '-0.03em' }}>{t('chooseYourPreferredAppointmentDate')}</h2>
                </div>

                <input
                  id='booking-appointment-date'
                  type='date'
                  value={formatDateKey(selectedDate)}
                  onChange={(event) => {
                    const newDate = new Date(event.target.value)
                    if (!isNaN(newDate.getTime())) {
                      setSelectedDate(newDate)
                      setDateValidationError('')
                    }
                  }}
                  min={new Date().toISOString().split('T')[0]}
                  style={{
                    width: '100%',
                    borderRadius: '12px',
                    border: dateValidationError ? '1.5px solid rgba(220,38,38,0.4)' : "1px solid var(--border)",
                    padding: '16px',
                    fontSize: '16px',
                    fontWeight: 600,
                    color: T.navy,
                    background: "var(--surface-glass)",
                    outline: 'none',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    minHeight: '48px',
                  }}
                />
                {dateValidationError && (
                  <div style={{ borderRadius: '12px', border: '1px solid rgba(220,38,38,0.22)', background: 'rgba(254,242,242,0.9)', color: '#B91C1C', padding: '11px 12px', fontSize: '13px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Ico p={ICONS.info} size={14} color="#B91C1C" />
                    {dateValidationError}
                  </div>
                )}
                {availabilityError && (
                  <div style={{ borderRadius: '12px', border: '1px solid rgba(220,38,38,0.22)', background: 'rgba(254,242,242,0.9)', color: '#B91C1C', padding: '11px 12px', fontSize: '13px', fontWeight: 600 }}>
                    {availabilityError}
                  </div>
                )}
                {selectedAvailability && selectedAvailability.status !== 'available' && !dateValidationError && (
                  <div style={{ borderRadius: '12px', border: '1px solid rgba(217,119,6,0.22)', background: 'rgba(255,251,235,0.9)', color: T.amber, padding: '11px 12px', fontSize: '13px', fontWeight: 600 }}>
                    {t('noOpenSlotOn', { date: formatDateLabel(selectedDate, dateLocale) })}
                  </div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', paddingTop: '2px' }}>
                  {[
                    [t('selectedDate'), T.blue],
                    [t('today'), T.green],
                  ].map(([label, color]) => (
                    <div key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: "13px", color: T.slate, fontWeight: 600 }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: color }} />
                      {label}
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section style={{ background: "var(--surface-glass)", borderRadius: '24px', border: "1px solid var(--border)", boxShadow: Sh.card, padding: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
                <div>
                  <p style={{ margin: '0 0 4px', fontSize: "13px", fontWeight: 700, color: T.slate2, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{t('timeSlots')}</p>
                  <h2 style={{ margin: 0, fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '20px', fontWeight: 800, color: T.navy, letterSpacing: '-0.03em' }}>{t('chooseAPremiumAppointmentWindow')}</h2>
                </div>
	                <div style={{ padding: '8px 12px', borderRadius: '999px', background: 'rgba(165,224,218,0.24)', color: T.teal, fontSize: "13px", fontWeight: 700 }}>{t('timezoneLabel', { zone: workingHours?.timezone ?? t('doctorTimezone') })}</div>
              </div>

              {/* Mobile bottom sheet trigger */}
	              <button
	                type='button'
	                onClick={() => setShowTimeSheet(true)}
	                disabled={!availableSlots.length}
	                style={{
                  width: '100%',
                  borderRadius: '14px',
                  border: '1px solid rgba(32,181,223,0.34)',
                  background: 'linear-gradient(135deg, rgba(32,181,223,0.12) 0%, rgba(52,140,234,0.12) 100%)',
                  color: T.link,
                  padding: '16px',
                  fontSize: '16px',
                  fontWeight: 700,
	                  cursor: availableSlots.length ? 'pointer' : 'not-allowed',
	                  opacity: availableSlots.length ? 1 : 0.55,
                  minHeight: '48px',
                  marginBottom: '12px',
                }}
              >
	                {t('selectTimeSlotValue', { slot: selectedSlot ? clock(selectedSlot) : t('noSlots') })}
	              </button>

	              <div style={{ display: 'grid', gap: '12px' }}>
	                {(loadingAvailability || loadingSlots) ? (
	                  <div style={{ borderRadius: '14px', border: "1px solid var(--border)", background: "var(--surface-subtle)", padding: '16px', color: T.slate, fontSize: '13px', fontWeight: 600 }}>
	                    {t('loadingRealDoctorSlots')}
	                  </div>
	                ) : slotGroups.length === 0 ? (
	                  <div style={{ borderRadius: '14px', border: "1px solid var(--border)", background: "var(--surface-subtle)", padding: '16px', color: T.slate, fontSize: '13px', lineHeight: 1.6 }}>
                    {t('noAppointmentSlotsAreOpen')}
	                  </div>
	                ) : slotGroups.map((group) => (
	                  <div key={group.label}>
	                    <p style={{ margin: '0 0 8px', fontSize: "13px", fontWeight: 700, color: T.slate2, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{t(`daypart.${group.label}`)}</p>
	                    <div className='dt-slot-grid'>
	                      {group.slots.map((slot) => {
	                        const disabled = !availableSlots.includes(slot)
                        const active = selectedSlot === slot
                        return (
                          <button
                            key={slot}
                            type='button'
                            disabled={disabled}
                            onClick={() => setSelectedSlot(slot)}
                            style={{ textAlign: 'left', borderRadius: '14px', border: active ? '1px solid rgba(32,181,223,0.34)' : "1px solid var(--border)", background: active ? 'linear-gradient(135deg, rgba(232,248,252,0.95) 0%, rgba(255,255,255,0.95) 100%)' : disabled ? "var(--surface-subtle)" : "var(--surface-glass)", color: disabled ? T.slate2 : T.navy, padding: '14px 16px', cursor: disabled ? 'not-allowed' : 'pointer', boxShadow: active ? Sh.glow : 'none', transition: 'transform 0.16s ease, box-shadow 0.16s ease', minHeight: '48px', fontSize: '16px' }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                              <span style={{ fontSize: '13px', fontWeight: 700 }}>{clock(slot)}</span>
                              {active ? <span style={{ padding: '4px 7px', borderRadius: '999px', background: T.blueLight, color: T.link, fontSize: "13px", fontWeight: 700 }}>{t('selected')}</span> : disabled ? <span style={{ fontSize: "13px", fontWeight: 700, color: T.slate2 }}>{t('booked')}</span> : <span style={{ fontSize: "13px", fontWeight: 700, color: T.green }}>{t('available')}</span>}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Mobile Bottom Sheet */}
            {showTimeSheet && (
              <div
                style={{
                  position: 'fixed',
                  inset: 0,
                  zIndex: 1000,
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'center',
                  backgroundColor: 'rgba(0,0,0,0.5)',
                  animation: 'fadeIn 0.2s ease',
                }}
                onClick={() => setShowTimeSheet(false)}
              >
                <div
                  style={{
                    width: '100%',
                    maxWidth: '600px',
                    backgroundColor: "var(--surface-glass)",
                    borderRadius: '24px 24px 0 0',
                    padding: '20px',
                    maxHeight: '80vh',
                    overflowY: 'auto',
                    animation: 'slideUp 0.3s ease',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                    <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: T.navy }}>{t('selectTimeSlot')}</h3>
                    <button
                      type='button'
                      onClick={() => setShowTimeSheet(false)}
                      style={{ border: 'none', background: 'transparent', fontSize: '24px', cursor: 'pointer', color: T.slate, padding: '8px' }}
                    >
                      ×
                    </button>
                  </div>
                  <div style={{ display: 'grid', gap: '12px' }}>
	                    {slotGroups.map((group) => (
	                      <div key={group.label}>
	                        <p style={{ margin: '0 0 8px', fontSize: "13px", fontWeight: 700, color: T.slate2, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{t(`daypart.${group.label}`)}</p>
	                        <div className='dt-slot-grid'>
	                          {group.slots.map((slot) => {
	                            const disabled = !availableSlots.includes(slot)
                            const active = selectedSlot === slot
                            return (
                              <button
                                key={slot}
                                type='button'
                                disabled={disabled}
                                onClick={() => {
                                  setSelectedSlot(slot)
                                  setShowTimeSheet(false)
                                }}
                                style={{ textAlign: 'left', borderRadius: '14px', border: active ? '1px solid rgba(32,181,223,0.34)' : "1px solid var(--border)", background: active ? 'linear-gradient(135deg, rgba(232,248,252,0.95) 0%, rgba(255,255,255,0.95) 100%)' : disabled ? "var(--surface-subtle)" : "var(--surface-glass)", color: disabled ? T.slate2 : T.navy, padding: '16px', cursor: disabled ? 'not-allowed' : 'pointer', boxShadow: active ? Sh.glow : 'none', minHeight: '52px', fontSize: '16px' }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                                  <span style={{ fontSize: '15px', fontWeight: 700 }}>{clock(slot)}</span>
                                  {active ? <span style={{ padding: '6px 10px', borderRadius: '999px', background: T.blueLight, color: T.link, fontSize: "13px", fontWeight: 700 }}>{t('selected')}</span> : disabled ? <span style={{ fontSize: "13px", fontWeight: 700, color: T.slate2 }}>{t('booked')}</span> : <span style={{ fontSize: "13px", fontWeight: 700, color: T.green }}>{t('available')}</span>}
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <style jsx>{`
              @keyframes fadeIn {
                from { opacity: 0; }
                to { opacity: 1; }
              }
              @keyframes slideUp {
                from { transform: translateY(100%); }
                to { transform: translateY(0); }
              }
            `}</style>

            <section style={{ background: "var(--surface-glass)", borderRadius: '24px', border: "1px solid var(--border)", boxShadow: Sh.card, padding: '18px' }}>
              <div style={{ display: 'grid', gap: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <div>
                    <p style={{ margin: '0 0 4px', fontSize: "13px", fontWeight: 700, color: T.slate2, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{t('appointmentDetails')}</p>
                    <h2 style={{ margin: 0, fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '20px', fontWeight: 800, color: T.navy, letterSpacing: '-0.03em' }}>{t('everythingNeededForASmooth')}</h2>
                  </div>
                  <div style={{ padding: '8px 12px', borderRadius: '999px', background: 'rgba(32,181,223,0.08)', color: T.link, fontSize: "13px", fontWeight: 700 }}>{t('clinicianCalendarTimezone')}</div>
                </div>

	                <div className='dt-detail-grid'>
                  {[
                    [t('consultationType'), t(serviceKey(selectedServiceType))],
                    [t('appointmentDuration'), duration],
                    [t('estimatedEnd'), endTime],
                    [t('consultationFee'), t('pricingPending')],
                    [t('billingOptions'), insurance],
                    [t('cancellationTerms'), t('cancellationNotConfigured')],
                  ].map(([label, value]) => (
                    <div key={label} style={{ padding: '12px 13px', borderRadius: '14px', background: "var(--surface-subtle)", border: "1px solid var(--border)" }}>
                      <p style={{ margin: '0 0 4px', fontSize: "13px", fontWeight: 700, color: T.slate2, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{label}</p>
                      <p style={{ margin: 0, fontSize: '13px', fontWeight: 700, color: T.navy }}>{value}</p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section style={{ background: "var(--surface-glass)", borderRadius: '24px', border: "1px solid var(--border)", boxShadow: Sh.card, padding: '18px' }}>
              <div style={{ display: 'grid', gap: '10px' }}>
                <div>
                  <p style={{ margin: '0 0 4px', fontSize: "13px", fontWeight: 700, color: T.slate2, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{t('preparationTips')}</p>
                  <h2 style={{ margin: 0, fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '20px', fontWeight: 800, color: T.navy, letterSpacing: '-0.03em' }}>{t('aCalmReadyExperience')}</h2>
                </div>
                <div style={{ display: 'grid', gap: '8px' }}>
                  {[t('tipDocuments'), t('tipInternet'), t('tipEarly'), t('tipQuiet'), t('tipPrescriptions')].map((tip) => (
                    <div key={tip} style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', padding: '10px 12px', borderRadius: '12px', background: "var(--surface-subtle)", border: "1px solid var(--border)" }}>
                      <Ico p={ICONS.check} size={12} sw={2.4} color={T.green} />
                      <span style={{ fontSize: '13px', color: T.slate, lineHeight: 1.6 }}>{tip}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </section>

	          <aside className='dt-side' style={{ position: 'sticky', top: '18px', display: 'grid', gap: '12px' }}>
            <section style={{ background: "var(--surface-glass)", borderRadius: '22px', border: "1px solid var(--border)", boxShadow: Sh.float, padding: '18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                <div style={{ width: '50px', height: '50px', borderRadius: '14px', overflow: 'hidden', background: 'linear-gradient(135deg, rgba(32,181,223,0.22), rgba(52,140,234,0.3))', display: 'grid', placeItems: 'center' }}>
                  {physicianData.imageUrl ? (
                    <img src={physicianData.imageUrl} alt={physicianData.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <Ico p={ICONS.steth} size={22} sw={1.5} color={T.navy} />
                  )}
                </div>
                <div>
                  <p style={{ margin: '0 0 4px', fontSize: "13px", fontWeight: 700, color: T.slate2, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{t('bookingSummary')}</p>
                  <h3 style={{ margin: 0, fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '16px', fontWeight: 800, color: T.navy }}>{physicianData.name}</h3>
                </div>
              </div>

              <div style={{ display: 'grid', gap: '8px', marginBottom: '12px' }}>
                {[
                  [t('consultation'), t(serviceKey(service))],
                  [t('selectedDate'), formatDateLabel(selectedDate, dateLocale)],
                  [t('selectedTime'), selectedSlot ? clock(selectedSlot) : t('notSelected')],
                  [t('duration'), displayDuration],
                  [t('fee'), t('pricingPending')],
                  [t('insurance'), insurance],
                  [t('estimatedTotal'), t('pricingPending')],
                ].map(([label, value]) => (
                  <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '8px 10px', borderRadius: '12px', background: "var(--surface-hover)", border: "1px solid var(--border)" }}>
                    <span style={{ fontSize: "13px", color: T.slate2 }}>{label}</span>
                    <span style={{ fontSize: "13px", color: T.navy, fontWeight: 700, textAlign: 'right' }}>{value}</span>
                  </div>
                ))}
              </div>

              {!canContinue && <p className='field-error' role='status'>{t('selectAnAvailableAppointmentTime')}</p>}
	              <HoverBtn
	                onClick={() => {
	                  if (canContinue) router.push(continueHref)
	                }}
	                base={{
                  width: '100%',
                  minHeight: '46px',
                  borderRadius: '13px',
                  border: 'none',
	                  background: canContinue ? `linear-gradient(135deg, ${T.blue} 0%, var(--primary-end) 100%)` : "var(--surface-hover)",
                  color: canContinue ? '#fff' : T.slate,
                  fontFamily: 'inherit',
                  fontSize: '14px',
                  fontWeight: 700,
                  letterSpacing: '-0.015em',
	                  cursor: canContinue ? 'pointer' : 'not-allowed',
	                  opacity: canContinue ? 1 : 0.65,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  boxShadow: '0 4px 14px rgba(32,181,223,0.28)',
                }}
                on={{ transform: 'translateY(-1px)', boxShadow: '0 8px 18px rgba(32,181,223,0.28)' }}
              >
                {t('continue')}
                <Ico p={ICONS.arrowFwd} size={14} sw={2.2} />
              </HoverBtn>

              <button type='button' onClick={handleBack} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '100%', marginTop: '10px', border: 'none', background: 'transparent', color: T.slate2, fontFamily: 'inherit', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                <Ico p={ICONS.arrowSm} size={13} sw={2} style={{ transform: 'rotate(180deg)' }} />
                {t('back')}
              </button>
            </section>

            <section style={{ background: "var(--surface-glass)", borderRadius: '20px', border: "1px solid var(--border)", boxShadow: Sh.card, padding: '16px' }}>
              <div style={{ display: 'grid', gap: '8px' }}>
                {[t('trustSelection'), t('trustCalendar'), t('trustReview'), t('trustAccount')].map((item) => (
                  <div key={item} style={{ display: 'flex', alignItems: 'center', gap: '8px', color: T.slate, fontSize: "13px", fontWeight: 600 }}>
                    <Ico p={ICONS.shield} size={12} sw={1.8} color={T.green} />
                    {item}
                  </div>
                ))}
              </div>
            </section>
          </aside>
        </div>
      </div>
    </main>
  )
}

function DateTimeSelectionPageFallback() {
  const t = useTranslations('bookingDateTime')
  return (
    <main style={{ minHeight: '100vh', background: PAGE_BG }}>
      <div style={{ maxWidth: '1440px', margin: '0 auto', padding: '24px 20px 40px' }}>
        <div style={{ background: "var(--surface-glass)", borderRadius: '24px', border: "1px solid var(--border)", boxShadow: Sh.float, padding: '24px' }}>
          <p style={{ margin: '0 0 8px', fontSize: "13px", fontWeight: 700, color: T.slate2, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{t('loadingSchedulingOptions')}</p>
          <h1 style={{ margin: '0 0 8px', fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '24px', fontWeight: 800, color: T.navy, letterSpacing: '-0.03em' }}>{t('preparingYourAppointmentSlots')}</h1>
          <p style={{ margin: 0, fontSize: '14px', color: T.slate, lineHeight: 1.7 }}>{t('weAreLoadingTheNext')}</p>
        </div>
      </div>
    </main>
  )
}

export default function DateTimeSelectionPage() {
  return (
    <Suspense fallback={<DateTimeSelectionPageFallback />}>
      <DateTimeSelectionPageContent />
    </Suspense>
  )
}
