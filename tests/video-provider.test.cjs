const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const compiled = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/video-provider.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { module: compiled, exports: compiled.exports, require })
const { resolveVideoJoin, createSupportedVideoConnection } = compiled.exports
const base = () => ({ meeting_id: 'synthetic-meeting', attendee_id: 'synthetic-attendee', join_token: 'synthetic-private-token', media_placement: {} })
const simulated = () => ({ ...base(), media_placement: { Provider: 'simulated', SignalUrl: '/api/v1/video/simulated/signal', MeetingId: 'synthetic-meeting' } })
const refusal = code => error => error.name === 'VideoJoinFailure' && error.code === code

test('legacy SDK payloads retain exact credentials and do not require unused navigation metadata', () => {
  const payload = Object.freeze({ ...base(), media_placement: Object.freeze({ AudioHostUrl: 'synthetic.example.test:443' }) })
  const result = resolveVideoJoin(payload)
  assert.equal(result.provider, 'chime')
  assert.equal(result.payload, payload)
  assert.equal(result.payload.join_token, 'synthetic-private-token')
})

test('both supported provider declarations select explicitly', () => {
  for (const payload of [{ ...base(), provider: 'chime' }, { ...base(), media_placement: { Provider: 'chime' } }]) assert.equal(resolveVideoJoin(payload).provider, 'chime')
  assert.equal(resolveVideoJoin(simulated()).provider, 'simulated')
})

test('invalid room structures and missing credentials are refused', () => {
  const invalid = [null, undefined, [], '', 1, {}, ...['meeting_id', 'attendee_id', 'join_token'].flatMap(key => [undefined, '', '  ', 1, {}].map(value => ({ ...base(), [key]: value }))), ...[null, [], '', 1, { AudioHostUrl: 1 }].map(value => ({ ...base(), media_placement: value }))]
  for (const payload of invalid) assert.throws(() => resolveVideoJoin(payload), refusal('INVALID_RESPONSE'))
})

test('unsupported providers never silently become Chime', () => {
  for (const name of ['synthetic-external-provider', '', null, 1]) assert.throws(() => resolveVideoJoin({ ...base(), provider: name }), refusal('UNSUPPORTED_PROVIDER'))
  assert.throws(() => resolveVideoJoin({ ...base(), media_placement: { Provider: 'synthetic-external-provider' } }), refusal('UNSUPPORTED_PROVIDER'))
})

test('conflicting top-level and placement providers are refused', () => {
  assert.throws(() => resolveVideoJoin({ ...simulated(), provider: 'chime' }), refusal('INVALID_RESPONSE'))
  assert.throws(() => resolveVideoJoin({ ...base(), provider: 'simulated', media_placement: { Provider: 'chime' } }), refusal('INVALID_RESPONSE'))
})

test('simulated rooms must name their own meeting and the supported local signaling path', () => {
  for (const extra of [{ MeetingId: 'different-meeting' }, { MeetingId: '' }, { SignalUrl: 'https://synthetic.example.test/signal' }, { SignalUrl: '' }]) {
    assert.throws(() => resolveVideoJoin({ ...simulated(), media_placement: { ...simulated().media_placement, ...extra } }), refusal('INVALID_RESPONSE'))
  }
})

test('invalid and unsupported responses load no media client', async () => {
  let loads = 0
  const loaders = { chime: async () => { loads++; throw Error('Must not load') }, simulated: async () => { loads++; throw Error('Must not load') } }
  await assert.rejects(createSupportedVideoConnection(null, {}, {}, loaders), refusal('INVALID_RESPONSE'))
  await assert.rejects(createSupportedVideoConnection({ ...base(), provider: 'synthetic-external-provider' }, {}, {}, loaders), refusal('UNSUPPORTED_PROVIDER'))
  assert.equal(loads, 0)
})

