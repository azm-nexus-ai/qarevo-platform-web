'use client'

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE } from '@/i18n/locale'
import {
  ApiError, clearPortalSession, createAdminConfig, deleteAdminConfig, getAdminConfig, getAdminConfigs, getApiErrorDetail, isAdmin, isAuthError,
  readSessionMarker, updateAdminConfig, type AdminSystemConfig, type AdminUpdateConfigRequest,
} from '@/lib/api'
import {
  CONFIG_CATEGORIES, DESCRIPTION_MAX, VALUE_KINDS, categoryKey, compactJson, configCategory, configId, keyProblem, parseValue, valueDraft, valueKind,
  type ConfigCategory, type ValueKind,
} from '@/lib/admin-system-config'
import { cancelUnlessBusy, useModalDialog } from '@/lib/use-modal-dialog'
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton'
import { intlLocale } from '@/lib/intl-locale'

const card = 'grid min-w-0 gap-3 rounded-2xl border border-theme bg-surface p-4 shadow-sm sm:p-5'
const field = 'mt-1.5 block min-h-11 w-full rounded-xl border border-theme bg-surface px-3 text-ink'
const DIALOG = 'm-auto max-h-[calc(100dvh-24px)] w-[min(520px,calc(100%-24px))] overflow-y-auto rounded-3xl border border-theme bg-surface p-6 text-ink backdrop:bg-black/50'
const HEADING_ID = 'system-config-title'
const PAGE_SIZE = 100

type Loaded = { configs: AdminSystemConfig[]; total: number }
type Dialog = { kind: 'add' } | { kind: 'edit' | 'delete'; config: AdminSystemConfig }

