'use client'
import { useEffect } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { registerErrorTranslator } from '@/lib/client-errors'

/**
 * Lets browser code outside React (lib/api, lib/client-errors) give error text in the interface
 * language. English needs no translator: the messages are written in English.
 */
export default function ErrorTranslator() {
  const t = useTranslations('clientErrors'), english = useLocale().startsWith('en')
  useEffect(() => {
    registerErrorTranslator(english ? null : key => t(key))
    return () => registerErrorTranslator(null)
  }, [t, english])
  return null
}
