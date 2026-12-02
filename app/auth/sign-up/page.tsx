'use client'

import { useTranslations } from 'next-intl'

type Translate = ReturnType<typeof useTranslations>
import { useEffect, useState, useId } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { T } from '@/lib/tokens'
import { ICONS } from '@/constants/icons'
import Ico from '@/components/ui/Ico'
import { clearPortalSession, getApiErrorDetail, registerPatient } from '@/lib/api'
import AccountExistsActions from '@/components/auth/AccountExistsActions'
import { cancelSocialRegistration, clearSocialProfile, readSocialProfile, type SocialProfile } from '@/lib/social-auth'
import { getOnboarding, onboardingPath } from '@/lib/patient-onboarding'
import { apiErrorInfo, useAuthErrorMessage } from '@/lib/auth-errors'
import { storeSignupEmail } from '@/lib/signup-context'
import { usePortalAction } from '@/lib/portal-action'
import PortalSwitch from '@/components/marketing/PortalSwitch'
import RegistrationPanel from '@/components/marketing/RegistrationPanel'

// ─── Page background ──────────────────────────────────────────────────────────

const PAGE_BG = [
  'radial-gradient(ellipse 70% 55% at 15% 10%,  rgba(32,181,223,0.08)  0%, transparent 55%)',
  'radial-gradient(ellipse 55% 50% at 88% 20%,  rgba(32,181,223,0.06)  0%, transparent 52%)',
  'radial-gradient(ellipse 80% 60% at 50% 100%, rgba(52,140,234,0.06) 0%, transparent 58%)',
  'var(--canvas)',
].join(', ')

// ─── Password strength ────────────────────────────────────────────────────────

function getStrength(pw: string, t: Translate) {
  const checks = {
    length: pw.length >= 8,
    upper: /[A-Z]/.test(pw),
    number: /[0-9]/.test(pw),
    special: /[!@#$%^&*()_+\-=\[\]{}|;':",.<>?/]/.test(pw),
    noCommon: !/(password|123456|qwerty|admin)/i.test(pw),
  }
  const score = Object.values(checks).filter(Boolean).length
  const levels = ['', t('weak'), t('fair'), t('good'), t('strong'), t('excellent')]
  const colors = ['', T.red, T.amber, '#2563EB', T.green, T.green]
  return { checks, score, label: levels[score] ?? '', color: colors[score] ?? T.slate2 }
}

// ─── Shared input primitive ────────────────────────────────────────────────────

interface FieldProps {
  label: string
  placeholder: string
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
}

function Field({ label, placeholder, type = 'text', value, onChange, error, hint, success, optional, autoComplete, icon, rightSlot, disabled, onBlur }: FieldProps) {
  const t = useTranslations('auth.signUp')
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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <label htmlFor={id} style={{ fontSize: '13px', fontWeight: 600, color: T.navy, letterSpacing: '-0.01em' }}>
          {label}
        </label>
        {optional && <span style={{ fontSize: "13px", color: T.slate2, fontWeight: 400 }}>{t('optional')}</span>}
      </div>
      <div style={{ position: 'relative' }}>
        {hasLeft && (
          <span style={{ position: 'absolute', left: '13px', top: '50%', transform: 'translateY(-50%)', color: focused ? T.link : T.slate2, display: 'flex', transition: 'color 0.15s', pointerEvents: 'none' }}>
            <Ico p={icon!} size={14} sw={1.75} />
          </span>
        )}
        <input
          id={id}
          type={type}
          value={value}
          placeholder={placeholder}
          autoComplete={autoComplete}
          disabled={disabled}
          onChange={e => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); onBlur?.() }}
          style={{
            width: '100%',
            padding: `11px ${hasRight ? '40px' : '14px'} 11px ${hasLeft ? '38px' : '14px'}`,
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
            opacity: disabled ? 0.5 : 1,
          }}
        />
        {(rightSlot || success || error) && (
          <span style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', display: 'flex', alignItems: 'center' }}>
            {rightSlot
              ? rightSlot
              : success
                ? <Ico p={ICONS.check} size={14} sw={2.5} color={T.green} />
                : <Ico p={ICONS.info} size={14} sw={1.75} color={T.red} />}
          </span>
        )}
      </div>
      {(error || hint) && (
        <p style={{ margin: 0, fontSize: "13px", color: error ? T.red : T.slate2, lineHeight: 1.4, letterSpacing: '-0.005em' }}>
          {error ?? hint}
        </p>
      )}
    </div>
  )
}

// ─── Password field ────────────────────────────────────────────────────────────

