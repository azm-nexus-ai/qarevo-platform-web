// Search engines index only the pages lib/seo.ts lists; every other page inherits noindex from the root layout.
// A listed page must opt in with indexable(path), and the sitemap must list exactly the opted-in pages.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const root = path.join(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const seo = (() => {
  const source = read('lib/seo.ts').replace(/^import type .*$/m, '')
  const js = ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS })
  const sandbox = { exports: {} }
  new Function('module', 'exports', 'process', js)(sandbox, sandbox.exports, process)
  return sandbox.exports
})()
const withEnv = (env, fn) => {
  const saved = { ...process.env }
  Object.assign(process.env, env)
  try { return fn() } finally { for (const key of Object.keys(env)) { if (key in saved) process.env[key] = saved[key]; else delete process.env[key] } }
}

const routeFiles = route => ['page.tsx', 'layout.tsx'].map(name => path.join('app', route.replace(/^\//, ''), name)).filter(file => fs.existsSync(path.join(root, file)))

test('the root layout makes noindex the default and sets the public origin', () => {
  const layout = read('app/layout.tsx')
  assert.match(layout, /robots:\s*\{\s*index:\s*false,\s*follow:\s*true\s*\}/)
  assert.match(layout, /metadataBase:\s*new URL\(siteUrl\(\)\)/)
})

test('every indexed page exists and opts in with its own path', () => {
  for (const route of [...seo.INDEXED_PATHS, ...seo.PHYSICIAN_PATHS]) {
    const files = routeFiles(route)
    assert.ok(files.length, `${route} has no page`)
    assert.ok(files.some(file => read(file).includes(`indexable('${route}')`)), `${route} must use indexable('${route}')`)
  }
})

test('only listed pages opt in, so a typo cannot index a private page', () => {
  const walk = dir => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? walk(path.join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [path.join(dir, entry.name)] : [])
  const used = walk('app').flatMap(file => [...read(file).matchAll(/indexable\('([^']+)'\)/g)].map(match => match[1]))
  const listed = new Set([...seo.INDEXED_PATHS, ...seo.PHYSICIAN_PATHS])
  assert.deepEqual(used.filter(route => !listed.has(route)), [])
})

test('portals, sign-in codes and admin pages are never listed', () => {
  for (const route of seo.INDEXED_PATHS) assert.doesNotMatch(route, /^\/(admin|doctor|practice|patient|api)(\/|$)|\/auth\/admin|reset-password|verify|otp|2fa|invitation|profile-setup/)
})

test('doctor profiles stay out until switched on, and indexing can be switched off entirely', () => {
  withEnv({ SEARCH_INDEXING: '', INDEX_PHYSICIAN_PROFILES: '' }, () => {
    assert.deepEqual(seo.indexable('/patient/physicians').robots, { index: false, follow: true })
    assert.deepEqual(seo.indexable('/auth/sign-in'), { robots: { index: true, follow: true }, alternates: { canonical: '/auth/sign-in' } })
    assert.deepEqual(seo.sitemapPaths(), [...seo.INDEXED_PATHS])
  })
  withEnv({ INDEX_PHYSICIAN_PROFILES: 'true' }, () => {
    assert.deepEqual(seo.indexable('/patient/physicians'), { robots: { index: true, follow: true } })
    assert.ok(seo.sitemapPaths().includes('/patient/find-doctor'))
  })
  withEnv({ SEARCH_INDEXING: 'off', INDEX_PHYSICIAN_PROFILES: 'true' }, () => {
    assert.deepEqual(seo.indexable('/').robots, { index: false, follow: true })
    assert.deepEqual(seo.indexable('/patient/find-doctor').robots, { index: false, follow: true })
    assert.deepEqual(seo.sitemapPaths(), [])
  })
})

test('the site address must be a bare https origin', () => {
  withEnv({ SITE_URL: '' }, () => assert.equal(seo.siteUrl(), 'https://qarevohealth.com'))
  withEnv({ SITE_URL: 'https://dev.qarevohealth.com/' }, () => assert.equal(seo.siteUrl(), 'https://dev.qarevohealth.com'))
  for (const bad of ['http://qarevohealth.com', 'https://qarevohealth.com/path', 'https://user:pw@qarevohealth.com', 'not a url'])
    withEnv({ SITE_URL: bad }, () => assert.equal(seo.siteUrl(), 'https://qarevohealth.com'))
})
