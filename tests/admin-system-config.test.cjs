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

const config = load('lib/admin-system-config.ts')
const plain = value => JSON.parse(JSON.stringify(value))
const messages = Object.fromEntries(['en', 'de'].map(lang => [lang, JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'messages', `${lang}.json`), 'utf8'))]))

test('identifiers and categories follow the API response', () => {
  assert.equal(config.configId({ id: 'abc', config_id: 'old' }), 'abc')
  assert.equal(config.configId({ config_id: 'old' }), 'old')
  assert.equal(config.configId({}), '')
  assert.equal(config.configCategory('FEATURE_FLAG'), 'FEATURE_FLAG')
  assert.equal(config.configCategory(' limit '), 'LIMIT')
  assert.equal(config.configCategory('features'), null)
  assert.deepEqual([...config.CONFIG_CATEGORIES], ['FEATURE_FLAG', 'LIMIT', 'INTEGRATION'])
  for (const category of config.CONFIG_CATEGORIES) {
    for (const lang of ['en', 'de']) assert.ok(messages[lang].adminSystemConfig.categories[config.categoryKey(category)], `${lang} ${category}`)
  }
})

test('stored values map to an editor type and back without changing them', () => {
  const samples = [[true, 'boolean'], [false, 'boolean'], [100, 'number'], [2.5, 'number'], ['eu-central-1', 'text'], ['', 'text'], [null, 'text'],
    [['de', 'en'], 'json'], [{ limit: 5, nested: { on: true } }, 'json']]
  for (const [value, kind] of samples) {
    assert.equal(config.valueKind(value), kind, JSON.stringify(value))
    if (value === null) continue
    const parsed = config.parseValue(kind, config.valueDraft(value))
    assert.equal(parsed.ok, true)
    assert.deepEqual(plain(parsed.value), value)
  }
})

test('values are parsed by type and refuse input that does not fit', () => {
  assert.deepEqual(plain(config.parseValue('boolean', 'false')), { ok: true, value: false })
  assert.deepEqual(plain(config.parseValue('boolean', 'yes')), { ok: false, error: 'boolean' })
  assert.deepEqual(plain(config.parseValue('number', ' 2,5 ')), { ok: true, value: 2.5 })
  assert.deepEqual(plain(config.parseValue('number', '-3')), { ok: true, value: -3 })
  for (const bad of ['', '1e5', '12abc', 'NaN', '1.2.3']) assert.deepEqual(plain(config.parseValue('number', bad)), { ok: false, error: 'number' }, bad)
  assert.deepEqual(plain(config.parseValue('text', '  keeps spaces ')), { ok: true, value: '  keeps spaces ' })
  assert.deepEqual(plain(config.parseValue('json', '{"a": [1, 2]}')), { ok: true, value: { a: [1, 2] } })
  assert.deepEqual(plain(config.parseValue('json', '{a: 1}')), { ok: false, error: 'json' })
})

test('keys must be lower-case identifiers the API accepts', () => {
  assert.equal(config.keyProblem(''), 'required')
  assert.equal(config.keyProblem('   '), 'required')
  for (const good of ['maintenance_mode', 'security.admin_two_factor_required', 'booking.window-days', 'ab']) assert.equal(config.keyProblem(good), null, good)
  for (const bad of ['Maintenance', '1abc', 'a', 'with space', 'x'.repeat(101), 'ümlaut']) assert.equal(config.keyProblem(bad), 'format', bad)
})

test('long JSON values are shortened for the list only', () => {
  assert.equal(config.compactJson({ a: 1 }), '{"a":1}')
  const long = config.compactJson({ text: 'x'.repeat(300) }, 40)
  assert.equal(long.length, 40)
  assert.ok(long.endsWith('…'))
})