function PasswordField({ label, value, onChange, error, showStrength, confirm }: {
  label: string; value: string; onChange: (v: string) => void
  error?: string; showStrength?: boolean; confirm?: string
}) {
  const t = useTranslations('auth.signUp')
  const [show, setShow] = useState(false)
  const strength = showStrength ? getStrength(value, t) : null
  const isMatch = confirm !== undefined ? value === confirm && value.length > 0 : undefined

  const toggle = (
    <button
      type="button"
      onClick={() => setShow(s => !s)}
      style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '5px', margin: '-5px', color: T.slate2, display: 'flex', alignItems: 'center' }}
      aria-label={show ? t('hidePassword') : t('showPassword')}
    >
      <Ico p={show ? ICONS.eyeOff : ICONS.eye} size={14} sw={1.75} />
    </button>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <Field
        label={label}
        placeholder="••••••••••••"
        type={show ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        error={error}
        success={isMatch}
        icon={ICONS.lock}
        rightSlot={!error && !isMatch ? toggle : undefined}
        autoComplete={showStrength ? 'new-password' : 'current-password'}
      />
      {showStrength && value.length > 0 && strength && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {/* Strength bar */}
          <div style={{ display: 'flex', gap: '3px', alignItems: 'center' }}>
            {[1, 2, 3, 4, 5].map(i => (
              <div key={i} style={{ flex: 1, height: '3px', borderRadius: '100px', background: i <= strength.score ? strength.color : "var(--surface-hover)", transition: 'background 0.2s' }} />
            ))}
            <span style={{ marginLeft: '8px', fontSize: "13px", fontWeight: 700, color: strength.color, minWidth: '60px' }}>{strength.label}</span>
          </div>
          {/* Requirement pills */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {[
              { key: 'length', label: t('n8Chars') },
              { key: 'upper', label: t('uppercase') },
              { key: 'number', label: t('number') },
              { key: 'special', label: t('symbol') },
            ].map(({ key, label }) => {
              const met = strength.checks[key as keyof typeof strength.checks]
              return (
                <span key={key} style={{
                  display: 'inline-flex', alignItems: 'center', gap: '4px',
                  padding: '3px 9px', borderRadius: '100px', fontSize: "13px", fontWeight: 600,
                  background: met ? 'rgba(9,173,112,0.1)' : "var(--surface-hover)",
                  color: met ? T.green : T.slate2, letterSpacing: '-0.005em',
                  transition: 'all 0.18s',
                }}>
                  {met
                    ? <Ico p={ICONS.check} size={9} sw={3} color={T.green} />
                    : <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: "var(--surface-hover)", display: 'inline-block' }} />}
                  {label}
                </span>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Checkbox ──────────────────────────────────────────────────────────────────

function Checkbox({ checked, onChange, children, error }: { checked: boolean; onChange: () => void; children: React.ReactNode; error?: boolean }) {
  const labelId = useId()
  // The sentence names the box; clicking it ticks the box too, except on its links.
  const fromText = (event: React.MouseEvent<HTMLSpanElement>) => { if (!(event.target as HTMLElement).closest('a')) onChange() }
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: 'pointer', userSelect: 'none' }}>
      <div
        role="checkbox"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-invalid={error || undefined}
        tabIndex={0}
        onClick={onChange}
        onKeyDown={event => { if (event.key === ' ') { event.preventDefault(); onChange() } }}
        style={{
          marginTop: '1px', width: '17px', height: '17px', borderRadius: '5px', flexShrink: 0,
          border: `1.5px solid ${error ? T.red : checked ? T.blue : "var(--border)"}`,
          background: checked ? T.blue : "var(--surface)",
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'all 0.14s', boxShadow: checked ? '0 1px 4px rgba(32,181,223,0.25)' : 'none',
        }}
      >
        {checked && <Ico p={ICONS.check} size={9} sw={3} color="#fff" />}
      </div>
      <span id={labelId} onClick={fromText} style={{ fontSize: '13px', color: T.slate, lineHeight: 1.55, letterSpacing: '-0.005em' }}>{children}</span>
    </div>
  )
}

// ─── Decorative left column ────────────────────────────────────────────────────

const PHONE_RE = /^\+?[0-9\s\-().]{6,20}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function SignUpPage() {
  const t = useTranslations('auth.signUp')
  const router = useRouter()

  const [form, setForm] = useState({
    firstName: '', lastName: '', email: '',
    password: '', confirmPassword: '',
    country: '', phone: '', referral: '',
  })
  const [touched, setTouched] = useState<Partial<Record<keyof typeof form, boolean>>>({})
  const [terms, setTerms] = useState(false)
  const [privacy, setPrivacy] = useState(false)
  const [marketing, setMarketing] = useState(false)
  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [accountExists, setAccountExists] = useState(false)
  // Continuing a Google/Microsoft/Apple sign-up: the provider's ticket stays in an
  // HttpOnly cookie; only the non-secret profile is used to pre-fill this form.
  const [social, setSocial] = useState<SocialProfile | null>(null)
  const errorMessage = useAuthErrorMessage()
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('social') !== '1') return
    const profile = readSocialProfile()
    if (!profile) return
    const timer = window.setTimeout(() => {
      setSocial(profile)
      setForm(current => ({ ...current, email: profile.email || current.email,
        firstName: current.firstName || profile.first_name, lastName: current.lastName || profile.last_name }))
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])
  const providerName = social ? { google: 'Google', microsoft: 'Microsoft', apple: 'Apple' }[social.provider] : ''
  const emailLocked = Boolean(social?.email_verified && social.email)
  const withoutProvider = async () => {
    await cancelSocialRegistration()
    setSocial(null)
  }

  const set = (k: keyof typeof form) => (v: string) => setForm(f => ({ ...f, [k]: v }))
  const touch = (k: keyof typeof form) => setTouched(previous => ({ ...previous, [k]: true }))

  // Validation
  const errors = {
    firstName: touched.firstName && !form.firstName.trim() ? t('valFirstName') : '',
    lastName: touched.lastName && !form.lastName.trim() ? t('valLastName') : '',
    email: touched.email && !EMAIL_RE.test(form.email) ? t('valEmail') : '',
    password: touched.password && form.password.length < 8 ? t('valPasswordLength') : '',
    confirmPassword: touched.confirmPassword && form.confirmPassword !== form.password ? t('valPasswordMatch') : '',
    country: touched.country && !form.country ? t('valCountry') : '',
    phone: touched.phone && form.phone && !PHONE_RE.test(form.phone) ? t('valPhone') : '',
  }

  const strength = getStrength(form.password, t)
  const isValid = !Object.values(errors).some(Boolean)
    && EMAIL_RE.test(form.email)
    && strength.score >= 3 && form.confirmPassword === form.password
    && terms && privacy

  const captureAction = usePortalAction()
  // Known API answers in the user's language; structured codes come first.
  function errorMessageFor(error: unknown) {
    const info = apiErrorInfo(error)
    if (info.code) return errorMessage(error)
    if (/email already registered/i.test(getApiErrorDetail(error) || '')) return t('emailRegistered')
    if (info.status === 422) return t('completeRequired')
    return errorMessage(error) || t('createFailed')
  }
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    setSubmitError('')
    setAccountExists(false)
    setTouched({ email: true, password: true, confirmPassword: true })
    if (!isValid) {
      setSubmitError(t('completeRequired'))
      return
    }

    setLoading(true)
    const action = captureAction()
    const email = form.email.trim().toLowerCase()
    try {
      const created = await registerPatient({
        email,
        password: form.password,
        consents: {
          terms_privacy: terms,
          telehealth: privacy,
          marketing,
        },
      })

      if (!action.isCurrent({ completedSession: created.browser_session })) return
      if (created.browser_session) {
        // The provider verified this address: the account is active and signed in.
        clearSocialProfile()
        const progress = await getOnboarding()
        if (!action.isCurrent({ completedSession: created.browser_session })) return
        router.replace(progress.complete ? '/patient/dashboard' : onboardingPath(progress.next_step))
        return
      }
      clearSocialProfile()
      clearPortalSession(action.portal)
      try {
        storeSignupEmail(email, action.portal)
      } catch {
        // Continue to verification even if session storage is unavailable.
      }
      // The account exists now, whatever the email did: the code step says whether a
      // code went out and offers a resend; a resumed registration is named as such.
      const query = new URLSearchParams()
      if (created.resumed || created.role_added) query.set('resumed', '1')
      if (created.code_sent === false && !created.code_recent) query.set('sent', '0')
      router.push(`/auth/verify-email${query.size ? `?${query}` : ''}`)
    } catch (error) {
      if (!action.isCurrent()) return
      setAccountExists(apiErrorInfo(error).code === 'ACCOUNT_EXISTS')
      setSubmitError(errorMessageFor(error))
    } finally {
      if (action.isCurrent()) setLoading(false)
    }
  }

  const agreementError = submitted && (!terms || !privacy)

  const submitMessage = submitError || (agreementError ? t('acceptTerms') : '')

  const clearSubmitError = () => {
    if (submitError) setSubmitError('')
  }

  const update = (k: keyof typeof form) => (v: string) => {
    clearSubmitError()
    set(k)(v)
  }

  const toggleTerms = () => {
    clearSubmitError()
    setTerms(value => !value)
  }

  const togglePrivacy = () => {
    clearSubmitError()
    setPrivacy(p => !p)
  }

  const toggleMarketing = () => {
    clearSubmitError()
    setMarketing(m => !m)
  }

  return (
    <main style={{ minHeight: '100vh', background: PAGE_BG, display: 'flex' }}>
      <style>{`
        * { box-sizing: border-box; }
        input::placeholder, textarea::placeholder { color: var(--text-muted); }
        select option { background: var(--surface); color: var(--text); }
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>

      <RegistrationPanel audience='patients' />

      {/* Right: form */}
      <div style={{ flex: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '48px 24px 64px', overflowY: 'auto' }}>
        <div style={{ width: '100%', maxWidth: '500px', minWidth: 0 }}>

          {/* Back link */}
          <Link href="/auth" style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: T.slate2, textDecoration: 'none', marginBottom: '28px', letterSpacing: '-0.01em' }}>
            <Ico p={ICONS.arrowSm} size={14} sw={2} style={{ transform: 'rotate(180deg)' }} />
            {t('back')}
          </Link>

          {/* Card */}
          <div style={{
            background: "var(--surface-glass)",
            backdropFilter: 'blur(28px) saturate(200%)',
            WebkitBackdropFilter: 'blur(28px) saturate(200%)',
            borderRadius: '22px',
            border: "1px solid var(--border)",
            boxShadow: 'inset 0 1px 0 #fff, 0 4px 16px rgba(4,53,77,0.06), 0 24px 64px rgba(4,53,77,0.1), 0 48px 96px rgba(4,53,77,0.06)',
            padding: 'clamp(22px, 6vw, 40px) clamp(18px, 5.5vw, 40px) clamp(22px, 5vw, 36px)',
          }}>
            {/* Header */}
            <div style={{ marginBottom: '28px' }}>
              <h1 style={{ fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", fontSize: '24px', fontWeight: 800, color: T.navy, letterSpacing: '-0.035em', lineHeight: 1.2, margin: '0 0 8px' }}>
                {t('createYourQarevoAccount')}
              </h1>
              <p style={{ fontSize: '14px', color: T.slate, lineHeight: 1.6, margin: 0, letterSpacing: '-0.01em' }}>
                {t('secureAccessToIntelligentHealthcare')}
              </p>
            </div>

            <form onSubmit={handleSubmit} noValidate>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

                {social && (
                  <div role="status" style={{ padding: '12px 14px', borderRadius: '12px', background: 'var(--primary-soft)', border: '1px solid var(--primary-border)', fontSize: '14px', lineHeight: 1.5, color: 'var(--text)', display: 'grid', gap: '6px' }}>
                    <span>{emailLocked ? t('socialVerified', { provider: providerName }) : t('socialUnverified', { provider: providerName })}</span>
                    <button type="button" onClick={() => void withoutProvider()} style={{ justifySelf: 'start', minHeight: 36, padding: 0, background: 'none', border: 'none', color: 'var(--link)', fontWeight: 700, cursor: 'pointer' }}>{t('socialCancel', { provider: providerName })}</button>
                  </div>
                )}
                {/* Email */}
                <Field
                  label={t('emailAddress')}
                  placeholder="emma@example.com"
                  type="email"
                  value={form.email}
                  onChange={update('email')}
                  error={errors.email}
                  success={EMAIL_RE.test(form.email)}
                  icon={ICONS.ema}
                  autoComplete="email"
                  disabled={emailLocked}
                  onBlur={() => touch('email')}
                />

                {/* Password + strength */}
                <div onBlur={() => touch('password')}>
                  <PasswordField
                    label={t('password')}
                    value={form.password}
                    onChange={update('password')}
                    error={errors.password}
                    showStrength
                  />
                </div>

                {/* Confirm password */}
                <div onBlur={() => touch('confirmPassword')}>
                  <PasswordField
                    label={t('confirmPassword')}
                    value={form.confirmPassword}
                    onChange={update('confirmPassword')}
                    error={errors.confirmPassword}
                    confirm={form.password}
                  />
                </div>

                {/* Agreements */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '16px', borderRadius: '12px', background: "var(--surface-hover)", border: `1px solid ${agreementError ? 'rgba(220,38,38,0.3)' : T.borderFaint}` }}>
                  <Checkbox checked={terms} onChange={toggleTerms} error={submitted && !terms}>
                    {t.rich('consentTerms', { link: chunks => <Link href="/terms" style={{ color: T.link, fontWeight: 600, textDecoration: 'none' }}>{chunks}</Link> })}
                  </Checkbox>
                  <Checkbox checked={privacy} onChange={togglePrivacy} error={submitted && !privacy}>
                    {t.rich('consentPrivacy', { link: chunks => <Link href="/privacy" style={{ color: T.link, fontWeight: 600, textDecoration: 'none' }}>{chunks}</Link> })}
                  </Checkbox>
                  <Checkbox checked={marketing} onChange={toggleMarketing} error={false}>
                    {t('storeMyOptionalTestMarketing')}
                  </Checkbox>
                </div>

                {submitMessage && (
                  <div
                    role="alert"
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '8px',
                      padding: '11px 12px',
                      borderRadius: '12px',
                      background: 'rgba(254,242,242,0.9)',
                      border: '1px solid rgba(220,38,38,0.22)',
                      color: T.red,
                      fontSize: '13px',
                      lineHeight: 1.45,
                    }}
                  >
                    <Ico p={ICONS.info} size={14} sw={1.9} color={T.red} style={{ marginTop: '2px', flexShrink: 0 }} />
                    <span>{submitMessage}{accountExists && <AccountExistsActions signInHref='/auth/sign-in' />}</span>
                  </div>
                )}

                {/* Submit */}
                <SubmitButton loading={loading} disabled={false} />

                {/* Sign-in link */}
                <p style={{ textAlign: 'center', fontSize: '13.5px', color: T.slate2, margin: '4px 0 0', letterSpacing: '-0.01em' }}>
                  {t('alreadyHaveAccount')}{' '}
                  <Link href="/auth/sign-in" style={{ color: T.link, fontWeight: 700, textDecoration: 'none' }}>{t('signIn')}</Link>
                </p>
                <PortalSwitch current='patients' mode='signUp' />
              </div>
            </form>


            {/* Trust row */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '16px', marginTop: '24px', paddingTop: '20px', borderTop: "1px solid var(--border)", flexWrap: 'wrap' }}>
              {[
                { icon: ICONS.lock, label: t('syntheticDataOnly') },
                { icon: ICONS.shield, label: t('developmentPreview') },
                { icon: ICONS.check, label: t('testAccounts') },
              ].map(({ icon, label }) => (
                <div key={label} style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <Ico p={icon} size={12} sw={1.75} color={T.slate2} />
                  <span style={{ fontSize: "13px", fontWeight: 500, color: T.slate2 }}>{label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}

// ─── Submit button ─────────────────────────────────────────────────────────────

function SubmitButton({ loading, disabled, onClick }: { loading: boolean; disabled: boolean; onClick?: () => void
}) {
  const t = useTranslations('auth.signUp')
  const [h, setH] = useState(false)
  return (
    <button
      type="submit"
      disabled={disabled || loading}
      onMouseEnter={() => setH(true)}
      onMouseLeave={() => setH(false)}
      onClick={onClick}
      style={{
        width: '100%', padding: '14px 20px', borderRadius: '13px', border: 'none',
        background: loading || disabled
          ? 'rgba(32,181,223,0.5)'
          : h ? 'linear-gradient(135deg,var(--primary-end) 0%,#0F47B8 100%)'
            : `linear-gradient(135deg,${T.blue} 0%,var(--primary-end) 100%)`,
        color: '#fff', fontFamily: 'inherit', fontSize: '15px', fontWeight: 700,
        letterSpacing: '-0.02em', cursor: loading || disabled ? 'not-allowed' : 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
        transition: 'all 0.15s ease',
        boxShadow: loading || disabled ? 'none' : h
          ? '0 8px 24px rgba(32,181,223,0.42)'
          : '0 3px 10px rgba(32,181,223,0.32), inset 0 1px 0 rgba(255,255,255,0.14)',
        transform: h && !disabled && !loading ? 'translateY(-1px)' : 'none',
      }}
    >
      {loading
        ? <><span style={{ width: '15px', height: '15px', border: '2px solid rgba(255,255,255,0.35)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.7s linear infinite', display: 'inline-block' }} /> {t('creatingAccount')}</>
        : <>{t('createAccount')} <Ico p={ICONS.arrowFwd} size={15} sw={2.2} /></>}
    </button>
  )
}
