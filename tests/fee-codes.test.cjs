const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const calls = []
const api = {
  apiGet: (...args) => { calls.push(['GET', ...args]); return Promise.resolve({}) },
  apiPut: (...args) => { calls.push(['PUT', ...args]); return Promise.resolve({}) },
  apiPost: (...args) => { calls.push(['POST', ...args]); return Promise.resolve({}) },
}
const compiled = { exports: {} }
const code = ts.transpileModule(fs.readFileSync('lib/fee-codes.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
vm.runInNewContext(code, { module: compiled, exports: compiled.exports, require: name => { if (name === './api') return api; throw new Error(name) } })
// Values made inside the module's context have that context's prototypes; compare their plain form.
const same = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected)
const { billingStage, checkDraft, factorText, feeCents, hundredths, parseFeeState, releaseAppointmentFees, saveAppointmentFees } = compiled.exports

const catalogCode = (code, points, extra = {}) => ({ code, points, kind: 'PERSONAL', label_de: `Synthetische Leistung ${code}`, threshold: '2.30', maximum: '3.50', fee_at_threshold_cents: 0, excludes: [], only_with: null, ...extra })
const response = (overrides = {}) => ({
  enabled: true, eligible: true, reason: null, coverage_type: 'SELF_PAY', release_requires_review: false, selection: null,
  catalog: { key: 'DE-GOAE-STARTER-2026-12', status: 'DRAFT_NOT_REVIEWED', point_value_cents: '5.82873',
    codes: [catalogCode('1', 80), catalogCode('3', 150, { only_with: ['5', '6', '7', '8', '800', '801'] }), catalogCode('5', 80),
      catalogCode('34', 300, { excludes: ['1', '2', '3', '4', '15', '30'] }), catalogCode('70', 40)] },
  ...overrides,
})

test('multipliers are read in either decimal notation, with at most two decimals', () => {
  assert.equal(hundredths('2,3'), 230)
  assert.equal(hundredths('2.30'), 230)
  assert.equal(hundredths(3.5), 350)
  assert.equal(hundredths('1'), 100)
  for (const bad of ['2.345', '', 'two', '-1', '2.3.4', null, undefined, '1e2']) assert.equal(hundredths(bad), null, String(bad))
  assert.equal(factorText(230, 'de'), '2,30')
  assert.equal(factorText(230, 'en'), '2.30')
})

test('fees match the published GOÄ amounts and the API rounding', () => {
  const value = 582873
  assert.equal(feeCents(80, 230, value), 1072)
  assert.equal(feeCents(80, 350, value), 1632)
  assert.equal(feeCents(150, 230, value), 2011)
  assert.equal(feeCents(150, 350, value), 3060)
  assert.equal(feeCents(300, 230, value), 4022)
  assert.equal(feeCents(40, 230, value), 536)
  assert.equal(feeCents(80, 100, value), 466)
})

test('the state is hidden when the feature is off or the answer is not this shape', () => {
  assert.equal(parseFeeState({ enabled: false }), null)
  assert.equal(parseFeeState(null), null)
  assert.equal(parseFeeState(response({ catalog: { key: 'x', point_value_cents: 'abc', codes: [] } })), null)
  assert.equal(parseFeeState(response({ selection: { status: 'OTHER', version: 1, items: [] } })), null)
  const state = parseFeeState(response())
  assert.equal(state.eligible, true)
  assert.equal(state.catalog.reviewed, false)
  assert.equal(state.catalog.pointValue, 582873)
  same(state.catalog.codes.map(item => item.code), ['1', '3', '5', '34', '70'])
  const statutory = parseFeeState(response({ eligible: false, reason: 'STATUTORY' }))
  assert.equal(statutory.reason, 'STATUTORY')
  const saved = parseFeeState(response({ selection: { status: 'DRAFT', version: 2, total_cents: 1072, released_at: null,
    items: [{ code: '1', points: 80, factor: '2.30', amount_cents: 1072, justification: null, label_de: 'Beratung' }] } }))
  assert.equal(saved.selection.version, 2)
  assert.equal(saved.selection.items[0].factor, 230)
})

test('the draft check mirrors the API rules', () => {
  const { catalog } = parseFeeState(response())
  const row = (code, factor, justification = '') => ({ code, factor, justification })
  same(checkDraft([row('1', '2,3'), row('5', '2,3')], catalog), { problems: [null, null], conflict: null })
  same(checkDraft([row('1', '2,4')], catalog).problems, ['justification'])
  same(checkDraft([row('1', '2,4', 'Synthetic reason')], catalog).problems, [null])
  same(checkDraft([row('1', '3,6', 'Synthetic')], catalog).problems, ['factor'])
  same(checkDraft([row('1', '0,9')], catalog).problems, ['factor'])
  same(checkDraft([row('1', '2,345')], catalog).problems, ['factor'])
  same(checkDraft([row('99', '2,3')], catalog).problems, ['unknown'])
  same(checkDraft([row('1', '2,3'), row('1', '1')], catalog).problems, [null, 'duplicate'])
  same(checkDraft([row('1', '2,4', 'x'.repeat(501))], catalog).problems, ['tooLong'])
  same(checkDraft([row('3', '2,3'), row('70', '2,3')], catalog).conflict, ['3', '70'])
  same(checkDraft([row('1', '2,3'), row('3', '2,3')], catalog).conflict, ['1', '3'])
  same(checkDraft([row('34', '2,3'), row('1', '2,3')], catalog).conflict, ['34', '1'])
  assert.equal(checkDraft([row('3', '2,3'), row('5', '2,3')], catalog).conflict, null)
})

test('saving sends dotted multipliers and the version it was based on; releasing always sends one', async () => {
  calls.length = 0
  await saveAppointmentFees('appointment/1', [{ code: '1', factor: '2,3', justification: '  ' }], null)
  await saveAppointmentFees('appointment/1', [{ code: '5', factor: '3,5', justification: ' Synthetic reason ' }], 4)
  await releaseAppointmentFees('appointment/1', 5)
  same(calls[0], ['PUT', '/api/v1/doctor/appointments/appointment%2F1/fees', { items: [{ code: '1', factor: '2.30', justification: null }] }, null])
  same(calls[1], ['PUT', '/api/v1/doctor/appointments/appointment%2F1/fees', { items: [{ code: '5', factor: '3.50', justification: 'Synthetic reason' }] }, { 'If-Match': '"4"' }])
  same(calls[2], ['POST', '/api/v1/doctor/appointments/appointment%2F1/fees/release', {}, { 'If-Match': '"5"' }])
})

test('the case status billing step follows the fee state and never claims more than a release', () => {
  const stage = value => JSON.parse(JSON.stringify(billingStage(parseFeeState(value))))
  const chosen = status => ({ status, version: 2, total_cents: 1072, released_at: status === 'RELEASED' ? '2026-12-14T09:30:00Z' : null,
    items: [{ code: '1', points: 80, factor: '2.30', amount_cents: 1072, justification: null, label_de: 'Synthetische Beratung' }] })
  same(stage({ enabled: false }), { kind: 'off' })
  same(stage(null), { kind: 'off' })
  same(stage(response({ eligible: false, reason: 'STATUTORY' })), { kind: 'statutory' })
  same(stage(response({ eligible: false, reason: 'VISIT_NOT_HELD' })), { kind: 'notHeld' })
  same(stage(response({ eligible: false, reason: 'NOT_STARTED' })), { kind: 'notStarted' })
  same(stage(response({ eligible: false, reason: 'SOMETHING_NEW' })), { kind: 'notStarted' })
  same(stage(response()), { kind: 'none' })
  same(stage(response({ selection: chosen('DRAFT') })), { kind: 'draft' })
  same(stage(response({ selection: chosen('RELEASED') })), { kind: 'released', releasedAt: '2026-12-14T09:30:00Z' })
})
