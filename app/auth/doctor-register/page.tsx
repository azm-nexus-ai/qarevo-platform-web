'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, useId } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { focusValidation } from '@/components/ui/ValidationFeedback'
import { T } from '@/lib/tokens'
import { ICONS } from '@/constants/icons'
import Ico from '@/components/ui/Ico'
import { ApiError, checkDoctorUsernameAvailability, getApiErrorDetail, registerDoctor } from '@/lib/api'
import { cancelSocialRegistration, clearSocialProfile, readSocialProfile, type SocialProfile } from '@/lib/social-auth'
import PortalSwitch from '@/components/marketing/PortalSwitch'
import RegistrationPanel from '@/components/marketing/RegistrationPanel'
import AccountExistsActions from '@/components/auth/AccountExistsActions'
import { apiErrorInfo, useAuthErrorMessage } from '@/lib/auth-errors'
import StepProgress from '@/components/auth/StepProgress'
import { DOCTOR_STEPS, doctorErrors, doctorRegisterPayload, emptyDoctorDraft, firstStepWithErrors, registerErrorField, stepHasErrors, stepOf, USERNAME_RE, type DoctorDraft, type DoctorField } from '@/lib/doctor-registration'

// Page background
const PAGE_BG = [
  'radial-gradient(ellipse 70% 55% at 15% 10%,  rgba(32,181,223,0.08)  0%, transparent 55%)',
  'radial-gradient(ellipse 55% 50% at 88% 20%,  rgba(32,181,223,0.06)  0%, transparent 52%)',
  'radial-gradient(ellipse 80% 60% at 50% 100%, rgba(52,140,234,0.06) 0%, transparent 58%)',
  'var(--canvas)',
].join(', ')

