const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'find-doctor-handoff.ts'), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const loaded = { exports: {} }
vm.runInNewContext(compiled, { module: loaded, exports: loaded.exports, Number, Set, URLSearchParams })
const { handOffSpecialty, takeHandedOffSpecialty, doctorSearchBody } = loaded.exports

const ALLOWED = ['All', 'General Practice', 'Cardiology', 'Mental Health']

function memoryStorage() {
  const values = new Map()
  return {
    values,
    getItem: key => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
}

test('a handed-off specialty is read once and then forgotten', () => {
  const storage = memoryStorage()
  handOffSpecialty('Cardiology', storage)
  assert.equal(takeHandedOffSpecialty(ALLOWED, storage), 'Cardiology')
  assert.equal(takeHandedOffSpecialty(ALLOWED, storage), null)
  assert.equal(storage.values.size, 0)
})

test('dashboard names map to the search filter, and unknown values are dropped', () => {
  const storage = memoryStorage()
  handOffSpecialty('Psychiatry', storage)
  assert.equal(takeHandedOffSpecialty(ALLOWED, storage), 'Mental Health')
  for (const value of ['All', 'Synthetic unknown specialty', '<script>']) {
    handOffSpecialty(value, storage)
    assert.equal(takeHandedOffSpecialty(ALLOWED, storage), null)
    assert.equal(storage.values.size, 0)
  }
})

test('missing or failing storage never throws', () => {
  const failing = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') }, removeItem() { throw new Error('denied') } }
  assert.doesNotThrow(() => handOffSpecialty('Cardiology', failing))
  assert.equal(takeHandedOffSpecialty(ALLOWED, failing), null)
  assert.doesNotThrow(() => handOffSpecialty('Cardiology', null))
  assert.equal(takeHandedOffSpecialty(ALLOWED, null), null)
})

test('search filters become a body with numbers as numbers', () => {
  const params = new URLSearchParams({ q: 'Synthetic chest pain', specialty: 'Cardiology', rating: '4.5', page: '2', page_size: '12', sort: 'highest-rated' })
  assert.deepEqual({ ...doctorSearchBody(params) }, { q: 'Synthetic chest pain', specialty: 'Cardiology', rating: 4.5, page: 2, page_size: 12, sort: 'highest-rated' })
  // A value that is not a number stays text, so the API refuses it rather than guessing.
  assert.deepEqual({ ...doctorSearchBody(new URLSearchParams({ page: 'next', rating: '' })) }, { page: 'next', rating: '' })
})
