'use client'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { profileImageSource, profileInitials } from '@/components/branding/ProfileAvatar'

/** Physician imagery must never block discovery or expose a broken image control. */
export default function DoctorAvatar({ name, imageUrl, size = 52 }: { name: string; imageUrl?: string | null; size?: number }) {
  const t = useTranslations('common')
  const [failedUrl, setFailedUrl] = useState('')
  const safeUrl = profileImageSource(imageUrl)
  const initials = profileInitials(name, 'doctor')
  return <span className='doctor-card-avatar' style={{ width: size, height: size, maxWidth: '100%', flexShrink: 0, borderRadius: '50%', overflow: 'hidden', display: 'inline-grid', placeItems: 'center', color: 'var(--text)', background: 'var(--surface-hover)', border: '1px solid var(--border)', fontWeight: 700 }}>
    {safeUrl && failedUrl !== safeUrl ? <img src={safeUrl} alt={t('physicianImageAlt', { name })} width={size} height={size} loading='lazy' decoding='async' referrerPolicy='no-referrer' onError={() => setFailedUrl(safeUrl)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span role='img' aria-label={t('physicianImageUnavailable', { name })}>{initials}</span>}
  </span>
}
