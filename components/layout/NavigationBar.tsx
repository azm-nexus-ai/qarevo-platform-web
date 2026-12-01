'use client'

import { currentPortal, isPortalEvent } from '@/lib/portal-scope'
import { ACCOUNT_CHANGED } from '@/lib/account-storage'
import { ThemeToggle } from '@/components/ui/ThemeProvider'
import { LanguageSwitch } from '@/components/ui/LanguageSwitch'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePortalHome } from '@/lib/portal-navigation'
import { useRouter } from 'next/navigation'
import { T, Glass } from '@/lib/tokens'
import { NAV_LINKS, NAV_ANCHORS } from '@/constants/navigation'

const SECTION_KEYS: Record<string, string> = { 'Platform Overview': 'overview', 'Clinical Intelligence': 'clinical', 'Security & Governance': 'security' }
import HoverBtn from '@/components/buttons/HoverBtn'
import AuthenticatedLogo from '@/components/branding/AuthenticatedLogo'
import LogoutModal from '@/components/ui/LogoutModal'
import { logoutCurrentUser, readSessionMarker } from '@/lib/api'

export default function NavigationBar() {
  const t = useTranslations('marketingNav')
  const [activeSection, setActiveSection] = useState<string>('Platform Overview')
  const [scrolled, setScrolled] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [hoverNav, setHoverNav] = useState<string | null>(null)
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [showLogoutModal, setShowLogoutModal] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  const router = useRouter()
  const home = usePortalHome()
  const drawerRef = useRef<HTMLDivElement>(null)
  const hamburgerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const checkAuth = () => {
      try { setIsAuthenticated(!!readSessionMarker()) } catch {setIsAuthenticated(false)}
    }

    checkAuth()

    const handleStorageChange = (e: StorageEvent) => {
      if (isPortalEvent(e)) {
        checkAuth()
      }
    }

    window.addEventListener('storage', handleStorageChange)
    window.addEventListener(ACCOUNT_CHANGED,checkAuth)
    return () => {window.removeEventListener('storage', handleStorageChange);window.removeEventListener(ACCOUNT_CHANGED,checkAuth)}
  }, [])

  useEffect(() => {
    const checkMobile = () => {
      const mobile = window.innerWidth <= 1180
      setIsMobile(mobile)
    }

    checkMobile()
    window.addEventListener('resize', checkMobile)
    return () => window.removeEventListener('resize', checkMobile)
  }, [])

  const handleLogout = async () => {
    const portal = currentPortal()
    const destination = portal === 'patient' ? '/auth/sign-in' : `/auth/${portal}/login`
    try { await logoutCurrentUser() }
    catch { console.warn('Server logout could not be confirmed.') }
    finally {
      setIsAuthenticated(false)
      setShowLogoutModal(false)
      router.replace(destination)
    }
  }

  // Sticky shrink + glassmorphism intensify on scroll
  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 12)
    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  // IntersectionObserver for active section highlighting
  useEffect(() => {
    const anchors = Object.values(NAV_ANCHORS).map(a => a.replace('#', ''))
    const els = anchors.map(id => document.getElementById(id)).filter(Boolean) as HTMLElement[]

    const observer = new IntersectionObserver(
      (entries) => {
        // Find the topmost intersecting entry
        const visible = entries.filter(e => e.isIntersecting)
        if (visible.length === 0) return
        const top = visible.reduce((a, b) =>
          a.boundingClientRect.top < b.boundingClientRect.top ? a : b
        )
        const label = Object.entries(NAV_ANCHORS).find(
          ([, anchor]) => anchor.replace('#', '') === top.target.id
        )?.[0]
        if (label) setActiveSection(label)
      },
      { threshold: 0.2, rootMargin: '-60px 0px -40% 0px' }
    )

    els.forEach(el => observer.observe(el))
    return () => observer.disconnect()
  }, [])

  // Body scroll lock when mobile menu open
  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = 'hidden'
      // Focus first focusable item in drawer
      const first = drawerRef.current?.querySelector<HTMLElement>('a, button')
      first?.focus()
    } else {
      document.body.style.overflow = ''
    }
    return () => { document.body.style.overflow = '' }
  }, [mobileOpen])

  // Keyboard trap inside mobile drawer
  const handleDrawerKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (!mobileOpen) return
    if (e.key === 'Escape') {
      setMobileOpen(false)
      hamburgerRef.current?.focus()
      return
    }
    if (e.key !== 'Tab') return
    const focusable = drawerRef.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
    if (!focusable || focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }, [mobileOpen])

  const handleNavClick = (label: string) => {
    const anchor = NAV_ANCHORS[label]
    if (anchor) {
      const el = document.querySelector(anchor)
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    setMobileOpen(false)
  }

  const navHeight = scrolled ? '52px' : '60px'
  const navBg = scrolled
    ? { ...Glass.nav, background: "var(--surface-subtle)", boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.94), 0 1px 0 rgba(4,53,77,0.10), 0 8px 30px rgba(4,53,77,0.10)' }
    : Glass.nav

  return (
    <>
      <nav
        role="navigation"
        aria-label={t('mainNavigation')}
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 'var(--layer-chrome)',
          transition: 'height 0.2s ease, box-shadow 0.2s ease, background 0.2s ease',
          ...navBg,
        }}
      >
        <div
          style={{
            maxWidth: '1320px',
            margin: '0 auto',
            padding: '0 16px',
            height: navHeight,
            display: 'flex',
            alignItems: 'center',
            transition: 'height 0.2s ease',
          }}
        >
          {!isMobile ? (
            <>
              {/* Desktop layout */}
              <div style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
                {/* Logo */}
                <Link
                  href={home}
                  aria-label={t('qarevoHealthHome')}
                  onClick={() => {
                    handleNavClick('Platform Overview')
                    if (mobileOpen) setMobileOpen(false)
                  }}
                  style={{ marginRight: '28px', flexShrink: 0, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
                >
                  <AuthenticatedLogo priority width={136} />
                </Link>

                {/* Desktop nav links */}
                <div style={{ display: 'flex', gap: '2px', flex: 1 }}>
                  {NAV_LINKS.map((label) => {
                    const isActive = activeSection === label
                    return (
                      <button
                        key={label}
                        aria-current={isActive ? 'true' : undefined}
                        onMouseEnter={() => setHoverNav(label)}
                        onMouseLeave={() => setHoverNav(null)}
                        onClick={() => handleNavClick(label)}
                        style={{
                          background: isActive
                            ? 'rgba(32,181,223,0.12)'
                            : hoverNav === label
                            ? 'rgba(52,140,234,0.08)'
                            : 'none',
                          border: 'none',
                          cursor: 'pointer',
                          padding: '6px 13px',
                          borderRadius: '8px',
                          fontSize: '13.5px',
                          fontWeight: isActive ? 600 : 400,
                          color: isActive ? T.link : hoverNav === label ? "var(--link)" : T.slate,
                          letterSpacing: '-0.01em',
                          transition: 'color 0.12s, background 0.12s',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {t(`section.${SECTION_KEYS[label]}`)}
                      </button>
                    )
                  })}
                </div>

                <div className='appearance-controls' style={{ margin: '0 12px' }}><ThemeToggle /><LanguageSwitch /></div>
                {/* Desktop auth buttons */}
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexShrink: 0, marginLeft: 'auto' }}>
                  {isAuthenticated ? (
                    <>
                      <Link
                        href={home}
                        style={{
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          padding: '7px 16px',
                          borderRadius: '9px',
                          fontSize: '13.5px',
                          fontWeight: 500,
                          color: T.slate,
                          letterSpacing: '-0.01em',
                          textDecoration: 'none',
                        }}
                      >
                        {t('dashboard')}
                      </Link>
                      <HoverBtn
                        onClick={() => setShowLogoutModal(true)}
                        base={{
                          background: 'none',
                          border: "1px solid var(--border)",
                          cursor: 'pointer',
                          padding: '8px 18px',
                          borderRadius: '9px',
                          fontSize: '13.5px',
                          fontWeight: 600,
                          color: T.slate,
                          letterSpacing: '-0.01em',
                        }}
                        on={{
                          background: "var(--surface-hover)",
                          transform: 'translateY(-1px)',
                        }}
                      >
                        {t('logout')}
                      </HoverBtn>
                    </>
                  ) : (
                    <>
                      <Link
                        href="/auth/doctor/login"
                        style={{
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          padding: '7px 14px',
                          borderRadius: '9px',
                          fontSize: '13px',
                          fontWeight: 500,
                          color: T.slate2,
                          letterSpacing: '-0.01em',
                          textDecoration: 'none',
                        }}
                      >
                        {t('physicianPortal')}
                      </Link>
                      <Link
                        href="/auth/sign-in"
                        style={{
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          padding: '7px 16px',
                          borderRadius: '9px',
                          fontSize: '13.5px',
                          fontWeight: 500,
                          color: T.slate,
                          letterSpacing: '-0.01em',
                          textDecoration: 'none',
                        }}
                      >
                        {t('signIn')}
                      </Link>
                      <HoverBtn
                        onClick={() => router.push('/auth')}
                        base={{
                          background: T.blue,
                          border: 'none',
                          cursor: 'pointer',
                          padding: '8px 18px',
                          borderRadius: '9px',
                          fontSize: '13.5px',
                          fontWeight: 600,
                          color: '#fff',
                          letterSpacing: '-0.01em',
                          boxShadow: '0 2px 8px rgba(32,181,223,0.26), 0 8px 22px rgba(32,181,223,0.2)',
                        }}
                        on={{
                          background: '#348CEA',
                          transform: 'translateY(-1px)',
                          boxShadow: '0 4px 14px rgba(52,140,234,0.3), 0 10px 28px rgba(52,140,234,0.2)',
                        }}
                      >
                        {t('accessPlatform')}
                      </HoverBtn>
                    </>
                  )}
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Mobile layout */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', justifyContent: 'space-between' }}>
                <Link
                  href={home}
                  aria-label={t('qarevoHealthHome')}
                  onClick={() => {
                    if (mobileOpen) setMobileOpen(false)
                  }}
                  style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
                >
                  <AuthenticatedLogo priority width={100} />
                </Link>

                <span style={{ marginLeft: 'auto', display: 'inline-flex', flexShrink: 0 }}><ThemeToggle compact /></span>
                {/* Mobile hamburger */}
                <button
                  ref={hamburgerRef}
                  aria-label={mobileOpen ? t('closeNavigationMenu') : t('openNavigationMenu')}
                  aria-expanded={mobileOpen}
                  aria-controls="mobile-drawer"
                  onClick={() => setMobileOpen(prev => !prev)}
                  style={{
                    flexShrink: 0,
                    background: 'none',
                    border: "1px solid var(--border)",
                    borderRadius: '8px',
                    cursor: 'pointer',
                    padding: '8px 10px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <span
                    style={{
                      display: 'block',
                      width: '18px',
                      height: '2px',
                      background: T.navy,
                      borderRadius: '2px',
                      transition: 'transform 0.2s ease, opacity 0.2s ease',
                      transform: mobileOpen ? 'rotate(45deg) translate(4px, 4px)' : 'none',
                    }}
                  />
                  <span
                    style={{
                      display: 'block',
                      width: '18px',
                      height: '2px',
                      background: T.navy,
                      borderRadius: '2px',
                      transition: 'opacity 0.2s ease',
                      opacity: mobileOpen ? 0 : 1,
                    }}
                  />
                  <span
                    style={{
                      display: 'block',
                      width: '18px',
                      height: '2px',
                      background: T.navy,
                      borderRadius: '2px',
                      transition: 'transform 0.2s ease, opacity 0.2s ease',
                      transform: mobileOpen ? 'rotate(-45deg) translate(4px, -4px)' : 'none',
                    }}
                  />
                </button>
              </div>
            </>
          )}
        </div>
      </nav>

      {/* Mobile drawer overlay */}
      <div
        aria-hidden={!mobileOpen}
        onClick={() => setMobileOpen(false)}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 'calc(var(--layer-chrome) - 2)',
          background: "var(--surface-hover)",
          backdropFilter: 'blur(4px)',
          WebkitBackdropFilter: 'blur(4px)',
          opacity: mobileOpen ? 1 : 0,
          pointerEvents: mobileOpen ? 'all' : 'none',
          transition: 'opacity 0.25s ease',
        }}
      />

      {/* Mobile drawer */}
      <div
        id="mobile-drawer"
        ref={drawerRef}
        role="dialog"
        aria-modal={mobileOpen ? true : undefined}
        aria-hidden={!mobileOpen}
        inert={!mobileOpen}
        aria-label={t('navigationMenu')}
        onKeyDown={handleDrawerKeyDown}
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: '280px',
          maxWidth: '85vw',
          zIndex: 'calc(var(--layer-chrome) - 1)',
          background: "var(--surface-subtle)",
          backdropFilter: 'blur(24px) saturate(180%)',
          WebkitBackdropFilter: 'blur(24px) saturate(180%)',
          borderLeft: "1px solid var(--border)",
          boxShadow: '-8px 0 40px rgba(4,53,77,0.15)',
          transform: mobileOpen ? 'translateX(0)' : 'translateX(100%)',
          transition: 'transform 0.28s cubic-bezier(0.4, 0, 0.2, 1)',
          display: 'flex',
          flexDirection: 'column',
          padding: '24px 20px',
          overflowY: 'auto',
        }}
      >
        {/* Drawer logo + close */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '32px' }}>
          <AuthenticatedLogo width={120} />
          <button
            aria-label={t('closeNavigationMenu')}
            onClick={() => { setMobileOpen(false); hamburgerRef.current?.focus() }}
            style={{
              background: 'none',
              border: "1px solid var(--border)",
              borderRadius: '8px',
              cursor: 'pointer',
              padding: '6px 8px',
              color: T.slate,
              fontSize: '18px',
              lineHeight: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            ✕
          </button>
        </div>

        {/* Drawer nav items */}
        <div style={{ marginBottom: '14px' }}><LanguageSwitch /></div>
        <nav aria-label={t('mobileNavigation')} style={{ flex: 1 }}>
          {NAV_LINKS.map((label) => {
            const isActive = activeSection === label
            return (
              <button
                key={label}
                aria-current={isActive ? 'true' : undefined}
                onClick={() => handleNavClick(label)}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  background: isActive ? 'rgba(32,181,223,0.1)' : 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '12px 16px',
                  borderRadius: '10px',
                  fontSize: '15px',
                  fontWeight: isActive ? 600 : 400,
                  color: isActive ? T.link : T.slate,
                  letterSpacing: '-0.01em',
                  marginBottom: '4px',
                  transition: 'background 0.12s, color 0.12s',
                }}
              >
                {t(`section.${SECTION_KEYS[label]}`)}
              </button>
            )
          })}
        </nav>

        {/* Drawer auth buttons */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '24px', paddingTop: '24px', borderTop: "1px solid var(--border)" }}>
          {isAuthenticated ? (
            <>
              <Link
                href={home}
                onClick={() => setMobileOpen(false)}
                style={{
                  display: 'block',
                  textAlign: 'center',
                  padding: '12px 20px',
                  borderRadius: '10px',
                  border: "1px solid var(--border)",
                  fontSize: '14px',
                  fontWeight: 500,
                  color: T.slate,
                  textDecoration: 'none',
                  transition: 'background 0.12s',
                }}
              >
                {t('dashboard')}
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false)
                  setShowLogoutModal(true)
                }}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'center',
                  padding: '12px 20px',
                  borderRadius: '10px',
                  background: "var(--surface-hover)",
                  fontSize: '14px',
                  fontWeight: 600,
                  color: T.slate,
                  border: 'none',
                  cursor: 'pointer',
                  transition: 'background 0.12s',
                }}
              >
                {t('logout')}
              </button>
            </>
          ) : (
            <>
              <Link
                href="/auth/doctor/login"
                onClick={() => setMobileOpen(false)}
                style={{
                  display: 'block',
                  textAlign: 'center',
                  padding: '12px 20px',
                  borderRadius: '10px',
                  border: "1px solid var(--border)",
                  fontSize: '14px',
                  fontWeight: 500,
                  color: T.slate,
                  textDecoration: 'none',
                  transition: 'background 0.12s',
                }}
              >
                {t('physicianPortal')}
              </Link>
              <Link
                href="/auth/sign-in"
                onClick={() => setMobileOpen(false)}
                style={{
                  display: 'block',
                  textAlign: 'center',
                  padding: '12px 20px',
                  borderRadius: '10px',
                  border: "1px solid var(--border)",
                  fontSize: '14px',
                  fontWeight: 500,
                  color: T.slate,
                  textDecoration: 'none',
                  transition: 'background 0.12s',
                }}
              >
                {t('signIn')}
              </Link>
              <Link
                href="/auth"
                onClick={() => setMobileOpen(false)}
                style={{
                  display: 'block',
                  textAlign: 'center',
                  padding: '12px 20px',
                  borderRadius: '10px',
                  background: T.blue,
                  fontSize: '14px',
                  fontWeight: 600,
                  color: '#fff',
                  textDecoration: 'none',
                  boxShadow: '0 2px 8px rgba(32,181,223,0.26)',
                  transition: 'background 0.12s, box-shadow 0.12s',
                }}
              >
                {t('accessPlatform')}
              </Link>
            </>
          )}
        </div>
      </div>

      <LogoutModal
        isOpen={showLogoutModal}
        onClose={() => setShowLogoutModal(false)}
        onConfirm={handleLogout}
      />
    </>
  )
}
