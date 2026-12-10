// Every literal key the portals ask for exists in en.json. next-intl shows a missing key as
// its dotted path ("doctorReview.close"), which the parity test cannot see. Keys built at
// run time (t('opt' + value)) are left to the e2e tests.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const en = JSON.parse(fs.readFileSync(path.join(root, 'messages', 'en.json'), 'utf8'))
const exists = key => key.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), en) !== undefined

function sources(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) sources(full, out)
    else if (/\.(tsx?|jsx?)$/.test(entry.name)) out.push(full)
  }
  return out
}

// A translator resolves to the nearest earlier declaration of its name: one component per function.
const DECLARATION = /(?:const|let|,)\s*(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*(?:'([^']*)'|"([^"]*)"|\{[^}]*namespace:\s*'([^']*)'[^}]*\})?/g

function missingKeys(source) {
  const declarations = [...source.matchAll(DECLARATION)].map(m => ({ name: m[1], namespace: m[2] ?? m[3] ?? m[4] ?? '', at: m.index }))
  const missing = []
  for (const name of new Set(declarations.map(d => d.name))) {
    const call = new RegExp(`(?<![\\w.])${name}(?:\\.(?:rich|raw|markup))?\\(\\s*'([A-Za-z0-9_.]+)'\\s*[,)]`, 'g')
    for (const m of source.matchAll(call)) {
      const declaration = declarations.filter(d => d.name === name && d.at < m.index).pop()
      if (!declaration) continue
      const key = declaration.namespace ? `${declaration.namespace}.${m[1]}` : m[1]
      if (!exists(key)) missing.push(key)
    }
  }
  return missing
}

test('every literal message key used by the portals exists', () => {
  const missing = []
  for (const dir of ['app', 'components', 'lib']) {
    for (const file of sources(path.join(root, dir))) {
      for (const key of missingKeys(fs.readFileSync(file, 'utf8'))) missing.push(`${path.relative(root, file)}: ${key}`)
    }
  }
  assert.deepEqual(missing, [])
})

test('the check resolves the nearest translator and skips built keys', () => {
  const source = `function A() { const t = useTranslations('doctorReview'); return t('closeLabel') }
function B() { const t = useTranslations('patientMessages'); return t('notAKey') + t('x' + y) }`
  assert.deepEqual(missingKeys(source), ['patientMessages.notAKey'])
})
