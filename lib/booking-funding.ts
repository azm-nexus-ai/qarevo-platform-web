// How a booking will be paid for, decided from the patient's own saved
// insurance, never from the doctor's list of accepted billing options.
// Saved details are patient-reported and unverified; they only choose the route.

export type FundingRoute = 'GKV' | 'PKV' | 'SELF_PAY'

export type BookingFunding = {
  route: FundingRoute
  /** Value the Clinical Workflow Service stores on the episode. */
  episodeInsuranceType: 'statutory' | 'private' | 'self_pay'
  insurer: string
  /** True when no usable insurer is on file, so self-pay must be confirmed. */
  needsSelfPayConfirmation: boolean
}

type SavedInsurance = { insurance_type?: unknown; insurance_provider_name?: unknown } | null | undefined

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

export function bookingFunding(insurance: SavedInsurance): BookingFunding {
  const type = text(insurance?.insurance_type).toUpperCase().replace(/[\s-]/g, '_')
  const insurer = text(insurance?.insurance_provider_name)
  if (type === 'GKV' && insurer) {
    return { route: 'GKV', episodeInsuranceType: 'statutory', insurer, needsSelfPayConfirmation: false }
  }
  if (type === 'PKV' && insurer) {
    return { route: 'PKV', episodeInsuranceType: 'private', insurer, needsSelfPayConfirmation: false }
  }
  return { route: 'SELF_PAY', episodeInsuranceType: 'self_pay', insurer: '', needsSelfPayConfirmation: true }
}

/** The self-pay fee the practice has published, or null; the page never invents an amount. */
export function publishedFee(consultationFee: unknown): number | null {
  return typeof consultationFee === 'number' && Number.isFinite(consultationFee) && consultationFee > 0 ? consultationFee : null
}
