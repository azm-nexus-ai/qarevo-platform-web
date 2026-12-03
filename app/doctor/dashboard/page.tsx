'use client'
import { useTranslations } from 'next-intl'
import TileStack3D from '@/components/brand/TileStack3D'
import '@/components/doctor/doctor-clinical.css'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { T, Sh } from '@/lib/tokens'
import { ICONS } from '@/constants/icons'
import Ico from '@/components/ui/Ico'
import BookabilityCard from '@/components/doctor/BookabilityCard'
import {
  clearPortalSession,
  getDoctorDashboard,
  getDoctorEpisodes,
  isAuthError,
  readSessionMarker,
  type DoctorDashboardResponse,
  type DoctorEpisodeListResponse,
  type DoctorEpisodeSummary,
  type DoctorRecentAppointment,
  type DoctorRecentConsultation,
} from '@/lib/api'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'

type ActivityItem = DoctorRecentAppointment | DoctorRecentConsultation

function isRecentAppointment(item: ActivityItem): item is DoctorRecentAppointment {
  return 'appointment_id' in item
}

function formatDate(dateString: string) {
  return new Date(dateString).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })
}

function formatTime(dateString: string) {
  return new Date(dateString).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit'
  })
}

function getStatusColor(status: string) {
  switch (status.toLowerCase()) {
    case 'booked':
      return { bg: 'var(--success-soft, var(--surface-hover))', color: T.green }
    case 'completed':
      return { bg: 'var(--success-soft, var(--surface-hover))', color: T.green }
    case 'cancelled':
      return { bg: 'var(--danger-soft)', color: T.red }
    default:
      return { bg: 'var(--brand-soft)', color: T.link }
  }
}

