'use client'
import { useTranslations } from 'next-intl'
import { SUPPORT_EMAIL } from '@/lib/company'
import SupportReference from '@/components/ui/SupportReference'

/** A way out when booking fails on the server: the support address, no health details by email, and the request reference. */
export default function BookingHelp({ requestId }: { requestId?: string | null }) {
  const t = useTranslations('bookingHelp')
  return <div className='mt-3 min-w-0 text-left text-sm leading-6 text-secondary'>
    <p className='m-0'>{t.rich('contact', { email: SUPPORT_EMAIL, mail: chunks => <a className='text-link underline [overflow-wrap:anywhere]' href={`mailto:${SUPPORT_EMAIL}`}>{chunks}</a> })}</p>
    <SupportReference requestId={requestId} />
  </div>
}
