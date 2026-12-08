const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function load(file) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const loaded = { exports: {} }
  vm.runInNewContext(compiled, { module: loaded, exports: loaded.exports })
  return loaded.exports
}

const exceptions = load('lib/admin-exceptions.ts')
const messages = Object.fromEntries(['en', 'de'].map(lang => [lang, JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'messages', `${lang}.json`), 'utf8'))]))

test('statuses and severities read the API upper-case values and the older lower-case names', () => {
  assert.equal(exceptions.exceptionStatus('PENDING'), 'PENDING')
  assert.equal(exceptions.exceptionStatus('open'), 'PENDING')
  assert.equal(exceptions.exceptionStatus('in_progress'), 'IN_PROGRESS')
  assert.equal(exceptions.exceptionStatus('archived'), null)
  assert.equal(exceptions.exceptionSeverity('critical'), 'CRITICAL')
  assert.equal(exceptions.exceptionSeverity(undefined), null)
})

test('actions follow the API: open or in progress can be assigned and resolved; only resolved can be closed', () => {
  assert.deepEqual([...exceptions.exceptionActions('PENDING')], ['assign', 'resolve'])
  assert.deepEqual([...exceptions.exceptionActions('IN_PROGRESS')], ['assign', 'resolve'])
  assert.deepEqual([...exceptions.exceptionActions('RESOLVED')], ['close'])
  assert.deepEqual([...exceptions.exceptionActions('CLOSED')], [])
  assert.deepEqual([...exceptions.exceptionActions('unknown')], [])
})

test('counts and resolution notes are read whichever shape the API sends', () => {
  assert.equal(exceptions.countFor({ PENDING: 2, open: 1, CRITICAL: 4 }, 'PENDING'), 3)
  assert.equal(exceptions.countFor({ CRITICAL: 4 }, 'CRITICAL'), 4)
  assert.equal(exceptions.countFor(undefined, 'PENDING'), 0)
  assert.equal(exceptions.resolutionNotes({ details: { resolution_notes: ' Synthetic retry fixed it ' } }), 'Synthetic retry fixed it')
  assert.equal(exceptions.resolutionNotes({ resolution_notes: 'Synthetic top-level note', details: {} }), 'Synthetic top-level note')
  assert.equal(exceptions.resolutionNotes({ details: null }), '')
})

test('every status and severity has a label in English and German', () => {
  for (const lang of ['en', 'de']) {
    for (const status of exceptions.EXCEPTION_STATUSES) assert.equal(typeof messages[lang].adminExceptions.status[exceptions.exceptionKey(status)], 'string', `${lang} ${status}`)
    for (const severity of exceptions.EXCEPTION_SEVERITIES) assert.equal(typeof messages[lang].adminExceptions.severity[exceptions.exceptionKey(severity)], 'string', `${lang} ${severity}`)
  }
})
