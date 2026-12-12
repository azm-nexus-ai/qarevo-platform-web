const assert = require('node:assert/strict')
const fs = require('node:fs')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')
const compiled = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/triage.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { module: compiled, exports: compiled.exports })
const h = compiled.exports
const en = JSON.parse(fs.readFileSync('messages/en.json', 'utf8'))
const de = JSON.parse(fs.readFileSync('messages/de.json', 'utf8'))

test('only the three clinician levels exist and each has a label and a tone', () => {
  assert.deepEqual([...h.TRIAGE_LEVELS], ['urgent', 'in_person', 'routine'])
  for (const level of h.TRIAGE_LEVELS) {
    assert.equal(h.isTriageLevel(level), true)
    for (const messages of [en, de]) assert.ok(messages.doctorTriage.level[h.triageLevelKey(level)], level)
  }
  for (const other of ['emergency', 'AI_SUGGESTION', '', null, undefined, 3]) {
    assert.equal(h.isTriageLevel(other), false)
    assert.equal(h.triageLevelKey(other), 'notAssessed')
    assert.equal(h.triageTone(other), 'neutral')
  }
  assert.deepEqual([...h.TRIAGE_LEVELS].map(h.triageTone), ['danger', 'warning', 'info'])
})

test('a departure from the booking needs a reason; nothing is preselected', () => {
  assert.equal(h.triageProblem(null, 'Synthetic reason'), 'chooseLevel')
  assert.equal(h.triageProblem('urgent', '   '), 'reasonRequired')
  assert.equal(h.triageProblem('in_person', ''), 'reasonRequired')
  assert.equal(h.triageProblem('routine', ''), null)
  assert.equal(h.triageProblem('urgent', 'Synthetic reason'), null)
  assert.equal(h.triageProblem('routine', 'x'.repeat(501)), 'reasonTooLong')
  assert.equal(h.triageProblem('routine', ` ${'x'.repeat(500)} `), null)
  for (const key of ['chooseLevel', 'reasonRequired', 'reasonTooLong']) assert.ok(en.doctorTriage.form[key] && de.doctorTriage.form[key])
})

test('closed cases match the clinical service and safety outcomes are all labelled', () => {
  for (const status of ['cancelled', 'expired', 'terminal_non_care', 'care_completed', 'completed', 'outcome_pending', 'CARE_CLOSED'])
    assert.equal(h.triageClosed(status), true, status)
  for (const status of ['upcoming', 'ready_for_doctor', 'in_consultation', 'no_show', 'on_hold', '', null]) assert.equal(h.triageClosed(status), false)
  for (const outcome of h.SAFETY_OUTCOMES) {
    const key = h.safetyOutcomeKey(outcome)
    assert.ok(key && en.doctorTriage.safety[key] && de.doctorTriage.safety[key], outcome)
  }
  assert.equal(h.safetyOutcomeKey('SOMETHING'), null)
})
