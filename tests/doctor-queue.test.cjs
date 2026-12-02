const assert = require('node:assert/strict')
const fs = require('node:fs')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')
const compiled = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/doctor-queue.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { module: compiled, exports: compiled.exports })
const h = compiled.exports
const self = '11111111-1111-4111-8111-111111111111', before = '22222222-2222-4222-8222-222222222222', after = '33333333-3333-4333-8333-333333333333'
const person = (id, changes = {}) => ({ consultation_id: id, patient_name: 'Synthetic Patient', scheduled_time: '2030-07-10T07:00:00+00:00', status: 'SCHEDULED', queue_state: 'UPCOMING', waiting_duration_minutes: null, ...changes })
const reply = (changes = {}) => ({ consultation_id: self, day: '2030-07-10', timezone: 'Europe/Berlin', position: 2, total: 3, previous: person(before), next: person(after), next_waiting: null, waiting_count: 0, ...changes })

test('the queue reply is bound to the consultation on screen and must be consistent', () => {
  const position = h.queuePosition(reply(), self)
  assert.equal(position.previous.id, before); assert.equal(position.next.id, after); assert.equal(position.nextWaiting, null)
  assert.equal(h.queuePosition(reply({ position: 1, previous: null }), self).previous, null)
  assert.equal(h.queuePosition(reply({ next_waiting: person(after, { queue_state: 'WAITING', waiting_duration_minutes: 12 }) }), self).nextWaiting.waitingMinutes, 12)
  for (const change of [{ consultation_id: before }, { position: 0 }, { position: 4 }, { total: 0 }, { day: '10.07.2030' }, { waiting_count: -1 },
    { previous: null }, { position: 3, next: person(after) }, { position: 1 }, { next: person(self) }, { next: person('../x') }, { next: person(after, { patient_name: ' ' }) },
    { next: person(after, { queue_state: 'SOMETHING' }) }, { next: person(after, { waiting_duration_minutes: -3 }) }, { next_waiting: 'yes' }]) assert.equal(h.queuePosition(reply(change), self), null, JSON.stringify(change))
  assert.equal(h.queuePosition(null, self), null)
})

test('single-key shortcuts never fire while typing or with modifier keys', () => {
  const key = (k, changes = {}) => h.shortcutAction({ key: k, ctrlKey: false, metaKey: false, altKey: false, editable: false, ...changes })
  assert.equal(key('n'), 'next'); assert.equal(key('N'), 'next'); assert.equal(key('p'), 'previous'); assert.equal(key('w'), 'waiting')
  assert.equal(key('v'), 'video'); assert.equal(key('d'), 'documentation'); assert.equal(key('?'), 'help'); assert.equal(key('x'), null)
  for (const change of [{ editable: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }, { repeat: true }, { defaultPrevented: true }]) assert.equal(key('n', change), null)
})

test('the save chord is Ctrl+S or Cmd+S only', () => {
  const chord = changes => h.isSaveChord({ key: 's', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...changes })
  assert.equal(chord({ ctrlKey: true }), true); assert.equal(chord({ metaKey: true }), true); assert.equal(chord({ ctrlKey: true, key: 'S' }), true)
  assert.equal(chord({}), false); assert.equal(chord({ ctrlKey: true, altKey: true }), false); assert.equal(chord({ ctrlKey: true, shiftKey: true }), false)
})
