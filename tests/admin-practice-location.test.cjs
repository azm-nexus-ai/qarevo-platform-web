const assert = require('node:assert/strict')
const fs = require('node:fs')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')
const compiled = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/admin-practice-location.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { module: compiled, exports: compiled.exports })
const h = compiled.exports
const provider = '22222222-2222-4222-8222-222222222222'
const reply = (changes = {}) => ({ provider_id: provider, address_line1: 'Synthetische Straße 1', address_line2: null, address_zip: '10115', address_city: 'Berlin',
  address_state: null, address_country: 'Germany', latitude: 52.52001, longitude: 13.40495, coordinates_status: 'set', can_edit: true, ...changes })
const draft = (changes = {}) => ({ line1: 'Synthetische Straße 1', line2: '', zip: '10115', city: 'Berlin', state: '', country: 'Germany', latitude: '52.5200066', longitude: '13.404954', reason: 'Synthetic move', ...changes })

test('the location reply is bound to one physician and refuses malformed values', () => {
  const location = h.practiceLocation(reply(), provider)
  assert.equal(location.city, 'Berlin'); assert.equal(location.line2, ''); assert.equal(location.canEdit, true); assert.equal(location.changed, null)
  assert.deepEqual(h.practiceLocation(reply({ changed: ['latitude'] }), provider).changed, ['latitude'])
  for (const change of [{ provider_id: '33333333-3333-4333-8333-333333333333' }, { can_edit: 'yes' }, { coordinates_status: 'unknown' }, { latitude: 91 }, { longitude: '13' },
    { latitude: Number.NaN }, { address_city: 5 }, { address_zip: 'x'.repeat(21) }, { changed: ['password'] }, { changed: 'latitude' }]) assert.equal(h.practiceLocation(reply(change), provider), null)
  assert.equal(h.practiceLocation(null, provider), null)
})

test('a draft shows stored coordinates only when they are plausible', () => {
  assert.equal(h.draftFrom(h.practiceLocation(reply(), provider)).latitude, '52.52001')
  assert.equal(h.draftFrom(h.practiceLocation(reply({ latitude: 0, longitude: 0, coordinates_status: 'invalid' }), provider)).latitude, '')
})

test('coordinates accept points, German commas and pairs copied from a map', () => {
  assert.equal(h.parseCoordinate('52.52'), 52.52); assert.equal(h.parseCoordinate(' 52,52 '), 52.52); assert.equal(h.parseCoordinate('−13.4'), -13.4); assert.equal(h.parseCoordinate('+8'), 8)
  for (const bad of ['', 'north', '52.5.2', '1e2', '52,5,2', '1234']) assert.ok(Number.isNaN(h.parseCoordinate(bad)), bad)
  assert.deepEqual([...h.splitCoordinatePair('52.520008, 13.404954')], ['52.520008', '13.404954'])
  assert.deepEqual([...h.splitCoordinatePair('(48.1374 11.5755)')], ['48.1374', '11.5755'])
  assert.equal(h.splitCoordinatePair('52,52'), null); assert.equal(h.splitCoordinatePair('52.5'), null)
})

test('the request mirrors the API: whole address, both coordinates or neither, never 0/0, five decimals', () => {
  const ok = h.locationRequest(draft({ line1: '  Synthetische   Straße 1 ', line2: '  ' }))
  assert.deepEqual({ ...ok.payload }, { address_line1: 'Synthetische Straße 1', address_line2: null, address_zip: '10115', address_city: 'Berlin', address_state: null,
    address_country: 'Germany', latitude: 52.52001, longitude: 13.40495, reason: 'Synthetic move' })
  const cleared = h.locationRequest(draft({ latitude: '', longitude: '' }))
  assert.equal(cleared.payload.latitude, null); assert.equal(cleared.payload.longitude, null)
  const cases = [[{ latitude: '' }, 'latitude'], [{ longitude: '' }, 'longitude'], [{ latitude: '90.1' }, 'latitude'], [{ longitude: '-180.5' }, 'longitude'],
    [{ latitude: '0.000001', longitude: '-0.000004' }, 'latitude'], [{ latitude: 'north' }, 'latitude'], [{ reason: 'no' }, 'reason'], [{ line1: 'a' }, 'line1'],
    [{ zip: '' }, 'zip'], [{ city: ' ' }, 'city'], [{ country: 'D' }, 'country'], [{ state: 'x'.repeat(101) }, 'state']]
  for (const [change, field] of cases) {
    const result = h.locationRequest(draft(change))
    assert.equal(result.payload, null, JSON.stringify(change)); assert.ok(result.errors[field], JSON.stringify(change))
  }
})

test('the map check link carries only the coordinates', () => {
  assert.equal(h.mapCheckUrl(52.52001, 13.40495), 'https://www.openstreetmap.org/?mlat=52.52001&mlon=13.40495#map=17/52.52001/13.40495')
})
