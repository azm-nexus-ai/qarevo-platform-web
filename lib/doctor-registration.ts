/** Physician registration in three steps: what each step asks and the rules each field follows. The API checks them again. */
export type DoctorDraft = {
  firstName: string; middleName: string; lastName: string; username: string; email: string; password: string
  countryCode: string; phone: string; dateOfBirth: string; gender: string
  specialty: string; customSpecialty: string; experienceYears: string; licenseNumber: string; isIndependent: boolean; consent: boolean
}
export type DoctorField = 'firstName' | 'lastName' | 'username' | 'email' | 'password' | 'countryCode' | 'phone' | 'dateOfBirth' | 'gender' | 'customSpecialty' | 'experienceYears' | 'consent'

/** Account, then contact and person, then practice and consent. */
export const DOCTOR_STEPS: readonly (readonly DoctorField[])[] = [
  ['firstName', 'lastName', 'username', 'email', 'password'],
  ['countryCode', 'phone', 'dateOfBirth', 'gender'],
  ['customSpecialty', 'experienceYears', 'consent'],
]
export const stepOf = (field: DoctorField) => DOCTOR_STEPS.findIndex(fields => fields.includes(field))

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const USERNAME_RE = /^[a-z0-9._-]+$/
export const COUNTRY_CODE_RE = /^\+[1-9]\d{0,2}$/
export const PHONE_RE = /^\d{4,14}$/
export const strongPassword = (password: string) => password.length >= 8 && password.length <= 128 &&
  /[a-z]/.test(password) && /[A-Z]/.test(password) && /[0-9]/.test(password) && /[^a-zA-Z0-9\s]/.test(password)

export const emptyDoctorDraft = (): DoctorDraft => ({
  firstName: '', middleName: '', lastName: '', username: '', email: '', password: '', countryCode: '+49', phone: '', dateOfBirth: '', gender: '',
  specialty: '', customSpecialty: '', experienceYears: '', licenseNumber: '', isIndependent: false, consent: false,
})

/** The message key (auth.doctorRegister) for every field that is wrong; `today` is YYYY-MM-DD. */
export function doctorErrors(draft: DoctorDraft, context: { today: string; usernameAvailable: boolean | null }): Partial<Record<DoctorField, string>> {
  const errors: Partial<Record<DoctorField, string>> = {}
  if (!draft.firstName.trim()) errors.firstName = 'valFirstName'
  if (!draft.lastName.trim()) errors.lastName = 'valLastName'
  const username = draft.username.trim().toLowerCase()
  if (username && !USERNAME_RE.test(username)) errors.username = 'valUsernameChars'
  else if (username && username.length < 3) errors.username = 'valUsernameLength'
  else if (username && context.usernameAvailable === false) errors.username = 'valUsernameTaken'
  if (!EMAIL_RE.test(draft.email.trim())) errors.email = 'valEmail'
  if (!strongPassword(draft.password)) errors.password = 'valPassword'
  if (!COUNTRY_CODE_RE.test(draft.countryCode.trim())) errors.countryCode = 'valCountryCode'
  if (!PHONE_RE.test(draft.phone.trim())) errors.phone = 'valPhone'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.dateOfBirth) || draft.dateOfBirth >= context.today) errors.dateOfBirth = 'valBirthDate'
  if (!draft.gender.trim()) errors.gender = 'valGender'
  if (draft.specialty === 'OTHER' && draft.customSpecialty.trim().length < 2) errors.customSpecialty = 'valSpecialty'
  const years = draft.experienceYears.trim()
  if (years && (!/^\d{1,2}$/.test(years) || Number(years) > 80)) errors.experienceYears = 'valExperience'
  if (!draft.consent) errors.consent = 'acknowledgeTheDevelopmentTestConditions'
  return errors
}

export const stepHasErrors = (errors: Partial<Record<DoctorField, string>>, step: number) => (DOCTOR_STEPS[step] ?? []).some(field => errors[field])
/** The first step that still has a mistake, or -1 when everything is in order. */
export const firstStepWithErrors = (errors: Partial<Record<DoctorField, string>>) => DOCTOR_STEPS.findIndex((_, step) => stepHasErrors(errors, step))

/** Which field and step hold what the API refused, so the person lands where they can fix it. */
export function registerErrorField(code: string | null, detail: string): DoctorField | null {
  const text = detail.toLowerCase()
  if (code === 'USERNAME_TAKEN') return 'username'
  if (code === 'ACCOUNT_EXISTS' || code?.startsWith('SOCIAL_') || text.includes('email')) return 'email'
  if (text.includes('username')) return 'username'
  if (code === 'PASSWORD_POLICY' || text.includes('password')) return 'password'
  if (text.includes('country code')) return 'countryCode'
  if (text.includes('phone')) return 'phone'
  if (text.includes('birth')) return 'dateOfBirth'
  if (text.includes('gender')) return 'gender'
  if (text.includes('specialty')) return 'customSpecialty'
  if (text.includes('experience')) return 'experienceYears'
  return null
}

export function doctorRegisterPayload(draft: DoctorDraft) {
  const years = draft.experienceYears.trim()
  return {
    first_name: draft.firstName.trim(), middle_name: draft.middleName.trim() || undefined, last_name: draft.lastName.trim(),
    username: draft.username.trim().toLowerCase() || undefined, email: draft.email.trim().toLowerCase(), password: draft.password,
    phone: draft.phone.trim(), country_code: draft.countryCode.trim(), date_of_birth: draft.dateOfBirth, gender: draft.gender,
    specialty: (draft.specialty === 'OTHER' ? draft.customSpecialty.trim() : draft.specialty) || undefined, experience_years: years ? Number(years) : undefined,
    license_number: draft.licenseNumber.trim() || undefined, is_independent: draft.isIndependent,
    // Marketing is opt-in only; registration never assumes it.
    consents: { terms_privacy: true, telehealth: true, marketing: false },
  }
}