function StatCard({ title, value, icon, color, href, onNavigate, note }: { title: string; value: number; icon: string | readonly string[]; color: string; href: string; onNavigate: (href: string) => void; note?: string }) {
  return (
    <button
      type="button"
      onClick={() => onNavigate(href)}
      style={{
      background: "var(--surface-glass)",
      backdropFilter: 'blur(22px) saturate(175%)',
      WebkitBackdropFilter: 'blur(22px) saturate(175%)',
      borderRadius: '20px',
      border: "1px solid var(--border)",
      boxShadow: Sh.card,
      padding: '24px',
      cursor: 'pointer',
      textAlign: 'left',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <p style={{ margin: 0, fontSize: "13px", fontWeight: 600, color: T.slate2, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{title}</p>
          <p style={{ margin: '8px 0 0', fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '32px', fontWeight: 800, letterSpacing: '-0.04em', color: T.navy }}>{value}</p>
          {note && <p style={{ margin: '4px 0 0', fontSize: '13px', color: T.slate2 }}>{note}</p>}
        </div>
        <div style={{ width: '56px', height: '56px', borderRadius: '14px', background: 'var(--brand-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '8px' }}>
          <Ico p={icon} size={28} sw={1.8} color={color} />
        </div>
      </div>
    </button>
  )
}

function ActivityCard({ title, items, type, onNavigate }: { title: string; items: ActivityItem[]; type: 'appointments' | 'consultations'; onNavigate: (href: string) => void }) {
  const t = useTranslations('doctorDashboard')
  const handleClick = (item: ActivityItem) => {
    if (isRecentAppointment(item)) {
      onNavigate(`/doctor/appointments/${item.appointment_id}`)
    } else {
      onNavigate(`/doctor/workspace/${item.consultation_id}`)
    }
  }

  return (
    <div style={{
      background: "var(--surface-glass)",
      backdropFilter: 'blur(22px) saturate(175%)',
      WebkitBackdropFilter: 'blur(22px) saturate(175%)',
      borderRadius: '20px',
      border: "1px solid var(--border)",
      boxShadow: Sh.card,
      overflow: 'hidden',
    }}>
      <div style={{ padding: '20px 24px', borderBottom: "1px solid var(--border)" }}>
        <h3 style={{ margin: 0, fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '16px', fontWeight: 700, letterSpacing: '-0.02em', color: T.navy }}>{title}</h3>
      </div>
      <div style={{ padding: '16px 24px 24px' }}>
        {items.length === 0 ? (
          <div style={{ padding: '32px', textAlign: 'center', color: T.slate2, fontSize: '13px' }}>{t(type === 'appointments' ? 'noRecentAppointments' : 'noRecentConsultations')}</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {items.map((item) => (
              <button
                type="button"
                className="doctor-activity-row"
                key={isRecentAppointment(item) ? item.appointment_id : item.consultation_id}
                onClick={() => handleClick(item)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: 'var(--brand-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: T.link, fontSize: '13px', fontWeight: 700 }}>
                    {item.patient_name.split(' ').map((n: string) => n[0]).join('')}
                  </div>
                  <div>
                    <p style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: T.navy }}>{item.patient_name}</p>
                    <p style={{ margin: '2px 0 0', fontSize: "13px", color: T.slate2 }}>
                      {isRecentAppointment(item) ? `${formatDate(item.scheduled_time)} at ${formatTime(item.scheduled_time)}` : formatDate(item.completed_at)}
                    </p>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {isRecentAppointment(item) && (
                    <span style={{
                      padding: '4px 10px',
                      borderRadius: '999px',
                      fontSize: "13px",
                      fontWeight: 700,
                      background: getStatusColor(item.status).bg,
                      color: getStatusColor(item.status).color
                    }}>
                      {item.status.replace('_', ' ').toUpperCase()}
                    </span>
                  )}
                  {!isRecentAppointment(item) && item.duration_minutes && (
                    <span style={{ fontSize: "13px", color: T.slate, fontWeight: 500 }}>{item.duration_minutes} min</span>
                  )}
                  <span style={{ color: T.slate2, fontSize: '14px' }}>→</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function ClinicalEpisodeCard({ episodes, onNavigate }: { episodes: DoctorEpisodeSummary[]; onNavigate: (href: string) => void }) {
  const t = useTranslations('doctorDashboard')
  return (
    <div style={{
      background: "var(--surface-glass)",
      backdropFilter: 'blur(22px) saturate(175%)',
      WebkitBackdropFilter: 'blur(22px) saturate(175%)',
      borderRadius: '20px',
      border: "1px solid var(--border)",
      boxShadow: Sh.card,
      overflow: 'hidden',
    }}>
      <div style={{ padding: '20px 24px', borderBottom: "1px solid var(--border)", display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h3 style={{ margin: 0, fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '16px', fontWeight: 700, letterSpacing: '-0.02em', color: T.navy }}>{t('clinicalWorkflowEpisodes')}</h3>
          <p style={{ margin: '4px 0 0', fontSize: "13px", color: T.slate2 }}>{t('cwsIntakeAndAiDraft')}</p>
        </div>
        <button type="button" onClick={() => onNavigate('/doctor/workspace')} style={{ border: 'none', background: 'transparent', color: T.link, fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
          {t('openWorkspace')}
        </button>
      </div>
      <div style={{ padding: '16px 24px 24px' }}>
        {episodes.length === 0 ? (
          <div style={{ padding: '32px', textAlign: 'center', color: T.slate2, fontSize: '13px' }}><div style={{ display: 'flex', justifyContent: 'center', marginBottom: '12px' }}><TileStack3D size={90} /></div>{t('noAssignedClinicalWorkflowEpisodes')}</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {episodes.map((episode) => (
              <button
                key={episode.episode_id}
                type="button"
                onClick={() => onNavigate(`/doctor/episodes/${episode.episode_id}`)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 16px',
                  borderRadius: '14px',
                  background: "var(--surface-subtle)",
                  border: "1px solid var(--border)",
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div>
                  <p style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: T.navy }}>{episode.patient.name}</p>
                  <p style={{ margin: '3px 0 0', fontSize: "13px", color: T.slate2 }}>
                    {episode.chief_complaint || episode.status.replaceAll('_', ' ')}
                  </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ padding: '4px 10px', borderRadius: '999px', fontSize: "13px", fontWeight: 700, background: episode.ai_draft_ready ? 'var(--success-soft, var(--surface-hover))' : 'var(--brand-soft)', color: episode.ai_draft_ready ? T.green : T.link }}>
                    {episode.ai_draft_ready ? t('aiReady') : episode.latest_ai_job_status?.toUpperCase() || t('noAiDraft')}
                  </span>
                  <span style={{ color: T.slate2 }}>→</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default function DoctorDashboard() {
  const t = useTranslations('doctorDashboard')
  const router = useRouter()
  const [dashboardData, setDashboardData] = useState<DoctorDashboardResponse | null>(null)
  const [episodeData, setEpisodeData] = useState<DoctorEpisodeListResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!readSessionMarker()) {
      clearPortalSession()
      router.replace('/auth/doctor/login')
      return
    }

    let cancelled = false

    async function fetchDashboard() {
      try {
        const [data, episodes] = await Promise.all([
          getDoctorDashboard(),
          getDoctorEpisodes(undefined, { page: 1, page_size: 5 }),
        ])
        // A response without its statistics is treated like a failed load, not rendered half.
        if (!data || typeof data !== 'object' || !data.stats || typeof data.stats !== 'object') throw new Error('Incomplete dashboard response')
        if (!cancelled) {
          setDashboardData({ ...data, recent_appointments: Array.isArray(data.recent_appointments) ? data.recent_appointments : [], recent_consultations: Array.isArray(data.recent_consultations) ? data.recent_consultations : [] })
          setEpisodeData(episodes && Array.isArray(episodes.episodes) ? episodes : null)
          setError(null)
        }
      } catch (err) {
        if (isAuthError(err)) {
          clearPortalSession()
          router.replace('/auth/doctor/login')
          return
        }
        console.error('Failed to load doctor dashboard', err)
        if (!cancelled) setError(t('unableToLoadDashboardData'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchDashboard()

    return () => {
      cancelled = true
    }
  }, [router, t])

  if (loading) {
    return (
      <LoadingSkeleton label={t('loadingDoctorDashboard')} variant='dashboard' />
    )
  }

  if (error) {
    return (
      <div style={{ background: "var(--surface-glass)", border: '1px solid rgba(220,38,38,0.18)', borderRadius: '16px', padding: '24px', color: T.red }}>
        {error}
      </div>
    )
  }

  if (!dashboardData) return null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Stats Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '16px' }}>
        <StatCard title={t('todaysAppointments')} value={dashboardData.stats.today_appointments} icon={ICONS.calendar} color={T.blue} href="/doctor/appointments" onNavigate={router.push} />
        <StatCard title={t('pendingPatients')} value={dashboardData.stats.pending_patients} note={dashboardData.stats.pending_patients ? t('openWaitingQueue') : t('nobodyWaiting')} icon={ICONS.user} color={T.amber} href="/doctor/workspace#consultations-title" onNavigate={router.push} />
        <StatCard title={t('assignedEpisodes')} value={dashboardData.stats.assigned_episodes} icon={ICONS.cpu} color={T.cyan} href="/doctor/workspace" onNavigate={router.push} />
        <StatCard title={t('aiDraftsReady')} value={dashboardData.stats.episodes_with_ai_ready} icon={ICONS.zap} color={T.green} href="/doctor/workspace" onNavigate={router.push} />
      </div>

      <BookabilityCard />

      {/* Recent Activity */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 400px), 1fr))', gap: '16px' }}>
        <ActivityCard title={t('recentAppointments')} items={dashboardData.recent_appointments} type="appointments" onNavigate={router.push} />
        <ActivityCard title={t('recentConsultations')} items={dashboardData.recent_consultations} type="consultations" onNavigate={router.push} />
      </div>

      <ClinicalEpisodeCard episodes={episodeData?.episodes || []} onNavigate={router.push} />
    </div>
  )
}
