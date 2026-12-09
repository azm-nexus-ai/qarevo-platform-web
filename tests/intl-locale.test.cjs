const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const ts = require('typescript')

const source = ts.transpileModule(fs.readFileSync('lib/intl-locale.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const module_ = { exports: {} }
new Function('module', 'exports', source)(module_, module_.exports)
const { intlLocale } = module_.exports

test('dates follow the app language and English writes the day first', () => {
  assert.equal(intlLocale('de'), 'de-DE')
  assert.equal(intlLocale('de-AT'), 'de-DE')
  for (const value of ['en', 'en-US', '', null, undefined]) assert.equal(intlLocale(value), 'en-GB')
  const day = new Date('2030-07-10T10:00:00Z')
  assert.equal(day.toLocaleDateString(intlLocale('en'), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }), '10 Jul 2030')
  assert.equal(day.toLocaleDateString(intlLocale('de'), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }), '10. Juli 2030')
})