export default function SystemConfigPage() {
  const t = useTranslations('adminSystemConfig'), locale = useLocale()
  const router = useRouter()
  const [category, setCategory] = useState('')
  const [search, setSearch] = useState('')
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [notice, setNotice] = useState('')

  const leave = useCallback(() => { clearPortalSession(); router.replace('/auth/admin/login') }, [router])

  useEffect(() => {
    if (!readSessionMarker() || !isAdmin()) { leave(); return }
    let active = true
    // Typing a search waits for a short pause instead of asking the API on every key.
    const timer = window.setTimeout(() => {
      getAdminConfigs(category, search.trim(), PAGE_SIZE, 0).then(data => {
        if (!active) return
        setLoaded({ configs: data.configs, total: typeof data.total === 'number' ? data.total : data.configs.length })
        setFailed(false)
      }).catch(error => {
        if (isAuthError(error)) { leave(); return }
        if (active) setFailed(true)
      })
    }, search ? 250 : 0)
    return () => { active = false; window.clearTimeout(timer) }
  }, [category, search, attempt, leave])

  const when = (iso?: string | null) => {
    if (!iso) return ''
    // The API stores naive UTC timestamps.
    const date = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`)
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(intlLocale(locale), { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE })
  }
  const categoryLabel = (value: unknown) => { const known = configCategory(value); return known ? t(`categories.${categoryKey(known)}`) : t('otherCategory') }
  const finished = (message: string, removedId?: string) => {
    setDialog(null)
    setNotice(message)
    // Drop a deleted row at once so focus can move on before the list reloads.
    if (removedId) setLoaded(current => current && { configs: current.configs.filter(item => configId(item) !== removedId), total: Math.max(0, current.total - 1) })
    setAttempt(value => value + 1)
  }
  const open = (next: Dialog) => { setNotice(''); setDialog(next) }

  let body: ReactNode
  if (failed) body = <div role='alert' className={card}>
    <p className='m-0 font-semibold'>{t('loadFailed')}</p>
    <div><button type='button' className='q-button' onClick={() => { setFailed(false); setLoaded(null); setAttempt(value => value + 1) }}>{t('retry')}</button></div>
  </div>
  else if (!loaded) body = <LoadingSkeleton label={t('loading')} variant='detail' rows={6} />
  else if (loaded.configs.length === 0) body = <p className={`${card} m-0 text-center text-muted`}>{category || search.trim() ? t('emptyFiltered') : t('emptyAll')}</p>
  else body = <>
    <p className='m-0 text-sm text-muted'>{loaded.total > loaded.configs.length
      ? t('partial', { shown: loaded.configs.length, total: loaded.total }) : t('count', { count: loaded.configs.length })}</p>
    <ul aria-label={t('listLabel')} className='m-0 grid list-none gap-3 p-0'>
      {loaded.configs.map(config => {
        const id = configId(config), changed = when(config.updated_at || config.created_at)
        return <li key={id || config.key} className={card}>
          <div className='flex flex-wrap items-start justify-between gap-3'>
            <div className='min-w-0 flex-[1_1_16rem]'>
              <h2 className='m-0 font-mono text-base font-semibold [overflow-wrap:anywhere]'>{config.key}</h2>
              <p className='m-0 mt-1 text-sm text-muted [overflow-wrap:anywhere]'>{config.description || t('noDescription')}</p>
            </div>
            <div className='flex flex-wrap gap-2'>
              <span className='inline-flex min-h-7 items-center rounded-full border border-theme px-2.5 text-xs font-bold text-secondary'>{categoryLabel(config.category)}</span>
              {config.is_sensitive && <span className='inline-flex min-h-7 items-center rounded-full border border-[color-mix(in_srgb,var(--warning)_60%,transparent)] px-2.5 text-xs font-bold text-[var(--warning)]'>{t('sensitive')}</span>}
            </div>
          </div>
          <dl className='m-0 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]'>
            <dt className='text-muted'>{t('valueLabel')}</dt>
            <dd className='m-0 min-w-0'><ValueView config={config} /></dd>
            {changed && <><dt className='text-muted'>{t('lastChanged')}</dt><dd className='m-0'>{changed}</dd></>}
          </dl>
          {config.is_sensitive && <p className='m-0 text-xs text-muted'>{t('sensitiveNote')}</p>}
          <div className='flex flex-wrap justify-end gap-2'>
            <button type='button' className='q-button' aria-label={t('editNamed', { key: config.key })} disabled={!id}
              onClick={() => open({ kind: 'edit', config })}>{t('edit')}</button>
            {!config.is_sensitive && <button type='button' className='q-button q-button-danger' aria-label={t('deleteNamed', { key: config.key })} disabled={!id}
              onClick={() => open({ kind: 'delete', config })}>{t('delete')}</button>}
          </div>
        </li>
      })}
    </ul>
  </>

  return <div className='grid min-w-0 gap-6 text-ink'>
    <header className='flex min-w-0 flex-wrap items-end justify-between gap-4'>
      <div className='min-w-0 flex-[1_1_20rem]'>
        <h1 id={HEADING_ID} tabIndex={-1} className='m-0 text-[clamp(1.5rem,3vw,1.85rem)] font-extrabold tracking-tight [overflow-wrap:anywhere] focus:outline-none'>{t('title')}</h1>
        <p className='m-0 mt-1.5 max-w-[64ch] leading-relaxed text-secondary'>{t('intro')}</p>
      </div>
      <button type='button' className='q-button q-button-primary' onClick={() => open({ kind: 'add' })}>{t('add')}</button>
    </header>
    <div className='grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'>
      <div className='min-w-0 text-sm'>
        <label htmlFor='config-search' className='font-bold'>{t('search')}</label>
        <input id='config-search' type='search' className={field} value={search} onChange={event => { setNotice(''); setSearch(event.target.value) }} />
      </div>
      <div className='min-w-0 text-sm'>
        <label htmlFor='config-category-filter' className='font-bold'>{t('categoryFilter')}</label>
        <select id='config-category-filter' className={field} value={category} onChange={event => { setNotice(''); setCategory(event.target.value) }}>
          <option value=''>{t('allCategories')}</option>
          {CONFIG_CATEGORIES.map(value => <option key={value} value={value}>{t(`categories.${categoryKey(value)}`)}</option>)}
        </select>
      </div>
    </div>
    <p role='status' className={notice ? 'm-0 font-semibold text-[var(--success)]' : 'sr-only'}>{notice}</p>
    {body}
    {dialog?.kind === 'add' && <SettingDialog onClose={() => setDialog(null)} onDone={key => finished(t('created', { key }))} />}
    {dialog?.kind === 'edit' && <SettingDialog config={dialog.config} onClose={() => setDialog(null)} onDone={key => finished(t('saved', { key }))} />}
    {dialog?.kind === 'delete' && <DeleteDialog config={dialog.config} onClose={() => setDialog(null)}
      onDone={() => finished(t('deleted', { key: dialog.config.key }), configId(dialog.config))} />}
  </div>
}

function ValueView({ config }: { config: AdminSystemConfig }) {
  const t = useTranslations('adminSystemConfig'), locale = useLocale()
  const { value } = config
  if (config.is_sensitive) return <span className='text-muted'>{t('hidden')}</span>
  if (value === null || value === undefined) return <span className='text-muted'>{t('noValue')}</span>
  if (typeof value === 'boolean') return <span className={`font-semibold ${value ? 'text-[var(--success)]' : 'text-secondary'}`}>{value ? t('on') : t('off')}</span>
  if (typeof value === 'number') return <span className='font-semibold'>{value.toLocaleString(locale)}</span>
  if (typeof value === 'string') return value ? <span className='[overflow-wrap:anywhere]'>{value}</span> : <span className='text-muted'>{t('emptyText')}</span>
  return <code className='font-mono text-xs [overflow-wrap:anywhere]'>{compactJson(value)}</code>
}

function useAction() {
  const t = useTranslations('adminSystemConfig')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (fallback: string, action: () => Promise<void>) => {
    if (busy) return
    setBusy(true); setError('')
    try {
      await action()
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status === 403 ? t('notAllowed') : getApiErrorDetail(failure) || fallback)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, setError, run }
}

function DialogFrame({ id, title, busy, error, onClose, onSubmit, submit, submitClass, cancel, fallbackId, children }: {
  id: string; title: string; busy: boolean; error: string; onClose: () => void; onSubmit: () => void; submit: string; submitClass: string; cancel: string
  fallbackId?: string; children: ReactNode
}) {
  const dialogRef = useModalDialog(fallbackId)
  return <dialog ref={dialogRef} onCancel={cancelUnlessBusy(busy, onClose)} aria-labelledby={`${id}-title`} className={DIALOG}>
    <form noValidate aria-busy={busy} onSubmit={(event: FormEvent) => { event.preventDefault(); onSubmit() }}>
      <h2 id={`${id}-title`} className='m-0 text-xl font-semibold [overflow-wrap:anywhere]'>{title}</h2>
      {children}
      {error && <p role='alert' className='m-0 mt-4 text-[var(--danger)]'>{error}</p>}
      <div className='mt-5 flex flex-wrap gap-3'>
        <button type='button' className='q-button' disabled={busy} onClick={onClose}>{cancel}</button>
        <button type='submit' className={submitClass} disabled={busy}>{submit}</button>
      </div>
    </form>
  </dialog>
}

type Problems = { key?: string; value?: string }

function SettingDialog({ config, onClose, onDone }: { config?: AdminSystemConfig; onClose: () => void; onDone: (key: string) => void }) {
  const t = useTranslations('adminSystemConfig')
  const action = useAction()
  const editing = Boolean(config)
  // A sensitive value comes back hidden; leaving the editor empty keeps it.
  const hiddenValue = Boolean(config?.is_sensitive && (config.value === null || config.value === undefined))
  const [key, setKey] = useState('')
  const [category, setCategory] = useState<ConfigCategory>(() => configCategory(config?.category) ?? 'FEATURE_FLAG')
  // New settings start as a switch; a hidden value starts as text because its type isn't known.
  const [kind, setKind] = useState<ValueKind>(() => (!config ? 'boolean' : hiddenValue ? 'text' : valueKind(config.value)))
  const [draft, setDraft] = useState(() => (config && !hiddenValue ? valueDraft(config.value) : hiddenValue ? '' : 'true'))
  const [description, setDescription] = useState(config?.description ?? '')
  const [sensitive, setSensitive] = useState(config?.is_sensitive ?? false)
  const [problems, setProblems] = useState<Problems>({})

  const chooseKind = (next: ValueKind) => {
    setKind(next)
    setProblems(current => ({ ...current, value: undefined }))
    if (next === 'boolean' && !hiddenValue) setDraft(draft === 'false' ? 'false' : 'true')
  }

  const submit = () => {
    const found: Problems = {}
    const trimmedKey = key.trim()
    if (!editing) {
      const problem = keyProblem(trimmedKey)
      if (problem) found.key = problem === 'required' ? t('errKeyRequired') : t('errKeyFormat')
    }
    const keep = hiddenValue && draft.trim() === ''
    const parsed = keep ? null : parseValue(kind, draft)
    if (parsed && !parsed.ok) found.value = parsed.error === 'boolean' ? t('errBoolean') : parsed.error === 'number' ? t('errNumber') : t('errJson')
    setProblems(found)
    if (found.key || found.value) {
      action.setError('')
      document.getElementById(found.key ? 'setting-key' : 'setting-value')?.focus()
      return
    }
    const text = description.trim() || null
    if (config) {
      const body: AdminUpdateConfigRequest = { description: text, category, is_sensitive: sensitive }
      if (parsed?.ok) body.value = parsed.value
      void action.run(t('saveFailed'), async () => { await updateAdminConfig(configId(config), body); onDone(config.key) })
      return
    }
    void action.run(t('createFailed'), async () => {
      // The API replaces a setting that already has this key, so check first.
      const exists = await getAdminConfig(trimmedKey).then(() => true, error => {
        if (error instanceof ApiError && error.status === 404) return false
        throw error
      })
      if (exists) {
        setProblems({ key: t('errKeyExists') })
        action.setError(t('errKeyExists'))
        document.getElementById('setting-key')?.focus()
        return
      }
      await createAdminConfig({ key: trimmedKey, value: parsed?.ok ? parsed.value : null, description: text, category, is_sensitive: sensitive })
      onDone(trimmedKey)
    })
  }

  const valueHintId = 'setting-value-hint', valueErrorId = 'setting-value-error'
  const valueDescribedBy = [hiddenValue || kind === 'number' || kind === 'json' ? valueHintId : '', problems.value ? valueErrorId : ''].filter(Boolean).join(' ') || undefined
  const valueHint = hiddenValue ? t('valueHidden') : kind === 'number' ? t('numberHint') : kind === 'json' ? t('jsonHint') : ''

  return <DialogFrame id='setting' title={config ? t('editTitle', { key: config.key }) : t('addTitle')} busy={action.busy} error={action.error}
    onClose={onClose} onSubmit={submit} cancel={t('cancel')} submitClass='q-button q-button-primary'
    submit={config ? (action.busy ? t('saving') : t('save')) : (action.busy ? t('creating') : t('create'))}>
    <div className='mt-4 grid gap-4'>
      {!editing && <div className='min-w-0 text-sm'>
        <label htmlFor='setting-key' className='font-bold'>{t('key')}</label>
        <input id='setting-key' className={`${field} font-mono`} value={key} autoComplete='off' spellCheck={false} maxLength={100} autoFocus
          aria-invalid={problems.key ? true : undefined} aria-describedby={problems.key ? 'setting-key-hint setting-key-error' : 'setting-key-hint'}
          onChange={event => { setKey(event.target.value); setProblems(current => ({ ...current, key: undefined })) }} />
        <p id='setting-key-hint' className='m-0 mt-1 text-muted'>{t('keyHint')}</p>
        {problems.key && <p id='setting-key-error' className='m-0 mt-1 font-semibold text-[var(--danger)]'>{problems.key}</p>}
      </div>}
      <div className='grid gap-4 sm:grid-cols-2'>
        <div className='min-w-0 text-sm'>
          <label htmlFor='setting-category' className='font-bold'>{t('category')}</label>
          <select id='setting-category' className={field} value={category} onChange={event => setCategory(event.target.value as ConfigCategory)}>
            {CONFIG_CATEGORIES.map(value => <option key={value} value={value}>{t(`categories.${categoryKey(value)}`)}</option>)}
          </select>
        </div>
        <div className='min-w-0 text-sm'>
          <label htmlFor='setting-kind' className='font-bold'>{t('kind')}</label>
          <select id='setting-kind' className={field} value={kind} onChange={event => chooseKind(event.target.value as ValueKind)}>
            {VALUE_KINDS.map(value => <option key={value} value={value}>{t(`kinds.${value}`)}</option>)}
          </select>
        </div>
      </div>
      {kind === 'boolean' ? <fieldset className='m-0 min-w-0 border-0 p-0 text-sm' aria-describedby={valueDescribedBy}>
        <legend className='p-0 font-bold'>{t('value')}</legend>
        <div className='mt-1.5 flex flex-wrap gap-x-6 gap-y-2'>
          {hiddenValue && <label className='inline-flex min-h-11 items-center gap-2'>
            <input type='radio' name='setting-value' checked={draft === ''} onChange={() => setDraft('')} />{t('keepHidden')}
          </label>}
          {(['true', 'false'] as const).map(option => <label key={option} className='inline-flex min-h-11 items-center gap-2'>
            <input type='radio' name='setting-value' id={option === 'true' ? 'setting-value' : undefined} checked={draft === option}
              onChange={() => { setDraft(option); setProblems(current => ({ ...current, value: undefined })) }} />
            {option === 'true' ? t('on') : t('off')}
          </label>)}
        </div>
        {valueHint && <p id={valueHintId} className='m-0 mt-1 text-muted'>{valueHint}</p>}
        {problems.value && <p id={valueErrorId} className='m-0 mt-1 font-semibold text-[var(--danger)]'>{problems.value}</p>}
      </fieldset> : <div className='min-w-0 text-sm'>
        <label htmlFor='setting-value' className='font-bold'>{t('value')}</label>
        {kind === 'json'
          ? <textarea id='setting-value' className={`${field} min-h-32 py-2 font-mono text-sm`} value={draft} spellCheck={false}
              aria-invalid={problems.value ? true : undefined} aria-describedby={valueDescribedBy}
              onChange={event => { setDraft(event.target.value); setProblems(current => ({ ...current, value: undefined })) }} />
          : <input id='setting-value' className={field} value={draft} inputMode={kind === 'number' ? 'decimal' : undefined} autoComplete='off'
              aria-invalid={problems.value ? true : undefined} aria-describedby={valueDescribedBy}
              onChange={event => { setDraft(event.target.value); setProblems(current => ({ ...current, value: undefined })) }} />}
        {valueHint && <p id={valueHintId} className='m-0 mt-1 text-muted'>{valueHint}</p>}
        {problems.value && <p id={valueErrorId} className='m-0 mt-1 font-semibold text-[var(--danger)]'>{problems.value}</p>}
      </div>}
      <div className='min-w-0 text-sm'>
        <label htmlFor='setting-description' className='font-bold'>{t('description')}</label>
        <textarea id='setting-description' className={`${field} min-h-20 py-2`} value={description} maxLength={DESCRIPTION_MAX}
          aria-describedby='setting-description-hint' onChange={event => setDescription(event.target.value)} />
        <p id='setting-description-hint' className='m-0 mt-1 text-muted'>{t('descriptionHint')}</p>
      </div>
      <div className='flex min-w-0 items-start gap-3 text-sm'>
        <input id='setting-sensitive' type='checkbox' className='mt-1 size-4 shrink-0' checked={sensitive} aria-describedby='setting-sensitive-hint'
          onChange={event => setSensitive(event.target.checked)} />
        <div>
          <label htmlFor='setting-sensitive' className='font-bold'>{t('sensitiveLabel')}</label>
          <p id='setting-sensitive-hint' className='m-0 text-muted'>{t('sensitiveHint')}</p>
        </div>
      </div>
    </div>
  </DialogFrame>
}

function DeleteDialog({ config, onClose, onDone }: { config: AdminSystemConfig; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('adminSystemConfig')
  const action = useAction()
  return <DialogFrame id='delete-setting' title={t('deleteTitle', { key: config.key })} busy={action.busy} error={action.error} onClose={onClose}
    cancel={t('keep')} submit={action.busy ? t('deleting') : t('confirmDelete')} submitClass='q-button q-button-danger' fallbackId={HEADING_ID}
    onSubmit={() => void action.run(t('deleteFailed'), async () => { await deleteAdminConfig(configId(config)); onDone() })}>
    <p className='m-0 mt-3 leading-relaxed text-secondary'>{t('deleteText')}</p>
  </DialogFrame>
}
