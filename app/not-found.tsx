import { useTranslations } from 'next-intl'
import RoleHomeLink from '@/components/branding/RoleHomeLink'
import BrandScene3D from '@/components/brand/BrandScene3D'

export default function NotFound() {
  const t = useTranslations('legalPages')
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px 16px', fontFamily: "var(--font-inter), Inter, system-ui, sans-serif", background: 'var(--canvas)' }}>
      <div style={{ textAlign: 'center', maxWidth: '440px' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '4px' }}><BrandScene3D size={200} /></div>
        <div style={{ fontSize: '64px', fontWeight: 800, color: 'var(--link)', lineHeight: 1, marginBottom: '8px', letterSpacing: '-0.04em' }}>404</div>
        <h1 style={{ fontSize: '20px', fontWeight: 700, color: 'var(--text)', margin: '0 0 8px', letterSpacing: '-0.02em' }}>{t('pageNotFound')}</h1>
        <p style={{ fontSize: '14px', lineHeight: 1.6, color: 'var(--text-muted)', margin: '0 0 28px' }}>{t('thePageYouAreLooking')}</p>
        <RoleHomeLink style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minHeight: '44px', padding: '12px 24px', borderRadius: '11px', background: 'linear-gradient(135deg, var(--primary), var(--primary-end))', color: '#fff', textDecoration: 'none', fontSize: '14px', fontWeight: 600, letterSpacing: '-0.015em' }}>
          {t('returnHome')}
        </RoleHomeLink>
      </div>
    </div>
  )
}
