const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

function load(file, dependencies = {}) {
  const compiled = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText
  vm.runInNewContext(code, { module: compiled, exports: compiled.exports, require: name => dependencies[name] ?? require(name) }, { filename: file })
  return compiled.exports
}
const statuses = load('lib/clinical-status.ts')
const {medicalUploadError,MAX_MEDICAL_UPLOAD_BYTES} = load('lib/clinical-upload.ts', { '@/lib/client-errors': load('lib/client-errors.ts') })
const Badge = load('components/ui/ClinicalStatusBadge.tsx', {
  '@/lib/clinical-status': statuses,
  '@/components/patient/PatientPortalPrimitives': {
    PortalBadge: ({children, tone}) => React.createElement('span', { 'data-semantic-tone': tone }, children),
  },
}).default

test('canonical consultation states and supported legacy aliases retain exact meanings', () => {
  for (const [value, label] of [['SCHEDULED', 'Scheduled'], [' started ', 'In progress'], ['in_progress', 'In progress'], ['ENDED', 'Ended'], ['completed', 'Completed'], ['CANCELLED', 'Cancelled']]) {
    assert.equal(statuses.clinicalStatus(value, 'consultation').label, label)
  }
})

test('unknown or absent status remains visible and neutral rather than implying success', () => {
  for (const value of ['', null, undefined, {}, 1]) {
    const result = statuses.clinicalStatus(value, 'medication')
    assert.equal(result.label, 'Status unavailable')
    assert.equal(result.tone, 'neutral')
  }
  assert.equal(statuses.clinicalStatus('EXTERNAL_REVIEW', 'medication').label, 'EXTERNAL REVIEW')
  assert.equal(statuses.clinicalStatus('EXTERNAL_REVIEW', 'medication').tone, 'neutral')
})

test('medication, care-plan and diagnostic lifecycles are domain-specific', () => {
  assert.equal(statuses.clinicalStatus('Active', 'medication').tone, 'success')
  assert.equal(statuses.clinicalStatus('Active', 'care-plan').tone, 'info')
  assert.equal(statuses.clinicalStatus('Completed', 'medication').tone, 'neutral')
  assert.equal(statuses.clinicalStatus('Completed', 'care-plan').tone, 'success')
  assert.equal(statuses.clinicalStatus('on-hold', 'medication').tone, 'warning')
  assert.equal(statuses.clinicalStatus('Results Available', 'lab-request').label, 'Results available')
  assert.equal(statuses.clinicalStatus('Booked', 'lab-request').tone, 'info')
  assert.equal(statuses.clinicalStatus('Collected', 'lab-request').label, 'Collected')
  assert.equal(statuses.clinicalStatus('Processing', 'lab-request').tone, 'info')
  assert.equal(statuses.clinicalStatus('STARTED', 'episode').tone, 'neutral')
})

// The badge translates its label, so it renders inside the same provider as the app.
const { NextIntlClientProvider } = require('next-intl')
const inLocale = (locale, element) => renderToStaticMarkup(React.createElement(NextIntlClientProvider, { locale, messages: JSON.parse(fs.readFileSync(`messages/${locale}.json`, 'utf8')) }, element))

test('shared badge renders readable status with a semantic tone in either theme', () => {
  const html = inLocale('en', React.createElement(Badge, {status: 'Stopped', domain: 'medication'}))
  assert.match(html, /Stopped/)
  assert.match(inLocale('de', React.createElement(Badge, {status: 'NO_SHOW', domain: 'appointment'})), /Nicht wahrgenommen/)
  assert.match(html, /data-status-tone="neutral"/)
  assert.doesNotMatch(html, /#[0-9a-f]{3,8}|rgb\(/i)
})

test('medical attachment limit fits the current multipart BFF ceiling and rejects empty/oversized files', () => {
  assert.equal(MAX_MEDICAL_UPLOAD_BYTES,3*1024*1024)
  assert.equal(medicalUploadError(MAX_MEDICAL_UPLOAD_BYTES),null)
  assert.match(medicalUploadError(MAX_MEDICAL_UPLOAD_BYTES+1),/3 MB or smaller/)
  assert.match(medicalUploadError(0),/non-empty/)
})

test('appointment badges distinguish bookings, completion, nonattendance and cancellation', () => {
  for (const [state,label,tone] of [['booked','Booked','info'],['SCHEDULED','Scheduled','info'],['completed','Completed','success'],['NO_SHOW','Not attended','warning'],['cancelled','Cancelled','neutral']]) {
    assert.equal(statuses.clinicalStatus(state,'appointment').label,label)
    assert.equal(statuses.clinicalStatus(state,'appointment').tone,tone)
  }
})

test('episode states from the clinical workflow service read as words in both languages', () => {
  for (const [state, label, tone] of [['physician_review', 'Physician review', 'warning'], ['READY_FOR_CLINICIAN', 'Ready for physician', 'warning'], ['care_completed', 'Care completed', 'success'], ['terminal_non_care', 'Closed without care', 'neutral'], ['no_show', 'Not attended', 'warning']]) {
    assert.equal(statuses.clinicalStatus(state, 'episode').label, label)
    assert.equal(statuses.clinicalStatus(state, 'episode').tone, tone)
  }
  assert.match(inLocale('de', React.createElement(Badge, {status: 'physician_review', domain: 'episode'})), /Ärztliche Prüfung/)
  assert.match(inLocale('de', React.createElement(Badge, {status: 'needs_documentation', domain: 'episode'})), /Dokumentation offen/)
})

test('every known status label has an English and a German translation', () => {
  const source = fs.readFileSync('lib/clinical-status.ts', 'utf8')
  const labels = [...new Set([...source.matchAll(/label: '([^']+)'/g)].map(match => match[1]))]
  const key = label => (label.match(/[A-Za-z]+/g) ?? []).map((word, index) => index ? word[0].toUpperCase() + word.slice(1).toLowerCase() : word.toLowerCase()).join('')
  for (const locale of ['en', 'de']) {
    const messages = JSON.parse(fs.readFileSync(`messages/${locale}.json`, 'utf8')).clinicalStatus
    for (const label of labels) assert.ok(messages[key(label)], `${locale} clinicalStatus.${key(label)} for "${label}"`)
  }
})
