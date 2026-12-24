const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
function load(file, dependencies = {}) {
  const compiled = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(code, { URLSearchParams, module: compiled, exports: compiled.exports, require: name => dependencies[name] ?? require(name) }, { filename: file })
  return compiled.exports
}
const records = load('lib/clinical-record.ts')
const summaries = load('lib/patient-consultation-summary.ts', { './clinical-record': records })
const h = load('lib/clinical-publications.ts', { './patient-consultation-summary': summaries })
const consultation = '66666666-6666-4666-8666-666666666666'
const otherConsultation = '99999999-9999-4999-8999-999999999999'
const recordId = '77777777-7777-4777-8777-777777777777'
function metadata(revision = 3, overrides = {}) { return { id: recordId, episode_id: '88888888-8888-4888-8888-888888888888', consultation_id: consultation, revision, version: revision + 1, language: 'en', approved_by: 'synthetic-clinician', published_at: '2030-07-10T08:00:00Z', ...overrides } }
function page(items = [metadata()], overrides = {}) { return { items, latest_published_revision: 3, has_more: false, next_before_revision: null, ...overrides } }
function record(revision = 2) { return { ...metadata(revision), summary: 'Synthetic summary', history: 'Synthetic history', findings: 'Synthetic findings', assessment: 'Synthetic assessment', plan: 'Synthetic plan', safety_net: 'Synthetic advice', amendment_reason: 'Synthetic amendment' } }

test('publication route parameters require a single consultation and at most one canonical record UUID', () => {
  assert.equal(h.publicationParameters([consultation], []).invalidLink, false)
  assert.equal(h.publicationParameters([consultation], [recordId]).recordId, recordId)
  for (const [consultations, records] of [[[consultation, otherConsultation], []], [[consultation], [recordId, recordId]], [[consultation], ['https://example.invalid']], [[], [recordId]]]) assert.equal(h.publicationParameters(consultations, records).invalidLink, true)
  assert.equal(h.publicationHref('patient', consultation, recordId), `/patient/consultation-summary?consultationId=${consultation}&recordId=${recordId}`)
  assert.equal(h.publicationHref('doctor', consultation), `/doctor/clinical-records?consultationId=${consultation}`)
  assert.equal(h.publicationHref('patient', consultation, '../private'), undefined)
})

