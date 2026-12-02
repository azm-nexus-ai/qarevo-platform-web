'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { ThemeToggle } from '@/components/ui/ThemeProvider'
import { LanguageSwitch } from '@/components/ui/LanguageSwitch'
import { usePathname, useRouter } from 'next/navigation'
import Ico from '@/components/ui/Ico'
import AuthenticatedLogo from '@/components/branding/AuthenticatedLogo'
import ProfileImage from '@/components/patient/ProfileImage'
import PatientAccountMenu from '@/components/patient/PatientAccountMenu'
import { ACCOUNT_CHANGED, readAccountScope } from '@/lib/account-storage'
import { isPortalIdentityEvent } from '@/lib/portal-scope'
import LogoutModal from '@/components/ui/LogoutModal'
import { ICONS } from '@/constants/icons'
import { T, Glass } from '@/lib/tokens'
import { PATIENT_ROUTES, PATIENT_SIDEBAR_ITEMS, isPatientNavActive } from '@/constants/patient-navigation'
import { logoutCurrentUser, clearPortalSession, getPatientSettings, isAuthError, readSessionMarker } from '@/lib/api'
import { NavLabel } from '@/components/ui/NavLabel'
import { NotificationBell } from '@/components/notifications/NotificationCenter'

export default function PatientMobileNavigation() {
  const t = useTranslations('patientMobileNav')
  const pathname = usePathname()
  const router = useRouter()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [showLogoutModal, setShowLogoutModal] = useState(false)
  const [patientName, setPatientName] = useState('Loading...')
  const [identityRevision, setIdentityRevision] = useState(0)
  const drawerRef = useRef<HTMLDivElement>(null)
  const hamburgerRef = useRef<HTMLButtonElement>(null)

  // Body scroll lock
  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = 'hidden'
      const first = drawerRef.current?.querySelector<HTMLElement>('a[href], button:not([disabled])')
      first?.focus()
    } else {
      document.body.style.overflow = ''
    }
    return () => {
      document.body.style.overflow = ''
    }
  }, [mobileOpen])

  // Escape key
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileOpen) {
        setMobileOpen(false)
        hamburgerRef.current?.focus()
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [mobileOpen])

  const closeDrawer = useCallback(() => {
    setMobileOpen(false)
    hamburgerRef.current?.focus()
  }, [])

  const handleLogout = async () => {
    try { await logoutCurrentUser() }
    catch { console.warn('Server logout could not be confirmed.') }
    finally {
      setShowLogoutModal(false)
      closeDrawer()
      router.replace('/auth/sign-in')
    }
  }

  useEffect(() => {
    const token = readSessionMarker()
    if (!token) return
    let active = true
    const scope = readAccountScope('patient')

    const fetchPatientChrome = async () => {
      try {
        const settings = await getPatientSettings()
        if (active && scope === readAccountScope('patient')) setPatientName([settings.first_name, settings.last_name].filter(Boolean).join(' ') || t('patientAccount'))
      } catch (error) {
        if (!active || scope !== readAccountScope('patient')) return
        if (isAuthError(error)) {
          clearPortalSession()
          router.replace('/auth/sign-in')
          return
        }
        console.error('Failed to fetch dashboard profile:', error)
        if (active && scope === readAccountScope('patient')) setPatientName(t('patientAccount'))
      }
    }

    void fetchPatientChrome()
    const reset = (event: Event) => { if (!isPortalIdentityEvent(event, 'patient')) return; setPatientName(t('patientAccount')); setIdentityRevision(value => value + 1) }
    window.addEventListener(ACCOUNT_CHANGED, reset)
    window.addEventListener('storage', reset)
    return () => { active = false; window.removeEventListener(ACCOUNT_CHANGED, reset); window.removeEventListener('storage', reset) }
  }, [router, identityRevision, t])

  return (
    // display: contents lets the sticky top bar stick to the page, not to this wrapper (which is only as tall as the bar).
    <div style={{ display: 'contents' }}>
      <style>{`
        .pmn-topbar {
          display: none;
          position: sticky;
          top: 0;
          z-index: var(--layer-chrome);
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 0 16px;
          height: 56px;
          background: var(--surface-subtle);
          backdrop-filter: blur(20px) saturate(180%);
          -webkit-backdrop-filter: blur(20px) saturate(180%);
          border-bottom: 1px solid var(--border);
          box-shadow: var(--shadow-sm);
        }
        @media(max-width:460px) {
          .pmn-topbar button[aria-label={t('openMessages')}], .pmn-topbar button[aria-label={t('profile')}] { display: none !important; }
        }
        @media(max-width:360px) {
          .pmn-topbar { padding-inline: 10px; gap: 8px; }
        }
        /* Smallest phones: the bell (which also announces messages) stays; messages remain in the menu. */
        @media (max-width: 379px) { .pmn-messages { display: none !important; } }
        .pmn-hamburger {
          width: 40px;
          height: 40px;
          border-radius: 10px;
          border: 1px solid var(--border);
          background: transparent;
          cursor: pointer;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 5px;
          padding: 0;
          flex-shrink: 0;
        }
        .pmn-hamburger span {
          display: block;
          width: 18px;
          height: 2px;
          background: ${T.navy};
          border-radius: 2px;
        }
        .pmn-drawer-backdrop {
          display: none;
          position: fixed;
          inset: 0;
          z-index: var(--layer-modal);
          background: color-mix(in srgb, var(--canvas) 60%, transparent);
          backdrop-filter: blur(10px);
          -webkit-backdrop-filter: blur(10px);
          transition: opacity 0.28s ease;
        }
        .pmn-drawer {
          position: fixed;
          top: 0;
          left: 0;
          bottom: 0;
          width: 320px;
          max-width: min(88vw, 360px);
          z-index: calc(var(--layer-modal) + 1);
          background: var(--surface);
          border-right: 1px solid var(--border);
          box-shadow: var(--shadow-float);
          padding: 20px 16px;
          display: flex;
          flex-direction: column;
          overflow-y: auto;
          transition: transform 0.28s cubic-bezier(0.4,0,0.2,1);
          transform: translateX(-100%);
        }
        .pmn-drawer--open {
          transform: translateX(0);
        }
        .pmn-drawer-close {
          position: absolute;
          top: 16px;
          right: 14px;
          z-index: 1;
          width: 34px;
          height: 34px;
          border-radius: 8px;
          border: 1px solid var(--border);
          background: transparent;
          color: ${T.slate};
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 18px;
          line-height: 1;
        }
        @media (max-width: 920px) {
          .pmn-topbar { display: flex; }
          .pmn-drawer-backdrop { display: block; }
        }
      `}</style>

      {/* Mobile Top Bar */}
      <div className="pmn-topbar portal-mobile-navbar" role="banner">
          <Link
            href="/patient/dashboard"
            aria-label={t('qarevoHealthPatientDashboard')}
            style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none', minWidth: 0, width: '100px', flexShrink: 0 }}
          >
            <AuthenticatedLogo width={100} />
          </Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
          <button
            ref={hamburgerRef}
            className="pmn-hamburger"
            aria-label={mobileOpen ? t('closeNavigationMenu') : t('openNavigationMenu')}
            aria-expanded={mobileOpen}
            aria-controls="pmn-drawer"
            onClick={() => setMobileOpen(true)}
          >
            <span />
            <span />
            <span />
          </button>

        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexShrink: 0 }}>
          <NotificationBell portal='patient' />
          <ThemeToggle />
          <button
            type="button"
            className="pmn-messages"
            aria-label={t('openMessages')}
            onClick={() => router.push(PATIENT_ROUTES.messages)}
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              border: "1px solid var(--border)",
              background: 'transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: T.slate,
              position: 'relative',
            }}
          >
            <Ico p={ICONS.message} size={18} sw={1.8} />

          </button>
          <PatientAccountMenu name={patientName} />

        </div>
      </div>

      {/* Mobile Drawer Backdrop */}
      <div
        className="pmn-drawer-backdrop"
        aria-hidden={!mobileOpen}
        onClick={closeDrawer}
        style={{ opacity: mobileOpen ? 1 : 0, pointerEvents: mobileOpen ? 'all' : 'none' }}
      />

      {/* Mobile Drawer */}
      <div
        id="pmn-drawer"
        ref={drawerRef}
        role="dialog"
        aria-modal={mobileOpen ? true : undefined}
        aria-hidden={!mobileOpen}
        inert={!mobileOpen}
        aria-label={t('navigationMenu')}
        className={`pmn-drawer${mobileOpen ? ' pmn-drawer--open' : ''}`}
      >
        <button className="pmn-drawer-close" aria-label={t('closeNavigationMenu')} onClick={closeDrawer}>
          ✕
        </button>

        <div style={{ marginBottom: '14px' }}><LanguageSwitch /></div>
        <div style={{ marginBottom: '18px', paddingTop: '8px' }}>
          <Link href="/patient/dashboard" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>
            <AuthenticatedLogo />
          </Link>
        </div>

        <section
          aria-label={t('patientSummary')}
          style={{ ...Glass.aiCard, borderRadius: '16px', padding: '13px', marginBottom: '14px' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <ProfileImage name={patientName} size={42} />
            <div>
              <p style={{ margin: '0 0 2px', fontSize: '13px', fontWeight: 700, color: T.navy }}>{patientName}</p>
              <p style={{ margin: 0, fontSize: "13px", color: T.slate2 }}>{t('patientAccount')}</p>
            </div>
          </div>
        </section>

        <nav aria-label={t('patientNavigation')} style={{ flex: 1 }}>
          <div style={{ display: 'grid', gap: '4px' }}>
            {PATIENT_SIDEBAR_ITEMS.map((item) => {
              const isActive = isPatientNavActive(pathname, item.href)
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  onClick={closeDrawer}
                  style={{
                    textDecoration: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '10px 12px',
                    borderRadius: '12px',
                    background: isActive ? 'var(--primary-soft)' : 'transparent',
                    color: isActive ? T.link : T.slate,
                    fontSize: '13.5px',
                    fontWeight: isActive ? 700 : 500,
                    transition: 'all 0.15s',
                  }}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <Ico p={item.icon} size={15} sw={1.7} color={isActive ? T.blue : T.slate2} />
                  <NavLabel portal='patient' label={item.label} />
                </Link>
              )
            })}
          </div>
        </nav>

        <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: `1px solid ${T.borderFaint}` }}>
          <button
            onClick={() => {
              closeDrawer()
              setShowLogoutModal(true)
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '10px 12px',
              borderRadius: '12px',
              border: 'none',
              background: 'transparent',
              color: "var(--link)",
              fontSize: '13.5px',
              fontWeight: 600,
              cursor: 'pointer',
              width: '100%',
              textAlign: 'left',
            }}
          >
            <Ico p={ICONS.arrowSm} size={15} sw={1.8} color="#348CEA" />
            {t('logout')}
          </button>
        </div>
      </div>

      {showLogoutModal && (
        <LogoutModal
          isOpen={showLogoutModal}
          onClose={() => setShowLogoutModal(false)}
          onConfirm={handleLogout}
        />
      )}
    </div>
  )
}
