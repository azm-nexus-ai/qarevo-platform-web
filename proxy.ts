import { NextResponse, type NextRequest } from 'next/server'
import { createNonce, pagePolicy } from '@/lib/server/content-security-policy'

// A fresh script nonce for every page (security register CFG-021). Next.js reads the
// nonce from the request's Content-Security-Policy while it renders; the root layout reads
// `x-nonce` for the theme bootstrap. The browser receives the same policy.
export function proxy(request: NextRequest) {
  const nonce = createNonce()
  const policy = pagePolicy(nonce, { development: process.env.NODE_ENV === 'development' })
  const headers = new Headers(request.headers)
  headers.set('x-nonce', nonce)
  headers.set('Content-Security-Policy', policy)
  const response = NextResponse.next({ request: { headers } })
  response.headers.set('Content-Security-Policy', policy)
  return response
}

export const config = {
  matcher: [
    {
      // Pages only: the BFF (`/api`), build assets and public files carry the baseline
      // policy from next.config.ts. Prefetches render no scripts.
      source: '/((?!api/|_next/static|_next/image|brand/|fonts/|icons/|favicon\\.ico|robots\\.txt|sitemap\\.xml).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
}
