// Every sign-in step that returns a browser session must be in lib/api.ts sessionMutation, or the page
// never stores the session it just received and waits forever (admin code entry stuck on "Checking…").
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const root = path.join(__dirname, '..')
const source = fs.readFileSync(path.join(root, 'lib', 'api.ts'), 'utf8')
const start = source.indexOf('function sessionMutation(')
const body = source.slice(start, source.indexOf('\n}\n', start) + 2)
const sessionMutation = new Function(`${ts.transpile(body, { target: ts.ScriptTarget.ES2022 })}; return sessionMutation`)()
const providers = JSON.parse(fs.readFileSync(path.join(root, 'lib', 'social-auth.ts'), 'utf8')
  .match(/SOCIAL_PROVIDERS[^=]*=\s*(\[[^\]]*\])/)[1].replace(/'/g, '"'))

test('every sign-in step that ends with a session stores it', () => {
  const sessionSteps = ['login', 'admin/login', 'doctor/login', 'admin/mfa/verify', 'admin/mfa/verify-app', 'mfa/verify-email',
    'mfa/verify-phone', 'verify-otp', 'verify-email', 'verify-email-code', 'passkeys/authenticate', 'practice/verify',
    'practice/invitations/accept-owner', ...providers.map(provider => `social/${provider}/finish`)]
  for (const step of sessionSteps) assert.equal(sessionMutation(`/api/v1/auth/${step}`), true, step)
  assert.ok(providers.includes('microsoft'))
})

test('steps that do not create a session leave the stored one alone', () => {
  for (const step of ['admin/mfa/resend', 'mfa/resend-email', 'forgot-password', 'admin/invitations/accept', 'social/registration/cancel'])
    assert.equal(sessionMutation(`/api/v1/auth/${step}`), false, step)
  assert.equal(sessionMutation('/api/v1/session'), false)
})
