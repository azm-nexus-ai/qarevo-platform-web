'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import type { BookingPhysicianLabels } from './booking'

/** Translated placeholders for getBookingPhysician while the physician profile loads. */
export function useBookingPhysicianLabels(): BookingPhysicianLabels {
  const t = useTranslations('bookingPhysician')
  return useMemo(() => ({ loading: t('loading'), specialty: t('specialty'), location: t('location') }), [t])
}
