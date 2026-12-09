'use client'

import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE } from '@/i18n/locale'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { T, Sh } from '@/lib/tokens'
import ClinicalAccessAuditPanel from '@/components/admin/ClinicalAccessAuditPanel'
import SecurityEventsPanel from '@/components/admin/SecurityEventsPanel'
import {
  clearPortalSession,
  getAdminAuditLogs,
  getActionSummary,
  exportAdminAuditLogs,
  getApiErrorDetail,
  isAuthError,
  readSessionMarker,
  isAdmin,
  type AdminAuditLog,
  type AdminActionSummary,
} from '@/lib/api'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { intlLocale } from '@/lib/intl-locale'
import { AUDIT_TARGETS, auditActionKey, auditDayRange, auditTargetKey } from '@/lib/admin-audit'
import { utcTime } from '@/lib/utc-time'

/** Stored codes as words; a code this web does not know yet is shown as it is. */
function useAuditLabels() {
  const t = useTranslations('adminAudit')
  return {
    action: (code: string) => { const key = auditActionKey(code); return key && t.has(key) ? t(key) : code },
    target: (code: string) => { const key = auditTargetKey(code); return key && t.has(key) ? t(key) : code },
  }
}

function AuditLogCard({ log }: { log: AdminAuditLog }) {
  const t = useTranslations('adminAudit'), locale = useLocale(), labels = useAuditLabels(), when = utcTime(log.created_at)
  return (
    <div style={{
      background: "var(--surface-glass)",
      backdropFilter: 'blur(22px) saturate(175%)',
      WebkitBackdropFilter: 'blur(22px) saturate(175%)',
      borderRadius: '16px',
      border: "1px solid var(--border)",
      boxShadow: Sh.card,
      padding: '20px',
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{ fontSize: "13px", color: T.slate2 }}>
            {when ? <time dateTime={when.toISOString()}>{when.toLocaleString(intlLocale(locale), { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE })}</time> : log.created_at}
          </span>
          <span style={{ fontSize: "13px", color: T.slate }}>
            #{log.id.slice(-8)}
          </span>
        </div>
        <span style={{ display: 'grid', justifyItems: 'end', gap: '2px', textAlign: 'end' }}>
          <span style={{ fontSize: "13px", fontWeight: 600, color: T.link }}>{labels.action(log.action)}</span>
          {labels.action(log.action) !== log.action && <code style={{ fontSize: '12px', color: T.slate2, overflowWrap: 'anywhere' }}>{t('actionCode', { code: log.action })}</code>}
        </span>
      </div>

      <div>
        <p style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: T.navy }}>
          {log.admin_user_name || log.admin_user_id}
        </p>
        <p style={{ margin: '4px 0 0', fontSize: '13px', color: T.slate2 }}>
          {t('targetLine', { target: `${labels.target(log.target_type)}${log.target_id ? ` #${log.target_id.slice(-8)}` : ''}` })}
        </p>
        {log.ip_address && (
          <p style={{ margin: '4px 0 0', fontSize: "13px", color: T.slate }}>
            IP: {log.ip_address}
          </p>
        )}
      </div>

      {log.changes && Object.keys(log.changes).length > 0 && (
        <div style={{ padding: '12px', borderRadius: '10px', background: 'rgba(32,181,223,0.08)', border: '1px solid rgba(32,181,223,0.18)' }}>
          <p style={{ margin: '0 0 8px', fontSize: "13px", fontWeight: 600, color: T.link }}>{t('changes')}</p>
          {Object.entries(log.changes).map(([field, change]) => (
            <div key={field} style={{ marginBottom: '8px', fontSize: "13px", color: T.slate }}>
              <span style={{ fontWeight: 600 }}>{field}:</span> {change && typeof change === 'object' && 'old' in change && 'new' in change ? `${String(change.old)} → ${String(change.new)}` : JSON.stringify(change)}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function AdminActionAuditPanel() {
  const t = useTranslations('adminAudit'), locale = useLocale(), labels = useAuditLabels()
  const router = useRouter()
  const [logs, setLogs] = useState<AdminAuditLog[]>([])
  const [actionSummary, setActionSummary] = useState<AdminActionSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [retry, setRetry] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [actionFilter, setActionFilter] = useState('')
  const [targetTypeFilter, setTargetTypeFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportNotice, setExportNotice] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (!readSessionMarker()) {
      clearPortalSession()
      router.replace('/auth/admin/login')
      return
    }

    if (!isAdmin()) {
      router.replace('/auth/admin/login')
      return
    }

    let cancelled = false

    async function fetchData() {
      setLoading(true)
      try {
        // The date inputs name Berlin days, both included; the API compares stored UTC times.
        const range = auditDayRange(dateFrom, dateTo)
        const [logsData, summaryData] = await Promise.all([
          getAdminAuditLogs(undefined, actionFilter || undefined, targetTypeFilter || undefined, undefined, range.from, range.to),
          getActionSummary(range.from, range.to),
        ])
        if (!Array.isArray(logsData.logs) || !Array.isArray(summaryData.actions)) throw new Error('Unexpected audit service response')
        if (!cancelled) {
          setLogs(logsData.logs)
          setActionSummary(summaryData.actions)
          setError(null)
          setLoaded(true)
        }
      } catch (err) {
        if (isAuthError(err)) {
          clearPortalSession()
          router.replace('/auth/admin/login')
          return
        }
        console.error('Failed to load audit logs', err)
        if (!cancelled) setError(t('unableToLoadAuditLogs'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchData()

    return () => {
      cancelled = true
    }
  }, [router, actionFilter, targetTypeFilter, dateFrom, dateTo, retry, t])

  // The export used to be fetched and thrown away; it now becomes a JSON file the admin keeps.
  const handleExport = async () => {
    if (exporting) return
    setExporting(true); setExportNotice(null)
    try {
      const range = auditDayRange(dateFrom, dateTo)
      const data = await exportAdminAuditLogs(range.from, range.to, 'json')
      const total = typeof data.total === 'number' ? data.total : Array.isArray(data.logs) ? data.logs.length : 0
      const link = document.createElement('a'), href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }))
      link.href = href
      link.download = `qarevo-admin-audit-${new Date().toISOString().slice(0, 10)}.json`
      document.body.append(link); link.click(); link.remove()
      window.setTimeout(() => URL.revokeObjectURL(href), 0)
      setExportNotice({ ok: true, text: t('exportedCount', { count: total }) })
    } catch (err) {
      if (isAuthError(err)) { clearPortalSession(); router.replace('/auth/admin/login'); return }
      setExportNotice({ ok: false, text: getApiErrorDetail(err) || t('failedToExportAuditLogs') })
    } finally { setExporting(false) }
  }

  // The skeleton is for the first load only: later loads keep the filters in place, so focus stays put.
  if (loading && !loaded) {
    return (
      <LoadingSkeleton label={t('loadingAuditLogs')} rows={6} />
    )
  }

  // Filters offer the codes the API stores; the action list comes from the summary for the chosen days.
  const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, intlLocale(locale))
  const actionOptions = [...actionSummary, ...(actionFilter && !actionSummary.some(item => item.action === actionFilter) ? [{ action: actionFilter, count: 0 }] : [])]
    .map(item => ({ ...item, label: labels.action(item.action) })).sort(byLabel)
  const targetOptions = AUDIT_TARGETS.map(code => ({ code, label: labels.target(code) })).sort(byLabel)

  if (error) {
    return (
      <div style={{ background: "var(--surface-glass)", border: '1px solid rgba(220,38,38,0.18)', borderRadius: '16px', padding: '24px', color: T.red }}>
        <p role='alert'>{error}</p>
        <button type='button' className='theme-toggle' onClick={() => setRetry(value => value + 1)}>{t('tryAgain')}</button>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '28px', fontWeight: 800, letterSpacing: '-0.04em', color: T.navy }}>
            {t('auditLogs')}
          </h1>
          <p style={{ margin: '8px 0 0', fontSize: '14px', color: T.slate2 }}>
            {t('trackAllAdminActionsAnd')}
          </p>
        </div>
        <button
          type="button"
          onClick={handleExport}
          disabled={exporting}
          aria-busy={exporting || undefined}
          style={{
            padding: '10px 20px',
            borderRadius: '10px',
            border: 'none',
            background: T.blue,
            color: '#fff',
            fontSize: '14px',
            fontWeight: 700,
            cursor: 'pointer',
            transition: 'all 0.15s',
          }}
        >
          {exporting ? t('exporting') : t('exportLogs')}
        </button>
      </div>
      <p role={exportNotice && !exportNotice.ok ? 'alert' : 'status'} className={exportNotice ? `m-0 font-semibold ${exportNotice.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}` : 'sr-only'}>{exportNotice?.text ?? ''}</p>

      {actionSummary.length > 0 && (
        <div style={{
          background: "var(--surface-glass)",
          backdropFilter: 'blur(22px) saturate(175%)',
          WebkitBackdropFilter: 'blur(22px) saturate(175%)',
          borderRadius: '16px',
          border: "1px solid var(--border)",
          boxShadow: Sh.card,
          padding: '20px',
        }}>
          <h3 style={{ margin: '0 0 16px', fontSize: '16px', fontWeight: 700, color: T.navy }}>
            {t('actionSummary')}
          </h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
            {actionOptions.filter(item => item.count > 0).map((item) => (
              <div key={item.action} style={{
                padding: '8px 16px',
                borderRadius: '10px',
                background: 'rgba(32,181,223,0.12)',
                border: '1px solid rgba(32,181,223,0.18)',
                fontSize: '13px',
                color: T.navy,
              }}>
                {item.label}: {item.count}
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <select
          aria-label={t('filterAction')}
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          style={{
            padding: '10px 16px',
            borderRadius: '10px',
            border: "1px solid var(--border)",
            background: "var(--surface-glass)",
            fontSize: '14px',
            color: T.navy,
            cursor: 'pointer',
          }}
        >
          <option value="">{t('allActions')}</option>
          {actionOptions.map(item => <option key={item.action} value={item.action}>{t('actionOption', { label: item.label, count: item.count })}</option>)}
        </select>
        <select
          aria-label={t('filterTarget')}
          value={targetTypeFilter}
          onChange={(e) => setTargetTypeFilter(e.target.value)}
          style={{
            padding: '10px 16px',
            borderRadius: '10px',
            border: "1px solid var(--border)",
            background: "var(--surface-glass)",
            fontSize: '14px',
            color: T.navy,
            cursor: 'pointer',
          }}
        >
          <option value="">{t('allTargets')}</option>
          {targetOptions.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
        </select>
        <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600, color: T.slate2 }}>
          {t('dateFrom')}
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            style={{
              padding: '10px 16px',
              borderRadius: '10px',
              border: "1px solid var(--border)",
              background: "var(--surface-glass)",
              fontSize: '14px',
              color: T.navy,
              cursor: 'pointer',
            }}
          />
        </label>
        <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 600, color: T.slate2 }}>
          {t('dateTo')}
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            style={{
              padding: '10px 16px',
              borderRadius: '10px',
              border: "1px solid var(--border)",
              background: "var(--surface-glass)",
              fontSize: '14px',
              color: T.navy,
              cursor: 'pointer',
            }}
          />
        </label>
      </div>

      <div aria-busy={loading || undefined} style={{ display: 'flex', flexDirection: 'column', gap: '12px', opacity: loading ? 0.6 : 1 }}>
        {logs.length === 0 ? (
          <div style={{ padding: '48px', textAlign: 'center', color: T.slate2, fontSize: '14px' }}>
            {t('noAuditLogsFound')}
          </div>
        ) : (
          logs.map((log) => (
            <AuditLogCard key={log.id} log={log} />
          ))
        )}
      </div>
    </div>
  )
}


export default function AuditLogsPage() {
  return <div className='space-y-8'><AdminActionAuditPanel /><SecurityEventsPanel /><ClinicalAccessAuditPanel /></div>
}
