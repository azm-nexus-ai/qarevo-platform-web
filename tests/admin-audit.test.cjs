const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const ts = require('typescript')

// lib/admin-audit.ts imports TIME_ZONE from '@/i18n/locale'; the test supplies it.
const load = file => {
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const module_ = { exports: {} }
  new Function('module', 'exports', 'require', source)(module_, module_.exports, name => {
    if (name === '@/i18n/locale') return { TIME_ZONE: 'Europe/Berlin' }
    throw new Error(`unexpected import ${name}`)
  })
  return module_.exports
}
const { AUDIT_ACTIONS, AUDIT_TARGETS, auditActionKey, auditTargetKey, auditDayRange } = load('lib/admin-audit.ts')
const { utcTime } = load('lib/utc-time.ts')
const messages = { en: JSON.parse(fs.readFileSync('messages/en.json', 'utf8')), de: JSON.parse(fs.readFileSync('messages/de.json', 'utf8')) }
const lookup = (catalogue, key) => key.split('.').reduce((node, part) => node?.[part], catalogue.adminAudit)

test('every stored action and target type has an English and a German label', () => {
  assert.equal(new Set(AUDIT_ACTIONS).size, AUDIT_ACTIONS.length)
  for (const code of AUDIT_ACTIONS) {
    const key = auditActionKey(code)
    for (const [language, catalogue] of Object.entries(messages)) assert.equal(typeof lookup(catalogue, key), 'string', `${language} ${code}`)
    assert.notEqual(lookup(messages.en, key), lookup(messages.de, key), code)
  }
  for (const code of AUDIT_TARGETS) {
    const key = auditTargetKey(code)
    for (const [language, catalogue] of Object.entries(messages)) assert.equal(typeof lookup(catalogue, key), 'string', `${language} ${code}`)
  }
  assert.equal(auditActionKey('APPROVE_DOCTOR'), 'action.approveDoctor')
  assert.equal(auditActionKey('SOMETHING_NEW'), null)
  assert.equal(auditTargetKey('user'), 'target.user')
  assert.equal(auditTargetKey('TREATING_ENTITY_VERIFICATION'), 'target.treatingEntityVerification')
  // Every label the page uses is in both catalogues, and no message is left only in one.
  assert.deepEqual(Object.keys(messages.en.adminAudit.action).sort(), Object.keys(messages.de.adminAudit.action).sort())
  assert.deepEqual(Object.keys(messages.en.adminAudit.action).length, AUDIT_ACTIONS.length)
})

test('stored UTC times without a zone are read as UTC', () => {
  assert.equal(utcTime('2030-07-08T09:00:00').toISOString(), '2030-07-08T09:00:00.000Z')
  assert.equal(utcTime('2030-07-08T09:00:00.123456').toISOString(), '2030-07-08T09:00:00.123Z')
  assert.equal(utcTime('2030-07-08T09:00:00+02:00').toISOString(), '2030-07-08T07:00:00.000Z')
  assert.equal(utcTime('2030-07-08T09:00:00Z').toISOString(), '2030-07-08T09:00:00.000Z')
  assert.equal(utcTime('not a time'), null)
  assert.equal(utcTime(null), null)
})

test('the date range covers whole Berlin days, both included', () => {
  assert.deepEqual(auditDayRange('2030-07-10', '2030-07-10'), { from: '2030-07-09T22:00:00', to: '2030-07-10T21:59:59' })
  assert.deepEqual(auditDayRange('2030-01-15', '2030-01-31'), { from: '2030-01-14T23:00:00', to: '2030-01-31T22:59:59' })
  // Summer time starts on 31 March 2030: that day begins at UTC+1 and ends at UTC+2.
  assert.deepEqual(auditDayRange('2030-03-31', '2030-03-31'), { from: '2030-03-30T23:00:00', to: '2030-03-31T21:59:59' })
  assert.deepEqual(auditDayRange('', ''), {})
  assert.deepEqual(auditDayRange('2030-07-10', ''), { from: '2030-07-09T22:00:00' })
  assert.deepEqual(auditDayRange('', 'garbage'), {})
})
