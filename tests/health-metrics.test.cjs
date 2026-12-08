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
  vm.runInNewContext(compiled, { module: loaded, exports: loaded.exports, Number, Date, Intl, String })
  return loaded.exports
}

const metrics = load('lib/health-metrics.ts')
const messages = Object.fromEntries(['en', 'de'].map(lang => [lang, JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'messages', `${lang}.json`), 'utf8'))]))

test('blood pressure needs two numbers; other types need one number, with either decimal mark', () => {
  assert.equal(metrics.normalizeMetricValue('blood_pressure', ' 120 / 80 '), '120/80')
  for (const bad of ['120', '120/', 'high', '1200/80', '120/80/60']) assert.equal(metrics.normalizeMetricValue('blood_pressure', bad), null, bad)
  assert.equal(metrics.normalizeMetricValue('temperature', '36,8'), '36.8')
  assert.equal(metrics.normalizeMetricValue('weight', '72.55'), '72.55')
  assert.equal(metrics.normalizeMetricValue('heart_rate', '72'), '72')
  for (const bad of ['', 'seventy', '72 bpm', '1,2,3', '12345', '-5', '36.888']) assert.equal(metrics.normalizeMetricValue('heart_rate', bad), null, bad)
})

test('stored numbers follow the reader decimal mark; other values stay as recorded', () => {
  assert.equal(metrics.formatMetricValue('36.8', 'de'), '36,8')
  assert.equal(metrics.formatMetricValue('36.8', 'en'), '36.8')
  assert.equal(metrics.formatMetricValue('120/80', 'de'), '120/80')
  assert.equal(metrics.formatMetricValue('normal', 'de'), 'normal')
})

test('the time field round-trips through the device clock and sends a UTC instant', () => {
  const instant = new Date(2030, 6, 8, 10, 15)
  const local = metrics.toLocalInputValue(instant)
  assert.equal(local, '2030-07-08T10:15')
  assert.equal(metrics.fromLocalInputValue(local), instant.toISOString())
  assert.equal(metrics.fromLocalInputValue('2030-07-08'), null)
  assert.equal(metrics.toLocalInputValue('not a date'), '')
})

test('a reading a few minutes ahead is tolerated; later ones are in the future', () => {
  const now = Date.UTC(2030, 6, 8, 10, 0)
  assert.equal(metrics.isFutureReading(new Date(now + 4 * 60_000).toISOString(), now), false)
  assert.equal(metrics.isFutureReading(new Date(now + 6 * 60_000).toISOString(), now), true)
})

test('unknown types get a readable English fallback, and every known type is translated', () => {
  assert.equal(metrics.humanizeMetricType('respiratory_rate'), 'Respiratory rate')
  assert.equal(metrics.metricTypeFor('respiratory_rate'), null)
  for (const lang of ['en', 'de']) for (const type of metrics.METRIC_TYPES) {
    assert.equal(typeof messages[lang].healthMetrics[type.key], 'string', `${lang} ${type.key}`)
    assert.ok(metrics.normalizeMetricValue(type.type, type.example), `${type.type} example is valid`)
  }
})
