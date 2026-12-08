'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import SignOutDialog from '@/components/layout/SignOutDialog'

interface LogoutModalProps {
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void | Promise<void>
  description?: string
}

/**
 * Sign-out confirmation outside the portal shells: the same accessible dialog the portals use.
 * Rendered on document.body so a blurred or transformed sidebar cannot trap the fixed backdrop.
 */
export default function LogoutModal({ isOpen, onClose, onConfirm, description }: LogoutModalProps) {
  const t = useTranslations('shell')
  const [busy, setBusy] = useState(false)
  const confirm = async () => {
    setBusy(true)
    try { await onConfirm() } finally { setBusy(false) }
  }
  if (!isOpen) return null
  return createPortal(<SignOutDialog open={isOpen} busy={busy} description={description ?? t('signOutWarning')} onCancel={onClose} onConfirm={() => void confirm()} />, document.body)
}