// Password strength checker
function getStrength(pw: string) {
  const checks = {
    length: pw.length >= 8,
    upper: /[A-Z]/.test(pw),
    number: /[0-9]/.test(pw),
    special: /[!@#$%^&*()_+\-=\[\]{}|;':",.<>?/]/.test(pw),
    noCommon: !/(password|123456|qwerty|admin)/i.test(pw),
  }
  const score = Object.values(checks).filter(Boolean).length
  const levels = ['', 'strengthWeak', 'strengthFair', 'strengthGood', 'strengthStrong', 'strengthExcellent']
  const colors = ['', T.red, T.amber, '#2563EB', T.green, T.green]
  return { checks, score, label: levels[score] ?? '', color: colors[score] ?? T.slate2 }
}

function getFriendlyDoctorRegisterError(error: unknown, t: (key: string) => string) {
  const detail = getApiErrorDetail(error)?.toLowerCase() ?? ''
  if (error instanceof ApiError && /"error_code":"SOCIAL_/.test(error.body.replace(/\s/g, ''))) return t('errSocial')

  if (detail.includes('email already registered')) {
    return t('errEmailRegistered')
  }
  if (detail.includes('username already taken')) {
    return t('errUsernameTaken')
  }
  if (detail.includes('password')) {
    return t('errPassword')
  }
  if (detail.includes('specialty')) {
    return t('errSpecialty')
  }
  if (detail.includes('valid email') || detail.includes('email address')) {
    return t('errEmail')
  }
  if (detail.includes('phone')) {
    return t('errPhone')
  }
  if (error instanceof ApiError && error.status === 422) {
    return t('errCheck')
  }
  if (error instanceof ApiError && error.status >= 500) {
    return t('errUnavailable')
  }

  return t('errGeneric')
}

// Field component
interface FieldProps {
  label: string
  placeholder?: string
  type?: string
  value: string
  onChange: (v: string) => void
  error?: string
  hint?: string
  success?: boolean
  optional?: boolean
  autoComplete?: string
  icon?: string | readonly string[]
  rightSlot?: React.ReactNode
  disabled?: boolean
  onBlur?: () => void
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode']
}

function Field({ label, placeholder, type = 'text', value, onChange, error, hint, success, optional, autoComplete, icon, rightSlot, disabled, onBlur, inputMode }: FieldProps) {
  const t = useTranslations('auth.doctorRegister')
  const [focused, setFocused] = useState(false)
  const id = useId()

  const bdr = error
    ? 'rgba(220,38,38,0.55)'
    : success
    ? 'rgba(9,173,112,0.5)'
    : focused
    ? 'rgba(32,181,223,0.45)'
    : 'rgba(4,53,77,0.1)'

  const shadow = focused
    ? error
      ? '0 0 0 3px rgba(220,38,38,0.08)'
      : '0 0 0 3px rgba(32,181,223,0.09)'
    : 'none'

  const bg = error
    ? '#FFF5F5'
    : success
    ? '#F0FDF8'
    : focused
    ? '#fff'
    : 'rgba(255,255,255,0.7)'

  const hasLeft = !!icon
  const hasRight = !!rightSlot || success || !!error

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: '2px 8px', minWidth: 0 }}>
        <label htmlFor={id} style={{ fontSize: '13px', fontWeight: 600, color: T.navy, letterSpacing: '-0.01em', minWidth: 0, overflowWrap: 'anywhere', hyphens: 'auto' }}>
          {label}{!optional && ` ${t('requiredSuffix')}`}
        </label>
        {optional && <span style={{ fontSize: "13px", color: T.slate2, fontWeight: 400 }}>{t('optional')}</span>}
      </div>
      <div style={{ position: 'relative' }}>
        {icon && (
          <span style={{ position: 'absolute', left: '13px', top: '50%', transform: 'translateY(-50%)', color: focused ? T.link : T.slate2, display: 'flex', transition: 'color 0.15s', pointerEvents: 'none' }}>
            <Ico p={icon} size={14} sw={1.75} />
          </span>
        )}
        <input
          id={id}
          type={type}
          required={!optional}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          value={value}
          placeholder={placeholder}
          autoComplete={autoComplete}
          inputMode={inputMode}
          disabled={disabled}
          onChange={e => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); onBlur?.() }}
          style={{
            width: '100%',
            padding: `12px ${hasRight ? '40px' : '14px'} 12px ${hasLeft ? '38px' : '14px'}`,
            borderRadius: '11px',
            border: `1.5px solid ${bdr}`,
            background: bg,
            color: T.navy,
            fontSize: '14px',
            fontFamily: 'inherit',
            outline: 'none',
            boxShadow: shadow,
            transition: 'all 0.15s ease',
            letterSpacing: type === 'password' ? '0.08em' : 'normal',
          }}
        />
        {(hasRight || success || error) && (
          <span style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', display: 'flex', alignItems: 'center' }}>
            {rightSlot
              ? rightSlot
              : success ? <Ico p={ICONS.check} size={14} sw={2.5} color={T.green} />
              : error ? <Ico p={ICONS.info} size={14} sw={1.75} color={T.red} />
              : null}
          </span>
        )}
      </div>
      {error && <p id={`${id}-error`} className="field-error" style={{ margin: 0, fontSize: "13px", color: T.red, lineHeight: 1.4 }}>{error}</p>}
      {hint && !error && <p id={`${id}-hint`} style={{ margin: 0, fontSize: "13px", color: T.slate2, lineHeight: 1.4 }}>{hint}</p>}
    </div>
  )
}

// Checkbox: a native control inside its label, so the text toggles it and assistive technology reads its name.
function Checkbox({ checked, onChange, children, invalid, describedBy }: { checked: boolean; onChange: () => void; children: React.ReactNode; invalid?: boolean; describedBy?: string }) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'flex-start', gap: '10px', minHeight: '44px', paddingTop: '4px', cursor: 'pointer', userSelect: 'none' }}>
      <input type='checkbox' checked={checked} onChange={onChange} aria-invalid={invalid || undefined} aria-describedby={describedBy}
        style={{ width: '18px', height: '18px', margin: '1px 0 0', flexShrink: 0, accentColor: T.blue, cursor: 'pointer' }} />
      <span style={{ fontSize: '13px', color: T.slate, letterSpacing: '-0.005em' }}>{children}</span>
    </label>
  )
}

