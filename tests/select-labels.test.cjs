// A <select> inside its <label> is named by the label *and* its chosen option in Chrome
// ("Status All statuses"). Such a select names itself with aria-labelledby or aria-label instead,
// or the label moves out and points at it with htmlFor.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
function sources(dir, found = []) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relative = path.join(dir, entry.name)
    if (entry.isDirectory()) sources(relative, found)
    else if (entry.name.endsWith('.tsx')) found.push(relative)
  }
  return found
}

test('no select is named by a label that wraps it', () => {
  const wrapped = []
  for (const file of [...sources('app'), ...sources('components')]) {
    const source = fs.readFileSync(path.join(root, file), 'utf8')
    for (const match of source.matchAll(/<select\b[^>]*>/g)) {
      const before = source.slice(0, match.index)
      const insideLabel = before.lastIndexOf('<label') > before.lastIndexOf('</label>')
      if (insideLabel && !/\baria-label(?:ledby)?=/.test(match[0])) wrapped.push(`${file}:${before.split('\n').length}`)
    }
  }
  assert.deepEqual(wrapped, [])
})
