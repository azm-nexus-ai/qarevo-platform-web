'use client'

import { useEffect, useRef } from 'react'
import { PAGE_BG } from '@/lib/tokens'
import Glow from '@/components/shared/Glow'
import FloatingHelp from '@/components/shared/FloatingHelp'
import PublicNavigation from '@/components/marketing/PublicNavigation'
import AudienceChooser from '@/components/marketing/AudienceChooser'
import HeroSection from '@/components/sections/HeroSection'
import ComplianceSection from '@/components/sections/ComplianceSection'
import PhysicianSection from '@/components/sections/PhysicianSection'
import PhysicianConsultationSection from '@/components/sections/PhysicianConsultationSection'
import DashboardSection from '@/components/sections/DashboardSection'

const mask = 'radial-gradient(circle at var(--bloom-position, 0px 0px), #000 72px, transparent 124px)'

export default function LandingPage() {
  const page = useRef<HTMLDivElement>(null)
  const bloom = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const root = page.current
    const layer = bloom.current
    if (!root || !layer) return

    // Sample the latest pointer once per frame without rendering the page again.
    let frame: number | null = null
    let x = 0, y = 0
    const paint = () => {
      frame = null
      const rect = root.getBoundingClientRect()
      layer.style.setProperty('--bloom-position', `${x - rect.left}px ${y - rect.top}px`)
      layer.style.opacity = '1'
    }
    const move = (event: PointerEvent) => {
      x = event.clientX
      y = event.clientY
      if (frame === null) frame = requestAnimationFrame(paint)
    }
    const hide = () => {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      layer.style.opacity = '0'
    }
    root.addEventListener('pointerenter', move)
    root.addEventListener('pointermove', move)
    root.addEventListener('pointerleave', hide)
    root.addEventListener('pointercancel', hide)
    return () => {
      root.removeEventListener('pointerenter', move)
      root.removeEventListener('pointermove', move)
      root.removeEventListener('pointerleave', hide)
      root.removeEventListener('pointercancel', hide)
      hide()
    }
  }, [])

  return (
    <div
      ref={page}
      style={{
        position: 'relative',
        width: '100%',
        minHeight: '100vh',
        overflowX: 'hidden',
        background: PAGE_BG,
      }}
    >
      {/* Static dot grid */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 0,
          backgroundImage: 'radial-gradient(circle at center, rgba(32,181,223,0.12) 1px, transparent 1.2px)',
          backgroundSize: '22px 22px',
          maskImage: 'radial-gradient(ellipse 90% 80% at 50% 40%, black 40%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 90% 80% at 50% 40%, black 40%, transparent 100%)',
        }}
      />
      {/* Cursor-bloom dot layer */}
      <div
        ref={bloom}
        data-cursor-bloom=""
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 0,
          backgroundImage: 'radial-gradient(circle at center, rgba(32,181,223,0.26) 1.9px, transparent 2.1px)',
          backgroundSize: '22px 22px',
          opacity: 0,
          maskImage: mask,
          WebkitMaskImage: mask,
          transition: 'opacity 0.18s ease',
        }}
      />

      {/* Ambient glow orbs */}
      <div className="glow-orb">
        <Glow color="rgba(32,181,223,0.13)"  w={700} h={480} top={340}  left="50%"  opacity={0.9} />
        <Glow color="rgba(52,140,234,0.08)" w={600} h={300} top={660}  left="60%"  opacity={0.8} />
        <Glow color="rgba(32,181,223,0.07)"  w={800} h={400} top={980}  left="45%"  opacity={0.7} />
        <Glow color="rgba(52,140,234,0.08)" w={700} h={350} top={1460} left="55%"  opacity={0.7} />
      </div>

      <PublicNavigation />
      <main id="main-content">
        <HeroSection />
        <AudienceChooser />
        <ComplianceSection />
        <PhysicianSection />
        <PhysicianConsultationSection />
        <DashboardSection />
      </main>
      <FloatingHelp />
    </div>
  )
}
