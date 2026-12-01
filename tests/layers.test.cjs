// One layer scale for every portal (app/globals.css :root): content < sidebars < chrome < dialogs < toasts.
// Page content once used layers 90–320 while the shared top bar sat at 30, so the patient dashboard header
// painted over the top bar and its notification menu. These checks keep each kind of element on its layer.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const css = fs.readFileSync(path.join(root, 'app', 'globals.css'), 'utf8')
const walk = dir => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? walk(path.join(dir, entry.name)) : /\.(tsx|css)$/.test(entry.name) ? [path.join(dir, entry.name)] : [])
const sources = [...walk('app'), ...walk('components')].filter(file => !file.endsWith('globals.css'))
const layer = name => Number(css.match(new RegExp(`--layer-${name}:\\s*(\\d+)`))[1])

test('the scale is ordered', () => {
  assert.ok(layer('sidebar') < layer('chrome') && layer('chrome') < layer('modal') && layer('modal') < layer('toast'))
})

test('portal top bars sit on the chrome layer', () => {
  for (const selector of ['.portal-desktop-navbar', '.patient-appearance-navigation', '.portal-header']) {
    const rules = [...css.matchAll(new RegExp(`\\${selector} \\{[^}]*z-index:([^;}]+)`, 'g'))].map(match => match[1].trim())
    assert.ok(rules.length, `${selector} has a z-index`)
    for (const value of rules) assert.match(value, /var\(--layer-chrome\)/, `${selector} must use --layer-chrome`)
  }
})

test('no page or component uses a number that competes with the portal chrome', () => {
  const chrome = layer('chrome'), modal = layer('modal')
  const offenders = sources.flatMap(file => [...fs.readFileSync(path.join(root, file), 'utf8').matchAll(/z-?[iI]ndex:\s*['"]?(\d+)/g)]
    .map(match => Number(match[1])).filter(value => value >= chrome && value < modal).map(value => `${file}: ${value}`))
  assert.deepEqual(offenders, [], 'use var(--layer-chrome) for top bars, var(--layer-modal) for dialogs')
})

test('full-screen overlays are dialogs above the chrome', () => {
  const offenders = sources.flatMap(file => fs.readFileSync(path.join(root, file), 'utf8').split('\n').flatMap((line, index) => {
    if (!/position:\s*['"]?fixed['"]?[,;]\s*inset:\s*0/.test(line) || /pointer-?[eE]vents:\s*['"]?none/.test(line)) return []
    const value = line.match(/z-?[iI]ndex:\s*['"]?([^,;'"}]+)/)?.[1]?.trim() ?? ''
    return /var\(--layer-(modal|toast)\)/.test(value) || Number(value) >= layer('modal') ? [] : [`${file}:${index + 1} (${value || 'no z-index'})`]
  }))
  assert.deepEqual(offenders, [])
})