// Main page: three short steps (account, contact, practice and consent) instead of one long form.
// Every step stays in the form, hidden when inactive, so values survive going back and
// password managers still see the whole sign-up when it is sent.
const STEP_KEYS = ['account', 'contact', 'practice'] as const
const SPECIALTIES = [
  ['GENERAL_MEDICINE', 'generalMedicine'], ['FAMILY_MEDICINE', 'familyMedicine'], ['INTERNAL_MEDICINE', 'internalMedicine'], ['EMERGENCY_MEDICINE', 'emergencyMedicine'],
  ['GENERAL_SURGERY', 'generalSurgery'], ['CARDIOLOGY', 'cardiology'], ['NEUROLOGY', 'neurology'], ['DERMATOLOGY', 'dermatology'], ['PEDIATRICS', 'pediatrics'],
  ['GYNECOLOGY', 'gynecology'], ['ONCOLOGY', 'oncology'], ['PSYCHIATRY', 'psychiatry'], ['RADIOLOGY', 'radiology'], ['ANESTHESIOLOGY', 'anesthesiology'],
  ['GASTROENTEROLOGY', 'gastroenterology'], ['NEPHROLOGY', 'nephrology'], ['PULMONOLOGY', 'pulmonology'], ['UROLOGY', 'urology'], ['OPHTHALMOLOGY', 'ophthalmology'],
  ['ENT', 'entOtolaryngology'], ['ENDOCRINOLOGY', 'endocrinology'], ['HEMATOLOGY', 'hematology'], ['RHEUMATOLOGY', 'rheumatology'],
  ['INFECTIOUS_DISEASE', 'infectiousDisease'], ['GERIATRICS', 'geriatrics'], ['SPORTS_MEDICINE', 'sportsMedicine'], ['PLASTIC_SURGERY', 'plasticSurgery'],
] as const
const selectStyle = (invalid: boolean, filled: boolean): React.CSSProperties => ({
  width: '100%', padding: '12px 14px', borderRadius: '11px', border: invalid ? '1.5px solid rgba(220,38,38,0.55)' : '1.5px solid var(--border)',
  background: 'var(--surface-glass)', color: filled ? T.navy : T.slate2, fontSize: '14px', fontFamily: 'inherit', outline: 'none',
})
const labelStyle: React.CSSProperties = { fontSize: '13px', fontWeight: 600, color: T.navy, letterSpacing: '-0.01em' }
const today = () => new Date().toISOString().slice(0, 10)

