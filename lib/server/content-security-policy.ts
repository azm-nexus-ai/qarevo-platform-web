// Content-Security-Policy for the web app (security register CFG-021).
//
// Every HTML page gets a fresh nonce from `proxy.ts`. Next.js reads the nonce from the
// request's policy and puts it on its own scripts; the root layout puts it on the theme
// bootstrap. Scripts without the nonce do not run, so injected markup cannot execute code.
// 'strict-dynamic' lets the trusted scripts load the app's chunks; `'unsafe-inline' https:`
// only matters to browsers too old for nonces, which ignore the rest.
//
// The baseline (framing, base URL, plugins, form targets) also covers routes the proxy
// skips, such as the BFF and static files, through `next.config.ts`.

export const BASELINE_DIRECTIVES = ["frame-ancestors 'self'", "base-uri 'self'", "object-src 'none'", "form-action 'self'"] as const

export const BASELINE_POLICY = BASELINE_DIRECTIVES.join('; ')

// 16 random bytes, base64: unguessable and valid in a CSP nonce source.
export function createNonce(random: (bytes: Uint8Array) => Uint8Array = bytes => crypto.getRandomValues(bytes)): string {
  const bytes = random(new Uint8Array(16))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

const NONCE = /^[A-Za-z0-9+/]{22}==$/

export function pagePolicy(nonce: string, { development = false } = {}): string {
  if (!NONCE.test(nonce)) throw new Error('A CSP nonce must be 16 random bytes in base64.')
  const script = [`'nonce-${nonce}'`, "'strict-dynamic'", "'unsafe-inline'", 'https:']
  // React's development build reconstructs server error stacks with eval; production never does.
  if (development) script.push("'unsafe-eval'")
  return [
    ...BASELINE_DIRECTIVES,
    `script-src ${script.join(' ')}`,
    // Workers are not covered by 'strict-dynamic'; allow only this origin and blob: URLs it creates.
    "worker-src 'self' blob:",
  ].join('; ')
}
