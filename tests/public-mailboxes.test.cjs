const test = require('node:test')
const assert = require('node:assert/strict')
const { hasPrivateMailbox, checkIndex } = require('../scripts/check-public-mailboxes.cjs')

// Assemble negative fixtures so the test source itself is safe to publish.
const candidate = ['synthetic.person+tag', 'mail.supplier.tld'].join('@')

test('ordinary addresses, including mailto links and names on the company domain, need review', () => {
  for (const address of [candidate, candidate.toUpperCase(), ['übung', 'büro.tld'].join('@'),
    ['synthetic', 'qarevohealth.com'].join('@'), ['info+synthetic', 'qarevohealth.com'].join('@')]) {
    assert.equal(hasPrivateMailbox(`<a href="mailto:${address}?subject=Test">`), true)
  }
})

test('only exact public contacts and reserved example domains pass', () => {
  for (const address of ['info@qarevohealth.com', 'SUPPORT@QAREVOHEALTH.COM',
    'synthetic+one@example.test', 'synthetic@example.org', 'synthetic@sub.example.net',
    'synthetic@local.invalid', 'synthetic@unit.example']) {
    assert.equal(hasPrivateMailbox(address + '.'), false)
  }
  for (const address of ['info@qarevohealth.com', 'synthetic@example.test', 'synthetic@example.org']) {
    assert.equal(hasPrivateMailbox(address + '.supplier.tld'), true)
  }
  assert.equal(hasPrivateMailbox('support@qarevohealth.com, ' + candidate), true)
})

test('dependency versions and scoped imports are not mailboxes', () => {
  assert.equal(hasPrivateMailbox('pnpm@10.28.0 @playwright/test react@19.2.3 @/lib/company'), false)
})

test('reports only a safe path and line number, even with multiple matches or unusual filenames', () => {
  const record = (file, line, text) => [file, line, text].join('\0') + '\n'
  const rows = record('docs/guide.md', 7, 'private context ' + candidate + ' ' + candidate)
    + record('tests/example.cjs', 2, 'synthetic@example.test')
    + record('::warning::' + candidate, 3, candidate)
  assert.deepEqual(checkIndex('docs/guide.md\0', rows), ['docs/guide.md:7', '[redacted path]:3'])
  assert.deepEqual(checkIndex(candidate + '.txt\0', ''), ['[redacted path]'])
})

test('an empty search is valid but malformed Git output fails closed', () => {
  assert.deepEqual(checkIndex('package.json\0', ''), [])
  assert.throws(() => checkIndex('', candidate), { message: 'Unexpected Git search output' })
})
