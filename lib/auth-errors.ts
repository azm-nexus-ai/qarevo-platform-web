'use client'
import { useCallback } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ApiError, getApiErrorDetail } from './api'

/** The structured parts of an API error, without leaking free text into the UI. */
export type ApiErrorInfo = { status: number | null; code: string | null; retryAfter: number | null; attemptsRemaining: number | null; approvalPending: boolean }

export function apiErrorInfo(error: unknown): ApiErrorInfo {
  const info: ApiErrorInfo = { status: null, code: null, retryAfter: null, attemptsRemaining: null, approvalPending: false }
  if (!(error instanceof ApiError)) return info
  info.status = error.status
  try {
    const detail = (JSON.parse(error.body) as { detail?: unknown })?.detail
    if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
      const value = detail as Record<string, unknown>
      if (typeof value.error_code === 'string' && /^[A-Z_]{3,60}$/.test(value.error_code)) info.code = value.error_code
      if (Number.isInteger(value.retry_after_seconds) && (value.retry_after_seconds as number) > 0) info.retryAfter = value.retry_after_seconds as number
      if (Number.isInteger(value.lock_duration_seconds) && !info.retryAfter) info.retryAfter = value.lock_duration_seconds as number
      if (Number.isInteger(value.attempts_remaining)) info.attemptsRemaining = value.attempts_remaining as number
      info.approvalPending = value.approval_pending === true
    }
  } catch { /* non-JSON bodies are never shown */ }
  return info
}

const CODES: Record<string, string> = {
  CODE_INVALID: 'codeInvalid', RECOVERY_CODE_INVALID: 'recoveryCodeInvalid', USE_AUTHENTICATOR_APP: 'useAuthenticatorApp', CODE_SPENT: 'codeSpent', CODE_EXPIRED: 'codeExpired', CODE_REPLACED: 'codeReplaced',
  CODE_USED: 'codeUsed', CODE_MISSING: 'codeMissing', CODE_ATTEMPTS_LOCKED: 'codeAttemptsLocked',
  CODE_RESEND_COOLDOWN: 'codeResendCooldown', CODE_SEND_LIMIT: 'codeSendLimit', EMAIL_DELIVERY_UNAVAILABLE: 'emailDeliveryUnavailable',
  EMAIL_ALREADY_VERIFIED: 'emailAlreadyVerified', EMAIL_VERIFICATION_LOCKED: 'codeSendLimit', LINK_REPLACED: 'linkReplaced',
  LINK_USED: 'linkUsed', LINK_EXPIRED: 'linkExpired', LINK_INVALID: 'linkInvalid', TOO_MANY_LOGIN_ATTEMPTS: 'tooManyLoginAttempts',
  ACCOUNT_NOT_ACTIVE: 'accountNotActive', EMAIL_VERIFICATION_PENDING: 'emailVerificationPending',
  CLINICIAN_APPROVAL_REQUIRED: 'clinicianApprovalRequired', MFA_EMAIL_RESEND_FAILED: 'resendFailed',
  // Registration with an email that already has an account (no role is named).
  ACCOUNT_EXISTS: 'accountExists', USERNAME_TAKEN: 'usernameTaken', ROLE_NOT_AVAILABLE: 'roleNotAvailable',
  EMAIL_VERIFICATION_FAILED: 'verificationResendFailed', EMAIL_VERIFICATION_NOT_PENDING: 'verificationNotPending',
  SOCIAL_ACCOUNT_EXISTS: 'socialAccountExists', SOCIAL_EMAIL_MISMATCH: 'socialEmailMismatch',
  SOCIAL_IDENTITY_IN_USE: 'socialIdentityInUse', SOCIAL_TICKET_INVALID: 'socialTicketInvalid',
  // Practice sign-in, registration and invitations (API practice_auth / practices).
  PRACTICE_CODE_INVALID: 'practiceCodeInvalid', PRACTICE_SIGNIN_LIMITED: 'rateLimited', PRACTICE_REGISTRATION_LIMITED: 'rateLimited',
  PASSWORD_POLICY: 'passwordPolicy', PRACTICE_REGISTRATION_INCOMPLETE: 'practiceRegistrationIncomplete',
  PRACTICE_SESSION_ENDED: 'sessionExpired', PRACTICE_SESSION_INVALID: 'sessionExpired', PRACTICE_AUTH_REQUIRED: 'sessionExpired',
  PRACTICE_SESSION_NOT_FOUND: 'sessionExpired', PRACTICE_MEMBERSHIP_REQUIRED: 'practiceMembershipRequired',
  PRACTICE_WORKSPACE_DISABLED: 'serviceUnavailable', PRACTICE_ROLE_CONFLICT: 'practiceRoleConflict',
  PRACTICE_IDENTITY_REVIEW: 'practiceIdentityReview', PRACTICE_IDENTITY_UNVERIFIED: 'practiceIdentityUnverified',
  PRACTICE_OWNER_NAME_REQUIRED: 'practiceOwnerNameRequired', PRACTICE_CLINICIAN_REQUIRED: 'practiceClinicianRequired',
  PRACTICE_INVITATION_OTHER_IDENTITY: 'practiceInvitationOtherIdentity', PRACTICE_SUSPENDED: 'practiceSuspended',
  PRACTICE_INVITATION_INVALID: 'practiceInvitationInvalid', PRACTICE_RECORD_CHANGED: 'practiceRecordChanged',
}