export default function DoctorRegisterPage() {
  const t = useTranslations('auth.doctorRegister')
  const router = useRouter()
  const id = useId()

  const [draft, setDraft] = useState<DoctorDraft>(emptyDoctorDraft)
  const set = <K extends keyof DoctorDraft>(key: K, value: DoctorDraft[K]) => setDraft(current => ({ ...current, [key]: value }))
  const [usernameAvailable, setUsernameAvailable] = useState<boolean | null>(null)
  const [usernameChecking, setUsernameChecking] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [step, setStep] = useState(0)
  const [attempted, setAttempted] = useState([false, false, false])
  const [touched, setTouched] = useState<Partial<Record<DoctorField, boolean>>>({})
  const touch = (field: DoctorField) => setTouched(current => current[field] ? current : { ...current, [field]: true })
  // The address the API refused as already registered; the note goes once the address changes.
  const [refusedEmail, setRefusedEmail] = useState<string | null>(null)
  const headings = useRef<(HTMLHeadingElement | null)[]>([])
  const groups = useRef<(HTMLDivElement | null)[]>([])
  const moved = useRef(false)

  // Continuing a provider sign-up (the ticket stays in an HttpOnly cookie).
  const [social, setSocial] = useState<SocialProfile | null>(null)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('social') !== '1') return
    const profile = readSocialProfile()
    if (!profile) return
    const timer = window.setTimeout(() => {
      setSocial(profile)
      setDraft(current => ({ ...current, email: profile.email || current.email, firstName: current.firstName || profile.first_name || '', lastName: current.lastName || profile.last_name || '' }))
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])
  const providerName = social ? { google: 'Google', microsoft: 'Microsoft', apple: 'Apple' }[social.provider] : ''
  const emailLocked = Boolean(social?.email_verified && social.email)

  const [loading, setLoading] = useState(false)
  const [authError, setAuthError] = useState('')
  const [accountExists, setAccountExists] = useState(false)
  const describeError = useAuthErrorMessage()

  const normalizedUsername = draft.username.trim().toLowerCase()
  const errors = doctorErrors(draft, { today: today(), usernameAvailable })
  const refused = refusedEmail !== null && refusedEmail === draft.email.trim().toLowerCase()
  const shown = (field: DoctorField) => {
    if (field === 'email' && refused) return t('errEmailRegistered')
    const key = errors[field]
    // The username check speaks as soon as the name is known to be taken.
    const visible = touched[field] || attempted[stepOf(field)] || (field === 'username' && key === 'valUsernameTaken')
    return key && visible ? t(key) : ''
  }
  const passStrength = getStrength(draft.password)

  useEffect(() => {
    if (!normalizedUsername || normalizedUsername.length < 3 || !USERNAME_RE.test(normalizedUsername)) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setUsernameChecking(true)
      try {
        const result = await checkDoctorUsernameAvailability(normalizedUsername)
        if (!cancelled) setUsernameAvailable(result.valid && result.available)
      } catch {
        if (!cancelled) setUsernameAvailable(null)
      } finally {
        if (!cancelled) setUsernameChecking(false)
      }
    }, 350)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [normalizedUsername])

  // A new step is announced by moving focus to its heading; the first render leaves focus alone.
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    headings.current[step]?.focus()
  }, [step])

  const goTo = (next: number) => { moved.current = true; setStep(next) }
  const markAttempted = (steps: number[]) => setAttempted(current => current.map((value, index) => value || steps.includes(index)))
  const focusProblem = (target: number) => { const group = groups.current[target]; if (group) focusValidation(group) }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setAccountExists(false)
    const last = DOCTOR_STEPS.length - 1
    if (step < last) {
      markAttempted([step])
      if (stepHasErrors(errors, step) || (step === 0 && refused)) {
        setAuthError(t('pleaseCorrectTheHighlightedFields'))
        focusProblem(step)
        return
      }
      setAuthError('')
      goTo(step + 1)
      return
    }

    markAttempted([0, 1, 2])
    const earlier = firstStepWithErrors(errors)
    if (earlier !== -1 || refused) {
      const target = refused ? 0 : earlier
      const consentOnly = target === last && Object.keys(errors).every(field => field === 'consent')
      setAuthError(consentOnly ? t('pleaseAcknowledgeTheDevelopmentTest') : t('pleaseCorrectTheHighlightedFields'))
      if (target !== step) { setStep(target); window.requestAnimationFrame(() => focusProblem(target)) } else focusProblem(target)
      return
    }

    setLoading(true)
    setAuthError('')
    try {
      const payload = doctorRegisterPayload(draft)
      const created = await registerDoctor(payload)
      clearSocialProfile()
      const resumed = created.resumed || created.role_added ? '&resumed=1' : ''
      // Every outcome names the next step: an approved account signs in, a confirmed
      // address waits for Qarevo's review, otherwise the email code (resent if needed).
      if (created.next_action === 'SIGN_IN') { router.push('/auth/doctor/login?registered=1'); return }
      if (created.email_verified || created.next_action === 'AWAIT_APPROVAL') {
        router.push(`/auth/doctor-verify-email?confirmed=1${resumed}`)
        return
      }
      const unsent = created.code_sent === false && !created.code_recent ? '&sent=0' : ''
      // Only the address travels in the URL: the code step needs nothing else, and phone numbers stay out of history and logs.
      router.push(`/auth/doctor-verify-email?email=${encodeURIComponent(payload.email)}${resumed}${unsent}`)
    } catch (error) {
      const code = apiErrorInfo(error).code
      const detail = getApiErrorDetail(error) ?? ''
      setAccountExists(code === 'ACCOUNT_EXISTS')
      setAuthError(code && code !== 'PASSWORD_POLICY' ? describeError(error) : getFriendlyDoctorRegisterError(error, t))
      // Take the person to the step that holds what was refused.
      const field = registerErrorField(code, detail)
      if (field === 'email' && (code === 'ACCOUNT_EXISTS' || /already registered/i.test(detail))) setRefusedEmail(draft.email.trim().toLowerCase())
      if (field === 'username' && (code === 'USERNAME_TAKEN' || /taken/i.test(detail))) setUsernameAvailable(false)
      if (field) {
        const target = stepOf(field)
        if (target !== step) { setStep(target); window.requestAnimationFrame(() => focusProblem(target)) }
      }
    } finally {
      setLoading(false)
    }
  }

  const pwToggle = (
    <button
      type="button"
      onClick={() => setShowPassword(s => !s)}
      aria-label={showPassword ? t('hidePasswordLabel') : t('showPasswordLabel')}
      style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '5px', margin: '-5px', color: T.slate2, display: 'flex' }}
    >
      <Ico p={showPassword ? ICONS.eyeOff : ICONS.eye} size={14} sw={1.75} />
    </button>
  )

  const stepNames = [t('stepAccount'), t('stepContact'), t('stepPractice')]
  const stepIntro = [t('accountIntro'), t('contactIntro'), t('practiceIntro')]
  const stepTitle = [t('accountHeading'), t('contactHeading'), t('practiceHeading')]
  const consentError = shown('consent')
  const genderError = shown('gender')
  const fullName = [draft.firstName, draft.middleName, draft.lastName].map(part => part.trim()).filter(Boolean).join(' ')
  const summary: { label: string; value: string; step: number }[] = [
    { label: t('summaryName'), value: fullName, step: 0 },
    { label: t('emailAddress'), value: draft.email.trim(), step: 0 },
    { label: t('phoneNumber'), value: `${draft.countryCode.trim()} ${draft.phone.trim()}`, step: 1 },
  ]

  const stepGroup = (index: number, children: React.ReactNode) => (
    <div key={STEP_KEYS[index]} ref={element => { groups.current[index] = element }} role='group' aria-labelledby={`${id}-step-${index}`} hidden={step !== index} className='doctor-register-step'>
      <div>
        <p style={{ margin: '0 0 4px', fontSize: '13px', fontWeight: 600, color: T.link, letterSpacing: '0.01em' }}>{t('stepCount', { current: index + 1, total: DOCTOR_STEPS.length })}</p>
        <h2 id={`${id}-step-${index}`} ref={element => { headings.current[index] = element }} tabIndex={-1} style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: T.navy, letterSpacing: '-0.02em', lineHeight: 1.3, outline: 'none' }}>{stepTitle[index]}</h2>
        <p style={{ margin: '4px 0 0', fontSize: '13.5px', color: T.slate, lineHeight: 1.55 }}>{stepIntro[index]}</p>
      </div>
      {children}
    </div>
  )

  const primaryButton: React.CSSProperties = {
    minWidth: 0, padding: '14px 20px', borderRadius: '13px', border: 'none',
    background: loading ? 'rgba(32,181,223,0.4)' : `linear-gradient(135deg,${T.blue} 0%,var(--primary-end) 100%)`,
    color: '#fff', fontFamily: 'inherit', fontSize: '15px', fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.3, textAlign: 'center',
    cursor: loading ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', transition: 'all 0.15s ease',
    boxShadow: loading ? 'none' : '0 3px 10px rgba(32,181,223,0.32), 0 1px 3px rgba(32,181,223,0.2)',
  }
  const backButton: React.CSSProperties = {
    padding: '14px 16px', borderRadius: '13px', border: '1.5px solid var(--border)', background: 'var(--surface-glass)', color: T.navy,
    fontFamily: 'inherit', fontSize: '15px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
  }

  return (
    <div style={{ minHeight: '100vh', background: PAGE_BG, display: 'flex' }}>
      <style>{`* { box-sizing: border-box; } input::placeholder { color: var(--text-muted); } body { margin: 0; } .doctor-register-card { padding: clamp(20px, 6vw, 40px); }
        .doctor-register-step { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
        .doctor-register-step[hidden] { display: none; }
        .doctor-register-step h2:focus-visible { outline: 2px solid var(--focus-ring, #20B5DF); outline-offset: 4px; border-radius: 4px; }`}</style>

      {/* Left panel: shared registration panel (hidden below 900px) */}
      <RegistrationPanel audience='physicians' />

      {/* Right panel - registration form */}
      <main style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'clamp(24px, 6vw, 48px) 16px', minHeight: '100vh' }}>
        <div style={{ width: '100%', maxWidth: '500px', minWidth: 0 }}>
          {/* Back link */}
          <Link href="/" style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: T.slate2, textDecoration: 'none', marginBottom: '28px', letterSpacing: '-0.01em' }}>
            <Ico p={ICONS.arrowSm} size={14} sw={2} style={{ transform: 'rotate(180deg)' }} />
            {t('back')}
          </Link>

          {/* Form card */}
          <div className="doctor-register-card" style={{
            background: "var(--surface-glass)",
            backdropFilter: 'blur(28px) saturate(200%)',
            WebkitBackdropFilter: 'blur(28px) saturate(200%)',
            borderRadius: '22px',
            border: "1px solid var(--border)",
            boxShadow: 'inset 0 1px 0 #fff, 0 4px 16px rgba(4,53,77,0.06), 0 24px 64px rgba(4,53,77,0.1), 0 48px 96px rgba(4,53,77,0.05)',
          }}>
            {/* Header */}
            <div style={{ marginBottom: '24px', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' }}>
              <div style={{ minWidth: 0 }}>
                <h1 style={{ fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '24px', fontWeight: 800, color: T.navy, letterSpacing: '-0.035em', lineHeight: 1.2, margin: '0 0 7px', overflowWrap: 'anywhere', hyphens: 'auto' }}>
                  {t('physicianRegistration')}
                </h1>
                <p style={{ fontSize: '14px', color: T.slate, lineHeight: 1.6, margin: 0, letterSpacing: '-0.01em' }}>
                  {t('createATestClinicianAccount')}
                </p>
              </div>
              <div style={{ width: '44px', height: '44px', borderRadius: '13px', background: `linear-gradient(135deg, ${T.blue} 0%, var(--primary-end) 100%)`, boxShadow: '0 3px 12px rgba(32,181,223,0.32), inset 0 1px 0 rgba(255,255,255,0.18)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Ico p={ICONS.steth} size={20} sw={1.25} color="#fff" />
              </div>
            </div>

            <StepProgress steps={stepNames} current={step} label={t('progressLabel')} />

            {/* Error banner */}
            {authError && (
              <div role="alert" style={{ padding: '12px 16px', borderRadius: '11px', background: "var(--danger-soft)", border: '1px solid rgba(220,38,38,0.25)', display: 'flex', gap: '10px', alignItems: 'flex-start', marginBottom: '20px' }}>
                <Ico p={ICONS.info} size={16} sw={1.75} color={T.red} />
                <span style={{ fontSize: '13px', color: '#991B1B', lineHeight: 1.4 }}>{authError}{accountExists && <AccountExistsActions signInHref='/auth/doctor/login' />}</span>
              </div>
            )}

            {/* Form */}
            <form noValidate onSubmit={handleSubmit} aria-label={t('physicianRegistration')} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {stepGroup(0, <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '12px' }}>
                  <Field label={t('firstName')} placeholder={t('firstNamePlaceholder')} value={draft.firstName} onChange={value => set('firstName', value)}
                    error={shown('firstName')} onBlur={() => touch('firstName')} autoComplete='given-name' />
                  <Field label={t('lastName')} placeholder={t('lastNamePlaceholder')} value={draft.lastName} onChange={value => set('lastName', value)}
                    error={shown('lastName')} onBlur={() => touch('lastName')} autoComplete='family-name' />
                </div>
                <Field label={t('middleName')} placeholder={t('optional')} value={draft.middleName} onChange={value => set('middleName', value)} optional autoComplete='additional-name' />
                <Field
                  label={t('username')}
                  placeholder="dr.john.doe"
                  value={draft.username}
                  onChange={value => { set('username', value.toLowerCase()); setUsernameAvailable(null); setUsernameChecking(false) }}
                  icon={ICONS.user}
                  error={shown('username')}
                  hint={usernameChecking ? t('usernameChecking') : usernameAvailable ? t('usernameAvailable') : t('usernameHint')}
                  success={usernameAvailable === true && !shown('username')}
                  onBlur={() => touch('username')}
                  autoComplete="username"
                  optional
                />
                {social && (
                  <div role="status" style={{ padding: '12px 14px', borderRadius: '12px', background: 'var(--primary-soft)', border: '1px solid var(--primary-border)', fontSize: '14px', lineHeight: 1.5, color: 'var(--text)', display: 'grid', gap: '6px' }}>
                    <span>{emailLocked ? t('socialVerified', { provider: providerName }) : t('socialUnverified', { provider: providerName })}</span>
                    <button type="button" onClick={() => { void cancelSocialRegistration(); setSocial(null) }} style={{ justifySelf: 'start', minHeight: 36, padding: 0, background: 'none', border: 'none', color: 'var(--link)', fontWeight: 700, cursor: 'pointer' }}>{t('socialCancel', { provider: providerName })}</button>
                  </div>
                )}
                <Field label={t('emailAddress')} placeholder="doctor@example.com" type="email" value={draft.email} onChange={emailLocked ? () => {} : value => set('email', value)}
                  icon={ICONS.ema} error={shown('email')} onBlur={() => touch('email')} autoComplete="email" disabled={emailLocked} />
                <Field label={t('password')} placeholder={t('createAStrongPassword')} type={showPassword ? 'text' : 'password'} value={draft.password} onChange={value => set('password', value)}
                  icon={ICONS.lock} rightSlot={pwToggle} error={shown('password')} hint={t('valPassword')} onBlur={() => touch('password')} autoComplete="new-password" />
                {draft.password && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px', borderRadius: '8px', background: passStrength.color ? `${passStrength.color}15` : "var(--surface-hover)" }}>
                    <div style={{ flex: 1, height: '4px', borderRadius: '2px', background: "var(--surface-hover)", overflow: 'hidden' }}>
                      <div style={{ width: `${(passStrength.score / 5) * 100}%`, height: '100%', background: passStrength.color || T.slate2, transition: 'all 0.3s ease' }} />
                    </div>
                    <span style={{ fontSize: "13px", fontWeight: 600, color: passStrength.color || T.slate2, minWidth: '50px' }}>{passStrength.label ? t(passStrength.label) : ''}</span>
                  </div>
                )}
              </>)}

              {stepGroup(1, <>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(84px, 110px) minmax(0, 1fr)', gap: '12px' }}>
                  <Field label={t('countryCode')} placeholder="+49" value={draft.countryCode} onChange={value => set('countryCode', value)}
                    error={shown('countryCode')} onBlur={() => touch('countryCode')} autoComplete='tel-country-code' inputMode='tel' />
                  <Field label={t('phoneNumber')} hint={t('phoneHint')} placeholder="1234567890" value={draft.phone} onChange={value => set('phone', value)}
                    error={shown('phone')} onBlur={() => touch('phone')} autoComplete='tel-national' inputMode='numeric' />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '12px' }}>
                  <Field label={t('dateOfBirth')} placeholder={t('selectDateOfBirth')} type="date" value={draft.dateOfBirth} onChange={value => set('dateOfBirth', value)}
                    error={shown('dateOfBirth')} onBlur={() => touch('dateOfBirth')} autoComplete='bday' />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label htmlFor={`${id}-gender`} style={labelStyle}>{t('gender')} {t('requiredSuffix')}</label>
                    <select id={`${id}-gender`} required aria-invalid={Boolean(genderError)} aria-describedby={genderError ? `${id}-gender-error` : undefined}
                      value={draft.gender} onChange={e => set('gender', e.target.value)} onBlur={() => touch('gender')} autoComplete='sex' style={selectStyle(Boolean(genderError), Boolean(draft.gender))}>
                      <option value="">{t('selectGender')}</option>
                      <option value="Male">{t('male')}</option>
                      <option value="Female">{t('female')}</option>
                      <option value="Other">{t('other')}</option>
                    </select>
                    {genderError && <p id={`${id}-gender-error`} className="field-error" style={{ margin: 0, fontSize: "13px", color: T.red, lineHeight: 1.4 }}>{genderError}</p>}
                  </div>
                </div>
              </>)}

              {stepGroup(2, <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label htmlFor={`${id}-specialty`} style={labelStyle}>
                    {t('medicalSpecialty')}
                    <span style={{ fontSize: "13px", color: T.slate2, fontWeight: 400, marginLeft: '4px' }}>{t('optional')}</span>
                  </label>
                  <select id={`${id}-specialty`} value={draft.specialty} style={selectStyle(false, Boolean(draft.specialty))}
                    onChange={e => { const value = e.target.value; setDraft(current => ({ ...current, specialty: value, customSpecialty: value === 'OTHER' ? current.customSpecialty : '' })) }}>
                    <option value="">{t('selectSpecialtyOptional')}</option>
                    {SPECIALTIES.map(([value, key]) => <option key={value} value={value}>{t(key)}</option>)}
                    <option value="OTHER">{t('otherSpecifyBelow')}</option>
                  </select>
                  {draft.specialty === 'OTHER' && (
                    <Field label={t('pleaseSpecifyYourSpecialty')} error={shown('customSpecialty')} placeholder={t('eGSportsMedicinePalliative')}
                      value={draft.customSpecialty} onChange={value => set('customSpecialty', value)} onBlur={() => touch('customSpecialty')} />
                  )}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '12px' }}>
                  <Field label={t('yearsOfExperience')} error={shown('experienceYears')} hint={t('experienceHint')} placeholder={t('experiencePlaceholder')}
                    value={draft.experienceYears} onChange={value => set('experienceYears', value)} onBlur={() => touch('experienceYears')} optional inputMode='numeric' />
                  <Field label={t('licenseNumber')} placeholder={t('medicalLicenseNumber')} value={draft.licenseNumber} onChange={value => set('licenseNumber', value)} optional />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Checkbox checked={draft.isIndependent} onChange={() => set('isIndependent', !draft.isIndependent)}>{t('iAmAnIndependentPractitioner')}</Checkbox>
                </div>

                <section aria-labelledby={`${id}-summary`} style={{ padding: '14px 16px', borderRadius: '12px', border: '1px solid var(--border)', background: 'var(--surface-subtle, rgba(4,53,77,0.03))' }}>
                  <h3 id={`${id}-summary`} style={{ margin: '0 0 8px', fontSize: '13px', fontWeight: 700, color: T.navy }}>{t('summaryTitle')}</h3>
                  <dl style={{ margin: 0, display: 'grid', gap: '6px' }}>
                    {summary.map(item => (
                      <div key={item.label} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center', gap: '4px 12px' }}>
                        <div style={{ minWidth: 0 }}>
                          <dt style={{ fontSize: '12.5px', color: T.slate2 }}>{item.label}</dt>
                          <dd style={{ margin: 0, fontSize: '13.5px', fontWeight: 600, color: T.navy, overflowWrap: 'anywhere' }}>{item.value}</dd>
                        </div>
                        <button type='button' onClick={() => goTo(item.step)} aria-label={t('summaryChange', { item: item.label })}
                          style={{ minHeight: '36px', padding: '0 4px', background: 'none', border: 'none', color: 'var(--link)', fontFamily: 'inherit', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
                          {t('change')}
                        </button>
                      </div>
                    ))}
                  </dl>
                </section>

                <div style={{ padding: '16px', borderRadius: '12px', background: 'rgba(32,181,223,0.04)', border: consentError ? '1px solid rgba(220,38,38,0.45)' : '1px solid rgba(32,181,223,0.12)' }}>
                  <Checkbox checked={draft.consent} onChange={() => { set('consent', !draft.consent); setAuthError('') }} invalid={Boolean(consentError)} describedBy={consentError ? `${id}-consent-error` : undefined}>
                    {t('iWillUseSyntheticInformation')} <Link href="/terms" style={{ color: T.link, textDecoration: 'underline' }}>{t('termsOfService')}</Link> {t('and')} <Link href="/privacy" style={{ color: T.link, textDecoration: 'underline' }}>{t('privacyPolicy')}</Link> {t('areAwaitingApprovalThisDoes')}
                  </Checkbox>
                </div>
                {consentError && <p id={`${id}-consent-error`} className="field-error" role="alert" style={{ margin: 0 }}>{consentError}</p>}
              </>)}

              <div style={{ display: 'grid', gridTemplateColumns: step > 0 ? 'auto minmax(0, 1fr)' : 'minmax(0, 1fr)', gap: '12px' }}>
                {step > 0 && (
                  <button type="button" onClick={() => { setAuthError(''); setAccountExists(false); goTo(step - 1) }} style={backButton}>
                    <Ico p={ICONS.arrowSm} size={14} sw={2} style={{ transform: 'rotate(180deg)' }} />
                    {t('previousStep')}
                  </button>
                )}
                <button type="submit" disabled={loading} style={primaryButton}>
                  {step < DOCTOR_STEPS.length - 1 ? t('continue') : loading ? t('creatingAccount') : t('createPhysicianAccount')}
                  {!loading && <Ico p={ICONS.arrowFwd} size={15} sw={2.2} />}
                </button>
              </div>
            </form>

            {/* Sign in link */}
            <p style={{ textAlign: 'center', fontSize: '13.5px', color: T.slate2, margin: '24px 0 0', letterSpacing: '-0.01em' }}>
              {t('alreadyHaveAccount')}{' '}
              <Link href="/auth/doctor/login" style={{ color: T.link, fontWeight: 700, textDecoration: 'none' }}>
                {t('signIn')}
              </Link>
            </p>
            <PortalSwitch current='physicians' mode='signUp' />
          </div>
        </div>
      </main>
    </div>
  )
}