test('legacy SDK connections use only the selected injected client', async () => {
  const payload = base(), audio = {}, events = {}, room = { stop() {} }
  let calls = 0
  const result = await createSupportedVideoConnection(payload, audio, events, {
    chime: async () => ({ createVideoConnection: async (p, a, e) => { calls++; assert.equal(p, payload); assert.equal(a, audio); assert.equal(e, events); return room } }),
    simulated: async () => { throw Error('Wrong client') },
  })
  assert.equal(result, room); assert.equal(calls, 1)
})

test('simulated rooms use only their own injected client', async () => {
  const payload = simulated(), room = { stop() {} }
  const result = await createSupportedVideoConnection(payload, {}, {}, {
    simulated: async () => ({ createSimulatedConnection: async p => { assert.equal(p, payload); return room } }),
    chime: async () => { throw Error('Wrong client') },
  })
  assert.equal(result, room)
})

test('refusals never echo provider names or room credentials', () => {
  assert.throws(() => resolveVideoJoin({ ...base(), provider: 'synthetic-private-provider-name' }), error => {
    assert.equal(error.code, 'UNSUPPORTED_PROVIDER')
    assert.doesNotMatch(error.message, /synthetic-private-provider-name|synthetic-private-token|synthetic-meeting/)
    return true
  })
})


test('the versioned launch descriptor selects its SDK without legacy provider hints', () => {
  const payload = { ...base(), launch: { version: 1, mode: 'sdk', provider: 'simulated' }, media_placement: { SignalUrl: '/api/v1/video/simulated/signal', MeetingId: 'synthetic-meeting' } }
  assert.equal(resolveVideoJoin(payload).provider, 'simulated')
})

test('unsupported launch modes never fall through to a media SDK', () => {
  assert.throws(() => resolveVideoJoin({ ...base(), launch: { version: 1, mode: 'hosted', provider: 'chime' } }), refusal('UNSUPPORTED_PROVIDER'))
})


test('launch declarations agree with both legacy provider markers', () => {
  const launch = { version: 1, mode: 'sdk', provider: 'chime' }
  assert.equal(resolveVideoJoin({ ...base(), launch }).provider, 'chime')
  assert.equal(resolveVideoJoin({ ...base(), provider: 'chime', launch }).provider, 'chime')
  assert.throws(() => resolveVideoJoin({ ...simulated(), launch }), refusal('INVALID_RESPONSE'))
  assert.throws(() => resolveVideoJoin({ ...base(), provider: 'simulated', launch }), refusal('INVALID_RESPONSE'))
})

test('malformed launch metadata cannot bypass handshake validation', () => {
  const good = { version: 1, mode: 'sdk', provider: 'chime' }
  const invalid = [null, [], '', 1, {}, ...['version', 'mode', 'provider'].flatMap(key => [undefined, null, '', true].map(value => ({ ...good, [key]: value }))), ...[0, -1, 1.5, '1'].map(version => ({ ...good, version }))]
  for (const launch of invalid) assert.throws(() => resolveVideoJoin({ ...base(), launch }), refusal('INVALID_RESPONSE'))
})

test('unknown launch versions or providers are refused without private metadata', () => {
  for (const launch of [{ version: 2, mode: 'sdk', provider: 'chime' }, { version: 1, mode: 'sdk', provider: 'synthetic-private-provider' }]) {
    assert.throws(() => resolveVideoJoin({ ...base(), launch }), error => {
      assert.equal(error.code, 'UNSUPPORTED_PROVIDER')
      assert.doesNotMatch(error.message, /synthetic-private-provider|synthetic-private-token/)
      return true
    })
  }
})

test('unsupported launch descriptors load no media client', async () => {
  let loads = 0
  const loaders = { chime: async () => { loads++; throw Error('Must not load') }, simulated: async () => { loads++; throw Error('Must not load') } }
  await assert.rejects(createSupportedVideoConnection({ ...base(), launch: { version: 1, mode: 'hosted', provider: 'chime' } }, {}, {}, loaders), refusal('UNSUPPORTED_PROVIDER'))
  assert.equal(loads, 0)
})