test('history API paths enforce fixed role endpoints and bounded positive keyset cursors', () => {
  assert.equal(h.publicationApiPath('patient', consultation), `/api/v1/patient/consultation-summary/publications?consultation_id=${consultation}&limit=20`)
  assert.equal(h.publicationApiPath('doctor', consultation, { beforeRevision: 3 }), `/api/v1/doctor/workspace/${consultation}/clinical-record/publications?limit=20&before_revision=3`)
  assert.equal(h.publicationApiPath('doctor', consultation, { recordId }), `/api/v1/doctor/workspace/${consultation}/clinical-record/publications/${recordId}`)
  for (const cursor of [0, -1, 2.5, '3', Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.equal(h.publicationApiPath('patient', consultation, { beforeRevision: cursor }), null)
  assert.equal(h.publicationApiPath('patient', consultation, { recordId: 'javascript:example' }), null)
})

test('metadata pages strip private content and reject unpublished, foreign or inconsistent entries', () => {
  const clean = h.publicationPage(page([metadata(3, { summary: 'Synthetic clinical sentinel', draft: { text: 'private' } })]), consultation)
  assert.ok(clean)
  assert.equal(clean.items[0].summary, undefined)
  assert.equal(clean.items[0].draft, undefined)
  for (const overrides of [{ approved_by: null }, { published_at: null }, { consultation_id: otherConsultation }, { revision: 4 }, { language: ['en'] }, { version: 0 }]) assert.equal(h.publicationPage(page([metadata(3, overrides)]), consultation), null)
  assert.equal(h.publicationPage(page(Array.from({ length: 21 }, (_, index) => metadata(22 - index))), consultation), null)
  assert.equal(h.publicationPage(page([metadata(), metadata(2)]), consultation), null)
  assert.equal(h.publicationPage(page([metadata(2), metadata(3, { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' })]), consultation), null)
})

test('keyset responses must progress below the requested cursor and use the last returned revision', () => {
  assert.ok(h.publicationPage(page([metadata(2)], { has_more: true, next_before_revision: 2 }), consultation, 3))
  for (const payload of [page([metadata(3)]), page([metadata(2)], { has_more: true, next_before_revision: 1 }), page([], { has_more: true, next_before_revision: 2 }), page([metadata(2)], { has_more: false, next_before_revision: 2 })]) assert.equal(h.publicationPage(payload, consultation, 3), null)
  assert.ok(h.publicationPage(page([], { latest_published_revision: null }), consultation))
})

test('selected immutable records must bind exact consultation, record and current/superseded context', () => {
  const selected = { record: record(2), latest_published_revision: 3, is_current: false }
  assert.ok(h.selectedPublication(selected, consultation, recordId))
  assert.ok(h.selectedPublication({ ...selected, latest_published_revision: 2, is_current: true }, consultation, recordId))
  for (const payload of [{ ...selected, is_current: true }, { ...selected, latest_published_revision: 1 }, { ...selected, record: { ...record(), published_at: null } }, { ...selected, record: { ...record(), approved_by: null } }]) assert.equal(h.selectedPublication(payload, consultation, recordId), null)
  assert.equal(h.selectedPublication(selected, otherConsultation, recordId), null)
  assert.equal(h.selectedPublication(selected, consultation, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), null)
})

const responses = load('lib/clinical-record-responses.ts', { './clinical-record': records, './patient-consultation-summary': summaries })
const original = { ...record(1), amendment_reason: null }
const amendment = { ...record(2), id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', version: 1, published_at: null, approved_by: null, summary: 'Synthetic correction' }
const corrected = { ...amendment, version: 2, published_at: '2030-07-11T08:00:00Z', approved_by: 'synthetic-clinician' }

test('editor reads require both slots and a matching consultation and episode', () => {
  const read = value => responses.readRecordState(value, consultation, original.episode_id)
  assert.ok(read({ draft: null, published: null }))
  assert.ok(read({ draft: null, published: original }))
  assert.ok(read({ draft: amendment, published: original }))
  const initial = { ...original, approved_by: null, published_at: null, summary: '' }
  assert.ok(read({ draft: initial, published: null }))
  for (const invalid of [null, [], {}, { published: original }, { draft: null },
    { published: { ...original, consultation_id: otherConsultation }, draft: null },
    { published: { ...original, episode_id: otherConsultation }, draft: null },
    { published: initial, draft: null }, { published: null, draft: amendment }]) assert.equal(read(invalid), null)
})

test('amendments require a distinct, unpublished successor in the same episode with a bounded reason', () => {
  for (const invalid of [{ id: original.id }, { id: '' }, { episode_id: otherConsultation }, { consultation_id: otherConsultation },
    { revision: 1 }, { revision: 3 }, { version: 0 }, { language: 'fr' }, { approved_by: 'other' },
    { published_at: original.published_at }, { amendment_reason: null }, { amendment_reason: '  abc  ' },
    { amendment_reason: 'x'.repeat(501) }, { summary: null }, { plan: 'x'.repeat(10001) }]) {
    assert.equal(responses.readRecordState({ published: original, draft: { ...amendment, ...invalid } }, consultation), null)
  }
})

test('a saved correction starts at version one and subsequent saves advance that same draft exactly once', () => {
  const save = (response, draft = null) => responses.confirmedDraft(response, { published: original, draft },
    consultation, original.episode_id, records.contentOf(amendment), amendment.amendment_reason)
  assert.ok(save(amendment))
  assert.ok(save({ ...amendment, version: 2 }, amendment))
  for (const invalid of [{ id: original.id }, { version: 2 }, { summary: original.summary }, { amendment_reason: 'Different' }]) {
    assert.equal(save({ ...amendment, ...invalid }), null)
  }
  for (const invalid of [{ version: 1 }, { version: 3 }, { version: 2, id: otherConsultation }]) {
    assert.equal(save({ ...amendment, ...invalid }, amendment), null)
  }
})

test('publication binds approval, exact content and version to the reviewed correction', () => {
  assert.ok(responses.confirmedPublication(corrected, amendment))
  for (const invalid of [{ id: original.id }, { version: 1 }, { version: 3 }, { revision: 1 }, { approved_by: null },
    { published_at: 'invalid' }, { episode_id: otherConsultation }, { consultation_id: otherConsultation },
    { language: 'de' }, { amendment_reason: null }, ...records.clinicalFields.map(({ key }) => ({ [key]: 'Other' }))]) {
    assert.equal(responses.confirmedPublication({ ...corrected, ...invalid }, amendment), null)
  }
})

test('a late read cannot erase or roll back a confirmed revision', () => {
  const prior = { draft: amendment, published: original }
  const read = value => responses.readRecordState(value, consultation, null, prior)
  assert.ok(read(prior))
  assert.ok(read({ draft: null, published: corrected }))
  assert.equal(read({ draft: null, published: null }), null)
  assert.equal(read({ draft: null, published: original }), null)
  assert.equal(read({ draft: { ...amendment, id: otherConsultation }, published: original }), null)
  assert.equal(responses.readRecordState(prior, consultation, null, { draft: null, published: corrected }), null)
})

test('a stale write requires a fresh read without locking the record on temporary or unrelated refusals', () => {
  for (const code of [null, 'PUBLICATION_RECEIPT_MISMATCH', 'PUBLICATION_VERSION_MISMATCH', 'RECORD_CONTEXT_MISMATCH', 'CLINICAL_RECORD_REQUEST_REFUSED']) {
    assert.equal(responses.requiresRecordReload(409, code), true)
  }
  for (const [status, code] of [[409, 'VIDEO_SESSION_ACTIVE'], [409, 'RECORD_NOT_EDITABLE'], [503, null], [422, null]]) {
    assert.equal(responses.requiresRecordReload(status, code), false)
  }
})
