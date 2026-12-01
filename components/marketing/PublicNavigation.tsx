'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import AuthenticatedLogo from '@/components/branding/AuthenticatedLogo'
import LogoutModal from '@/components/ui/LogoutModal'
import { ThemeToggle } from '@/components/ui/ThemeProvider'
import { LanguageSwitch } from '@/components/ui/LanguageSwitch'
import { ACCOUNT_CHANGED } from '@/lib/account-storage'
import { logoutCurrentUser, readSessionMarker } from '@/lib/api'
import { AUDIENCES } from '@/lib/audiences'
import { usePortalHome } from '@/lib/portal-navigation'
import { currentPortal, isPortalEvent } from '@/lib/portal-scope'
import styles from './PublicNavigation.module.css'

const LABELS = { patients: 'forPatients', physicians: 'forPhysicians', practices: 'forPractices' } as const
const SIGN_IN = { patients: 'signInPatient', physicians: 'signInPhysician', practices: 'signInPractice' } as const

/** The public top bar: one link per audience, sign-in for each portal, and a single place to start. */
export default function PublicNavigation() {
  const t = useTranslations('marketingNav')
  const pathname = usePathname(), router = useRouter(), home = usePortalHome()
  const [authenticated, setAuthenticated] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [signIn, setSignIn] = useState(false)
  const [logout, setLogout] = useState(false)
  const drawerRef = useRef<HTMLDivElement>(null), menuButton = useRef<HTMLButtonElement>(null)
  const signInRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const check = () => { try { setAuthenticated(Boolean(readSessionMarker())) } catch { setAuthenticated(false) } }
    const storage = (event: StorageEvent) => { if (isPortalEvent(event)) check() }
    check()
    window.addEventListener('storage', storage); window.addEventListener(ACCOUNT_CHANGED, check)
    return () => { window.removeEventListener('storage', storage); window.removeEventListener(ACCOUNT_CHANGED, check) }
  }, [])

  // The sign-in options close on Escape, on a click elsewhere, and when focus leaves them.
  useEffect(() => {
    if (!signIn) return
    const away = (event: Event) => { if (!signInRef.current?.contains(event.target as Node)) setSignIn(false) }
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setSignIn(false) }
    document.addEventListener('pointerdown', away); document.addEventListener('focusin', away); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('focusin', away); document.removeEventListener('keydown', key) }
  }, [signIn])

  const closeDrawer = useCallback(() => { setDrawer(false); menuButton.current?.focus() }, [])
  useEffect(() => {
    if (!drawer) return
    document.body.style.overflow = 'hidden'
    drawerRef.current?.querySelector<HTMLElement>('a, button')?.focus()
    return () => { document.body.style.overflow = '' }
  }, [drawer])
  const trapFocus = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { closeDrawer(); return }
    if (event.key !== 'Tab') return
    const items = drawerRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
    if (!items?.length) return
    const first = items[0], last = items[items.length - 1]
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  }

  const leave = async () => {
    const portal = currentPortal()
    try { await logoutCurrentUser() } catch { console.warn('Server logout could not be confirmed.') }
    finally { setAuthenticated(false); setLogout(false); router.replace(portal === 'patient' || !portal ? '/auth/sign-in' : `/auth/${portal}/login`) }
  }

  const audienceLinks = (className: string, onNavigate?: () => void) => AUDIENCES.map(item =>
    <li key={item.key}><Link href={item.path} className={className} aria-current={pathname === item.path ? 'page' : undefined} onClick={onNavigate}>{t(LABELS[item.key])}</Link></li>)
  const signInLinks = (onNavigate?: () => void) => AUDIENCES.map(item =>
    <li key={item.key}><Link href={item.signIn} className={styles.option} onClick={onNavigate}>{t(SIGN_IN[item.key])}</Link></li>)

  return <>
    <nav aria-label={t('mainNavigation')} className={styles.bar}>
      <div className={styles.inner}>
        <Link href={home} aria-label={t('qarevoHealthHome')} className={styles.brand}><AuthenticatedLogo priority width={136} /></Link>
        <ul className={styles.links} aria-label={t('audiences')}>{audienceLinks(styles.link)}</ul>
        <div className={styles.actions}>
          <span className={styles.theme}><ThemeToggle /></span>
          <span className={styles.desktopOnly}><LanguageSwitch /></span>
          {authenticated ? <span className={styles.desktopOnly}>
            <Link href={home} className='q-button q-button-secondary'>{t('dashboard')}</Link>
            <button type='button' className='q-button q-button-secondary' onClick={() => setLogout(true)}>{t('logout')}</button>
          </span> : <>
            <div ref={signInRef} className={`${styles.signIn} ${styles.desktopOnly}`}>
              <button type='button' className='q-button q-button-secondary' aria-expanded={signIn} aria-controls='public-sign-in-options' onClick={() => setSignIn(open => !open)}>
                {t('signInMenu')}<span aria-hidden='true' className={styles.caret}>▾</span>
              </button>
              {signIn && <div id='public-sign-in-options' className={styles.panel}>
                <p className={styles.panelTitle}>{t('signInAs')}</p>
                <ul>{signInLinks(() => setSignIn(false))}</ul>
              </div>}
            </div>
            <Link href='/auth' className={`q-button q-button-primary ${styles.desktopOnly}`}>{t('getStarted')}</Link>
          </>}
          <button ref={menuButton} type='button' className={styles.menuButton} aria-label={t('openNavigationMenu')} aria-expanded={drawer} aria-controls='public-navigation-drawer' onClick={() => setDrawer(true)}>
            <span aria-hidden='true' className={styles.burger}><span /><span /><span /></span>
          </button>
        </div>
      </div>
    </nav>
    {drawer && <>
      <div className={styles.backdrop} onClick={closeDrawer} aria-hidden='true' />
      <div ref={drawerRef} id='public-navigation-drawer' role='dialog' aria-modal='true' aria-label={t('navigationMenu')} className={styles.drawer} onKeyDown={trapFocus}>
        <div className={styles.drawerHead}>
          <AuthenticatedLogo width={120} />
          <button type='button' className={styles.close} aria-label={t('closeNavigationMenu')} onClick={closeDrawer}><span aria-hidden='true'>×</span></button>
        </div>
        <p className={styles.drawerLabel}>{t('audiences')}</p>
        <ul className={styles.drawerList}>{audienceLinks(styles.drawerLink, () => setDrawer(false))}</ul>
        {authenticated ? <div className={styles.drawerActions}>
          <Link href={home} className='q-button q-button-primary' onClick={() => setDrawer(false)}>{t('dashboard')}</Link>
          <button type='button' className='q-button q-button-secondary' onClick={() => { setDrawer(false); setLogout(true) }}>{t('logout')}</button>
        </div> : <>
          <p className={styles.drawerLabel}>{t('signInAs')}</p>
          <ul className={styles.drawerList}>{signInLinks(() => setDrawer(false))}</ul>
          <div className={styles.drawerActions}><Link href='/auth' className='q-button q-button-primary' onClick={() => setDrawer(false)}>{t('getStarted')}</Link></div>
        </>}
        <div className={styles.drawerLanguage}><LanguageSwitch /></div>
      </div>
    </>}
    <LogoutModal isOpen={logout} onClose={() => setLogout(false)} onConfirm={leave} />
  </>
}