/** Localised message for an authentication error, with waits and remaining tries. */
export function useAuthErrorMessage() {
  const t = useTranslations('authErrors')
  // Stable per language: callers keep it in effect and callback dependencies.
  return useCallback((error: unknown, fallback: 'signIn' | 'code' | 'generic' = 'generic') => {
    const wait = (seconds: number | null) => {
      const value = Math.max(1, seconds ?? 60)
      return value < 90 ? t('waitSeconds', { count: value }) : t('waitMinutes', { count: Math.ceil(value / 60) })
    }
    const info = apiErrorInfo(error)
    const key = info.code ? CODES[info.code] : undefined
    if (key === 'codeInvalid' && info.attemptsRemaining !== null) return t('codeInvalid', { count: info.attemptsRemaining })
    if (key === 'emailAlreadyVerified' && info.approvalPending) return t('emailAlreadyVerifiedApproval')
    if (key) return t(key, { wait: wait(info.retryAfter), count: info.attemptsRemaining ?? 0 })
    if (info.status === 401) return fallback === 'signIn' ? t('invalidCredentials') : t('sessionExpired')
    if (info.status === 429) return t('rateLimited', { wait: wait(info.retryAfter) })
    if (info.status === 503) return t('serviceUnavailable')
    if (info.status === null) return t('network')
    return fallback === 'code' ? t('codeNotAccepted') : t('generic')
  }, [t])
}

/**
 * Localised message for any API failure in a portal action: a known code is translated, a plain
 * English API message is shown only in the English interface, and otherwise the status decides.
 * The German interface never shows untranslated API text.
 */
export function useApiErrorMessage() {
  const describe = useAuthErrorMessage(), english = useLocale().startsWith('en')
  return useCallback((error: unknown, englishDetail: string | null) => {
    const info = apiErrorInfo(error)
    if (info.code && CODES[info.code]) return describe(error)
    if (info.status !== null && english && englishDetail) return englishDetail
    return describe(error)
  }, [describe, english])
}

/** API refusal codes a patient can meet while booking, mapped to `refusals` messages. */
const REFUSALS: Record<string, string> = {
  BOOKING_TIME_PAST: 'bookingTimePast', BOOKING_TIME_TAKEN: 'bookingTimeTaken', BOOKING_CONFLICTS_EXISTING: 'bookingConflictsExisting',
  EPISODE_ALREADY_BOOKED: 'episodeAlreadyBooked', BOOKING_CHANGED: 'bookingChanged', BOOKING_SERVICE_UNAVAILABLE: 'bookingServiceUnavailable',
  TREATING_ENTITY_NOT_BOOKABLE: 'treatingEntityNotBookable', TREATING_ENTITY_REQUIRED: 'treatingEntityRequired',
  SELF_PAY_PRICE_CONFIRMATION_REQUIRED: 'selfPayPriceConfirmationRequired',
}

/**
 * The reason for a known API refusal in the reader's language, or null for any other error. English
 * keeps the API's own wording (it can be more specific); German uses the translation.
 */
export function useRefusalMessage() {
  const t = useTranslations('refusals'), english = useLocale().startsWith('en')
  return useCallback((error: unknown): string | null => {
    const code = apiErrorInfo(error).code
    const key = code ? REFUSALS[code] : undefined
    if (!key) return null
    return (english && getApiErrorDetail(error)) || t(key)
  }, [t, english])
}
