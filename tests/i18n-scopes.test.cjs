// Each portal sends only the translation namespaces its components use (scripts/i18n-scopes.cjs).
// A stale list would show raw message keys in the browser, so the build fails until it is regenerated.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { computeScopes, serialise, OUTPUT } = require('../scripts/i18n-scopes.cjs')

test('every translation namespace can be traced to the portal that uses it', () => {
  const { problems } = computeScopes()
  assert.deepEqual(problems, [], 'use string-literal namespaces in useTranslations/getTranslations')
})

test('i18n/scopes.generated.json is current (run: node scripts/i18n-scopes.cjs)', () => {
  const { scopes } = computeScopes()
  assert.equal(fs.readFileSync(OUTPUT, 'utf8'), serialise(scopes))
})

test('the root set stays small: portal namespaces belong to their portal', () => {
  const { scopes } = computeScopes()
  const catalogue = JSON.parse(fs.readFileSync(require('node:path').join(__dirname, '..', 'messages', 'en.json'), 'utf8'))
  const size = JSON.stringify(Object.fromEntries(scopes.root.map(name => [name, catalogue[name]]))).length
  assert.ok(size < 60_000, `root messages are ${size} bytes; move portal namespaces out of shared root components`)
})
