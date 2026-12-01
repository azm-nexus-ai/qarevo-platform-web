/**
 * The three ways into Qarevo Health. Overview pages, the public navigation, the landing page and
 * every sign-in and registration page link through this list, so a visitor who picked the wrong
 * portal can always switch.
 */
export const AUDIENCES = [
  { key: 'patients', path: '/for-patients', signUp: '/auth/sign-up', signIn: '/auth/sign-in' },
  { key: 'physicians', path: '/for-physicians', signUp: '/auth/doctor-register', signIn: '/auth/doctor/login' },
  { key: 'practices', path: '/for-practices', signUp: '/auth/practice/register', signIn: '/auth/practice/login' },
] as const

export type AudienceKey = (typeof AUDIENCES)[number]['key']
export type Audience = (typeof AUDIENCES)[number]

export const audience = (key: AudienceKey): Audience => AUDIENCES.find(item => item.key === key)!

/** Which audience a sign-in or registration path belongs to, if any. */
export function audienceForPath(path: string): AudienceKey | null {
  return AUDIENCES.find(item => item.signIn === path || item.signUp === path || item.path === path)?.key ?? null
}
