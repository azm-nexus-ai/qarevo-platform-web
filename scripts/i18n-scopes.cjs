#!/usr/bin/env node
// Which translation namespaces each portal sends to the browser.
//
// The root layout used to hand the whole message catalogue (~300 KB) to every page.
// This script follows the imports from each app segment and lists the top-level
// namespaces its components use (useTranslations / getTranslations), so each
// segment's layout can send only those. `node scripts/i18n-scopes.cjs` rewrites
// i18n/scopes.generated.json; tests/i18n-scopes.test.cjs fails the build when the
// file is out of date or a namespace cannot be analysed.
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')
const OUTPUT = path.join(ROOT, 'i18n', 'scopes.generated.json')
/** Segments whose layout provides its own messages. Everything else in app/ is served by the root set. */
const SCOPED = ['admin', 'auth', 'doctor', 'patient', 'practice', 'support']
const ROOT_FILES = ['layout.tsx', 'not-found.tsx', 'error.tsx', 'global-error.tsx']

const IMPORT = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"]/gm
const NAMESPACE = /(?:useTranslations|getTranslations)\(\s*(?:\{[^}]*?namespace:\s*)?(['"`])([^'"`]*)\1/g
const NO_NAMESPACE = /(?:useTranslations|getTranslations)\(\s*\)/
const ROOT_KEY = /\bt(?:\.rich|\.raw|\.markup|\.has)?\(\s*['"]([A-Za-z0-9_]+)\./g
const NON_LITERAL = /(?:useTranslations|getTranslations)\(\s*(?!['"`{)\s])/

function resolve(from, spec) {
  let base
  if (spec.startsWith('@/')) base = path.join(ROOT, spec.slice(2))
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec)
  else return null
  for (const candidate of [base, `${base}.tsx`, `${base}.ts`, path.join(base, 'index.tsx'), path.join(base, 'index.ts')]) {
    if (/\.tsx?$/.test(candidate) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
  }
  return null
}

const cache = new Map()
function scan(file) {
  if (cache.has(file)) return cache.get(file)
  const source = fs.readFileSync(file, 'utf8')
  const imports = new Set(), namespaces = new Set(), problems = []
  for (const match of source.matchAll(IMPORT)) {
    const target = resolve(file, match[1] || match[2] || match[3])
    if (target) imports.add(target)
  }
  for (const match of source.matchAll(NAMESPACE)) {
    if (match[2].includes('${')) problems.push(`${path.relative(ROOT, file)}: namespace built at runtime (${match[2]})`)
    else if (match[2]) namespaces.add(match[2].split('.')[0])
  }
  if (NO_NAMESPACE.test(source)) for (const match of source.matchAll(ROOT_KEY)) namespaces.add(match[1])
  if (NON_LITERAL.test(source)) problems.push(`${path.relative(ROOT, file)}: namespace is not a string literal`)
  if (/\b(?:useMessages|getMessages)\(/.test(source) && !file.startsWith(path.join(ROOT, 'i18n'))) problems.push(`${path.relative(ROOT, file)}: reads the whole message catalogue`)
  const result = { imports, namespaces, problems }
  cache.set(file, result)
  return result
}

function closure(entries) {
  const seen = new Set(), namespaces = new Set(), problems = []
  const stack = [...entries]
  while (stack.length) {
    const file = stack.pop()
    if (seen.has(file)) continue
    seen.add(file)
    const found = scan(file)
    found.namespaces.forEach(name => namespaces.add(name))
    problems.push(...found.problems)
    stack.push(...found.imports)
  }
  return { namespaces, problems }
}

function filesUnder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? filesUnder(full) : /\.tsx?$/.test(entry.name) ? [full] : []
  })
}

function computeScopes() {
  const app = path.join(ROOT, 'app')
  const rootEntries = []
  const segments = {}
  for (const entry of fs.readdirSync(app, { withFileTypes: true })) {
    const full = path.join(app, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'api') continue
      if (SCOPED.includes(entry.name)) segments[entry.name] = filesUnder(full)
      else rootEntries.push(...filesUnder(full))
    } else if (/\.tsx?$/.test(entry.name) && (ROOT_FILES.includes(entry.name) || entry.name === 'page.tsx')) rootEntries.push(full)
  }
  const root = closure(rootEntries)
  const problems = [...root.problems]
  const scopes = { root: [...root.namespaces].sort(), segments: {} }
  for (const name of SCOPED) {
    const found = closure(segments[name] || [])
    problems.push(...found.problems)
    scopes.segments[name] = [...found.namespaces].filter(item => !root.namespaces.has(item)).sort()
  }
  const catalogue = JSON.parse(fs.readFileSync(path.join(ROOT, 'messages', 'en.json'), 'utf8'))
  const all = new Set([...scopes.root, ...Object.values(scopes.segments).flat()])
  for (const name of all) if (!(name in catalogue)) problems.push(`unknown namespace "${name}"`)
  return { scopes, problems: [...new Set(problems)] }
}

const serialise = scopes => `${JSON.stringify(scopes, null, 2)}\n`

if (require.main === module) {
  const { scopes, problems } = computeScopes()
  if (problems.length) {
    console.error(problems.join('\n'))
    process.exit(1)
  }
  fs.writeFileSync(OUTPUT, serialise(scopes))
  console.log(`Wrote ${path.relative(ROOT, OUTPUT)}: root ${scopes.root.length} namespaces; ${Object.entries(scopes.segments).map(([name, list]) => `${name} +${list.length}`).join(', ')}`)
}

module.exports = { computeScopes, serialise, OUTPUT, SCOPED }
