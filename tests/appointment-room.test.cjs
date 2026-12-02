const assert = require('node:assert/strict')
const fs = require('node:fs')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')
const compiled = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/appointment-room.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { module: compiled, exports: compiled.exports, Date })
const { roomWindow } = compiled.exports
const start = '2030-07-10T08:00:00+00:00', end = '2030-07-10T08:30:00+00:00'
const at = value => new Date(value)

test('the room opens 15 minutes before the start and closes 30 minutes after the end, like the API', () => {
  assert.equal(roomWindow(start, end, at('2030-07-10T07:44:59Z')).phase, 'before')
  assert.equal(roomWindow(start, end, at('2030-07-10T07:45:00Z')).phase, 'open')
  assert.equal(roomWindow(start, end, at('2030-07-10T09:00:00Z')).phase, 'open')
  assert.equal(roomWindow(start, end, at('2030-07-10T09:00:01Z')).phase, 'closed')
  const window = roomWindow(start, end, at('2030-07-09T00:00:00Z'))
  assert.equal(window.opensAt.toISOString(), '2030-07-10T07:45:00.000Z'); assert.equal(window.closesAt.toISOString(), '2030-07-10T09:00:00.000Z')
})

test('unreadable or reversed times give no window rather than a wrong one', () => {
  assert.equal(roomWindow('soon', end, at(start)), null)
  assert.equal(roomWindow(end, start, at(start)), null)
  assert.equal(roomWindow(start, start, at(start)), null)
})
