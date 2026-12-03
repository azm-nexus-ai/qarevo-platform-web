'use client'
import AccountSecurity from '@/components/security/AccountSecurity'

import { useEffect, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { T, Sh } from '@/lib/tokens'
import { ICONS } from '@/constants/icons'
import Ico from '@/components/ui/Ico'
import {
  clearPortalSession,
  getDoctorSettings,
  isAuthError,
  readSessionMarker,
  updateDoctorSettings,
  type DoctorSettingsResponse,
  type DoctorSettingsUpdate,
} from '@/lib/api'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export default function DoctorSettingsPage() {
  const t = useTranslations('doctorSettings')
  const fieldId = useId()
  const router = useRouter()
  const [settingsData, setSettingsData] = useState<DoctorSettingsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!readSessionMarker()) {
      clearPortalSession()
      router.replace('/auth/doctor/login')
      return
    }

    let cancelled = false

    const fetchSettings = async () => {
      try {
        const data = await getDoctorSettings()
        if (!cancelled) {
          setSettingsData(data)
          setError(null)
        }
      } catch (err) {
        if (isAuthError(err)) {
          clearPortalSession()
          router.replace('/auth/doctor/login')
          return
        }
        console.error(t('loadFailedTech'), err)
        if (!cancelled) setError(t('loadFailed'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchSettings()

    return () => {
      cancelled = true
    }
  }, [router, t])

  const updateDraft = <K extends keyof DoctorSettingsResponse>(key: K, value: DoctorSettingsResponse[K]) => {
    setSettingsData((current) => current ? { ...current, [key]: value } : current)
    setMessage(null)
    setError(null)
  }

  const saveSettings = async (payload: DoctorSettingsUpdate, successMessage: string) => {
    setSaving(true)
    try {
      const saved = await updateDoctorSettings(payload)
      setSettingsData(saved)
      setMessage(successMessage)
      setError(null)
    } catch (err) {
      if (isAuthError(err)) {
        clearPortalSession()
        router.replace('/auth/doctor/login')
        return
      }
      console.error(t('saveFailedTech'), err)
      setError(t('saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const toggleDay = (day: string) => {
    if (!settingsData) return
    const selected = settingsData.available_days.includes(day)
    const nextDays = selected
      ? settingsData.available_days.filter((item) => item !== day)
      : [...settingsData.available_days, day]
    updateDraft('available_days', WEEK_DAYS.filter((item) => nextDays.includes(item)))
  }


  if (loading) {
    return (
      <LoadingSkeleton label={t('loading')} variant='detail' />
    )
  }

  if (error && !settingsData) {
    return <div style={{ background: "var(--surface-glass)", border: '1px solid rgba(220,38,38,0.18)', borderRadius: '16px', padding: '24px', color: T.red }}>{error}</div>
  }

  if (!settingsData) return null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div>
        <h1 style={{ margin: 0, fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '24px', fontWeight: 800, letterSpacing: '-0.03em', color: T.navy }}>{t('title')}</h1>
        <p style={{ margin: '4px 0 0', fontSize: '14px', color: T.slate2 }}>{t('intro')}</p>
        {message && <p style={{ margin: '8px 0 0', fontSize: '13px', fontWeight: 600, color: T.green }}>{message}</p>}
        {error && <p style={{ margin: '8px 0 0', fontSize: '13px', fontWeight: 600, color: T.red }}>{error}</p>}
      </div>

      {/* Settings Sections */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 400px), 1fr))', gap: '20px' }}>
        {/* Account Settings */}
        <div style={{
          background: "var(--surface-glass)",
          backdropFilter: 'blur(22px) saturate(175%)',
          WebkitBackdropFilter: 'blur(22px) saturate(175%)',
          borderRadius: '20px',
          border: "1px solid var(--border)",
          boxShadow: Sh.card,
          padding: '24px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: 'rgba(32,181,223,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Ico p={ICONS.user} size={20} sw={1.5} color={T.blue} />
            </div>
            <h3 style={{ margin: 0, fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '16px', fontWeight: 700, letterSpacing: '-0.02em', color: T.navy }}>{t('account')}</h3>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label htmlFor={`${fieldId}-email`} style={{ display: 'block', fontSize: "13px", fontWeight: 600, color: T.slate2, marginBottom: '6px' }}>{t('email')}</label>
              <input
                id={`${fieldId}-email`}
                type="email"
                autoComplete="email"
                value={settingsData.email || ''}
                onChange={(event) => updateDraft('email', event.target.value)}
                style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: "1px solid var(--border)", background: "var(--surface-glass)", fontSize: '13px', color: T.navy, outline: 'none' }}
              />
            </div>
            <div>
              <label htmlFor={`${fieldId}-phone`} style={{ display: 'block', fontSize: "13px", fontWeight: 600, color: T.slate2, marginBottom: '6px' }}>{t('phone')}</label>
              <input
                id={`${fieldId}-phone`}
                type="tel"
                autoComplete="tel"
                value={settingsData.phone || ''}
                onChange={(event) => updateDraft('phone', event.target.value)}
                style={{ width: '100%', padding: '10px 14px', borderRadius: '10px', border: "1px solid var(--border)", background: "var(--surface-glass)", fontSize: '13px', color: T.navy, outline: 'none' }}
              />
            </div>
            <button
              disabled={saving}
              onClick={() => saveSettings({ email: settingsData.email || '', phone: settingsData.phone || '' }, t('accountUpdated'))}
              style={{ padding: '12px 20px', borderRadius: '10px', border: 'none', background: `linear-gradient(135deg, ${T.blue} 0%, var(--primary-end) 100%)`, color: '#fff', fontSize: '13px', fontWeight: 700, cursor: saving ? 'wait' : 'pointer', marginTop: '8px', opacity: saving ? 0.7 : 1 }}
            >
              {saving ? t('saving') : t('updateAccount')}
            </button>
          </div>
        </div>

        {/* Notification Settings */}
        <div style={{
          background: "var(--surface-glass)",
          backdropFilter: 'blur(22px) saturate(175%)',
          WebkitBackdropFilter: 'blur(22px) saturate(175%)',
          borderRadius: '20px',
          border: "1px solid var(--border)",
          boxShadow: Sh.card,
          padding: '24px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: 'rgba(217,119,6,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Ico p={ICONS.info} size={20} sw={1.5} color={T.amber} />
            </div>
            <h3 style={{ margin: 0, fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '16px', fontWeight: 700, letterSpacing: '-0.02em', color: T.navy }}>{t('notifications')}</h3>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {[
                { key: 'email_notifications' as const, label: t('notifEmail'), checked: settingsData.email_notifications },
                { key: 'sms_notifications' as const, label: t('notifSms'), checked: settingsData.sms_notifications },
                { key: 'push_notifications' as const, label: t('notifPush'), checked: settingsData.push_notifications },
                { key: 'weekly_reports' as const, label: t('notifWeekly'), checked: settingsData.weekly_reports },
              ].map((item, index) => (
                <div key={index} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '13px', color: T.navy }}>{item.label}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={item.checked}
                  onClick={() => updateDraft(item.key, !item.checked)}
                  style={{ width: '44px', height: '24px', borderRadius: '12px', border: 'none', background: item.checked ? T.green : "var(--surface-hover)", position: 'relative', cursor: 'pointer', transition: 'all 0.15s' }}
                  aria-label={item.label}
                >
                  <span aria-hidden="true" style={{ display: 'block', width: '20px', height: '20px', borderRadius: '50%', background: "var(--surface)", position: 'absolute', top: '2px', left: item.checked ? '22px' : '2px', transition: 'all 0.15s', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }} />
                </button>
              </div>
            ))}
            <button
              disabled={saving}
              onClick={() => saveSettings({
                email_notifications: settingsData.email_notifications,
                sms_notifications: settingsData.sms_notifications,
                push_notifications: settingsData.push_notifications,
                weekly_reports: settingsData.weekly_reports,
              }, t('notificationsUpdated'))}
              style={{ padding: '12px 20px', borderRadius: '10px', border: 'none', background: `linear-gradient(135deg, ${T.blue} 0%, var(--primary-end) 100%)`, color: '#fff', fontSize: '13px', fontWeight: 700, cursor: saving ? 'wait' : 'pointer', marginTop: '8px', opacity: saving ? 0.7 : 1 }}
            >
              {saving ? t('saving') : t('saveNotifications')}
            </button>
          </div>
        </div>

        {/* Security Settings */}
        <div style={{
          background: "var(--surface-glass)",
          backdropFilter: 'blur(22px) saturate(175%)',
          WebkitBackdropFilter: 'blur(22px) saturate(175%)',
          borderRadius: '20px',
          border: "1px solid var(--border)",
          boxShadow: Sh.card,
          padding: '24px',
        }}>
          <AccountSecurity/>
        </div>

        {/* Availability Settings */}
        <div style={{
          background: "var(--surface-glass)",
          backdropFilter: 'blur(22px) saturate(175%)',
          WebkitBackdropFilter: 'blur(22px) saturate(175%)',
          borderRadius: '20px',
          border: "1px solid var(--border)",
          boxShadow: Sh.card,
          padding: '24px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: 'rgba(15,158,119,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Ico p={ICONS.calendar} size={20} sw={1.5} color={T.green} />
            </div>
            <h3 style={{ margin: 0, fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '16px', fontWeight: 700, letterSpacing: '-0.02em', color: T.navy }}>{t('availability')}</h3>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <p id={`${fieldId}-hours`} style={{ margin: '0 0 6px', fontSize: "13px", fontWeight: 600, color: T.slate2 }}>{t('workingHours')}</p>
              <div role="group" aria-labelledby={`${fieldId}-hours`} style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                <input
                  type="time"
                  aria-label={t('hoursStart')}
                  value={settingsData.working_hours_start}
                  onChange={(event) => updateDraft('working_hours_start', event.target.value)}
                  style={{ flex: 1, padding: '10px 14px', borderRadius: '10px', border: "1px solid var(--border)", background: "var(--surface-glass)", fontSize: '13px', color: T.navy, outline: 'none' }}
                />
                <span aria-hidden="true" style={{ display: 'flex', alignItems: 'center', color: T.slate2 }}>{t('hoursTo')}</span>
                <input
                  type="time"
                  aria-label={t('hoursEnd')}
                  value={settingsData.working_hours_end}
                  onChange={(event) => updateDraft('working_hours_end', event.target.value)}
                  style={{ flex: 1, padding: '10px 14px', borderRadius: '10px', border: "1px solid var(--border)", background: "var(--surface-glass)", fontSize: '13px', color: T.navy, outline: 'none' }}
                />
              </div>
            </div>
            <div>
              <p id={`${fieldId}-days`} style={{ margin: '0 0 6px', fontSize: "13px", fontWeight: 600, color: T.slate2 }}>{t('availableDays')}</p>
              <div role="group" aria-labelledby={`${fieldId}-days`} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {WEEK_DAYS.map((day) => {
                  const selected = settingsData.available_days.includes(day)
                  return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleDay(day)}
                    style={{ padding: '8px 14px', borderRadius: '8px', border: selected ? `1px solid ${T.blue}` : "1px solid var(--border)", background: selected ? 'rgba(32,181,223,0.12)' : "var(--surface-glass)", color: selected ? T.link : T.slate2, fontSize: "13px", fontWeight: 600, cursor: 'pointer' }}
                  >
                    {t(`day.${day}`)}
                  </button>
                  )
                })}
              </div>
            </div>
            <button
              disabled={saving}
              onClick={() => saveSettings({
                working_hours_start: settingsData.working_hours_start,
                working_hours_end: settingsData.working_hours_end,
                available_days: settingsData.available_days,
              }, t('availabilityUpdated'))}
              style={{ padding: '12px 20px', borderRadius: '10px', border: 'none', background: `linear-gradient(135deg, ${T.blue} 0%, var(--primary-end) 100%)`, color: '#fff', fontSize: '13px', fontWeight: 700, cursor: saving ? 'wait' : 'pointer', marginTop: '8px', opacity: saving ? 0.7 : 1 }}
            >
              {saving ? t('saving') : t('updateAvailability')}
            </button>
          </div>
        </div>
      </div>

    </div>
  )
}
