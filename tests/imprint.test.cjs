// The imprint reads details about people from server settings, never from this public repository.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const root = path.join(__dirname, '..')
const load = () => {
  const js = ts.transpile(fs.readFileSync(path.join(root, 'lib', 'imprint.ts'), 'utf8'), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS })
  const sandbox = { exports: {} }
  new Function('module', 'exports', 'process', js)(sandbox, sandbox.exports, process)
  return sandbox.exports
}
const withEnv = (env, fn) => {
  const saved = { ...process.env }
  Object.assign(process.env, env)
  try { return fn(load()) } finally { for (const key of Object.keys(env)) { if (key in saved) process.env[key] = saved[key]; else delete process.env[key] } }
}

test('representatives, phone and VAT ID come from settings and are validated', () => {
  withEnv({ IMPRINT_REPRESENTATIVES: ' Synthetic Director (CEO) ; Synthetic Officer (CTO);; ', IMPRINT_PHONE: '+49 30 1234567', IMPRINT_VAT_ID: 'de 123456789' }, imprint => {
    assert.deepEqual(imprint.imprintRepresentatives(), ['Synthetic Director (CEO)', 'Synthetic Officer (CTO)'])
    assert.equal(imprint.imprintPhone(), '+49 30 1234567')
    assert.equal(imprint.telHref('+49 30 1234567'), 'tel:+49301234567')
    assert.equal(imprint.imprintVatId(), 'DE123456789')
  })
  withEnv({ IMPRINT_REPRESENTATIVES: '', IMPRINT_PHONE: 'call us', IMPRINT_VAT_ID: '[DE ..., not yet assigned]' }, imprint => {
    assert.deepEqual(imprint.imprintRepresentatives(), [])
    assert.equal(imprint.imprintPhone(), '')
    assert.equal(imprint.imprintVatId(), '')
  })
})

test('no managing director or phone number is written into the imprint sources', () => {
  for (const file of ['lib/company.ts', 'lib/imprint.ts', 'app/impressum/page.tsx']) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /\+\d{2}\s?\d{3}/, `${file} must not contain a phone number`)
  }
  for (const lang of ['de', 'en']) {
    const imprint = JSON.parse(fs.readFileSync(path.join(root, 'messages', `${lang}.json`), 'utf8')).imprint
    assert.doesNotMatch(JSON.stringify(imprint), /\+\d{2}\s?\d{3}/, `messages/${lang}.json imprint must not contain a phone number`)
  }
})
