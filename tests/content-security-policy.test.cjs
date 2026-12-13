const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

function load(relative) {
  const filename = path.resolve(__dirname, '..', relative)
  const loadedModule = { exports: {} }
  const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  vm.runInNewContext(source, {
    module: loadedModule, exports: loadedModule.exports, crypto: globalThis.crypto, btoa, Uint8Array,
    require(dependency) { throw new Error('Unexpected dependency: ' + dependency) },
  })
  return loadedModule.exports
}
const { BASELINE_POLICY, createNonce, pagePolicy } = load('lib/server/content-security-policy.ts')
const directives = policy => Object.fromEntries(policy.split('; ').map(part => { const [name, ...sources] = part.split(' '); return [name, sources] }))

test('a nonce is 16 random bytes in base64 and differs per request', () => {
  const seen = new Set()
  for (let i = 0; i < 200; i++) {
    const nonce = createNonce()
    assert.match(nonce, /^[A-Za-z0-9+/]{22}==$/)
    seen.add(nonce)
  }
  assert.equal(seen.size, 200)
  assert.equal(createNonce(bytes => bytes.fill(0)), 'AAAAAAAAAAAAAAAAAAAAAA==')
})

test('pages run only scripts carrying the nonce, and keep the baseline', () => {
  const nonce = createNonce()
  const policy = directives(pagePolicy(nonce))
  assert.deepEqual(policy['script-src'], [`'nonce-${nonce}'`, "'strict-dynamic'", "'unsafe-inline'", 'https:'])
  assert.deepEqual(policy['worker-src'], ["'self'", 'blob:'])
  assert.deepEqual(policy['frame-ancestors'], ["'self'"])
  assert.deepEqual(policy['base-uri'], ["'self'"])
  assert.deepEqual(policy['object-src'], ["'none'"])
  assert.deepEqual(policy['form-action'], ["'self'"])
  assert.ok(!pagePolicy(nonce).includes('unsafe-eval'), 'production never allows eval')
  assert.ok(directives(pagePolicy(nonce, { development: true }))['script-src'].includes("'unsafe-eval'"))
})

test('a malformed nonce cannot widen the policy', () => {
  for (const bad of ['', 'abc', "AAAAAAAAAAAAAAAAAAAAAA==' 'unsafe-eval", 'AAAAAAAAAAAAAAAAAAAAAA==; script-src *', 'A'.repeat(24), 'AAAAAAAAAAAAAAAAAAAAAA-_']) {
    assert.throws(() => pagePolicy(bad), /16 random bytes/)
  }
})

test('the baseline for the BFF and static files restricts framing but not scripts', () => {
  const policy = directives(BASELINE_POLICY)
  assert.deepEqual(Object.keys(policy).sort(), ['base-uri', 'form-action', 'frame-ancestors', 'object-src'])
})
