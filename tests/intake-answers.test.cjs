const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function load(file) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const loaded = { exports: {} }
  vm.runInNewContext(compiled, { module: loaded, exports: loaded.exports, Number, Date })
  return loaded.exports
}

const intake = load('lib/intake-answers.ts')
const progress = load('lib/episode-progress.ts')
const messages = Object.fromEntries(['en', 'de'].map(lang => [lang, JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'messages', `${lang}.json`), 'utf8'))]))

test('answers come back labelled, in form order, without empty or combined text', () => {
  const answers = intake.intakeAnswers({ responses: {
    reported_severity: 'moderate', chief_complaint: '  Synthetic headache  ', symptoms: '', raw_text: 'Synthetic headache. . ', medical_history: 'Synthetic history',
  } })
  assert.deepEqual(JSON.parse(JSON.stringify(answers)), [
    { field: 'chief_complaint', value: 'Synthetic headache' },
    { field: 'medical_history', value: 'Synthetic history' },
    { field: 'reported_severity', value: 'moderate' },
  ])
})

test('older rows with top-level or short names still show their answers', () => {
  const answers = intake.intakeAnswers({ responses: {}, chief_complaint: 'Synthetic cough', duration: '3 days', severity_self_assessment: 4 })
  assert.deepEqual(JSON.parse(JSON.stringify(answers.map(answer => answer.field))), ['chief_complaint', 'reported_duration', 'reported_severity'])
  assert.equal(answers[2].value, '4')
  for (const value of [null, undefined, 'text', [], { responses: 'x' }]) assert.equal(intake.intakeAnswers(value).length, 0)
})

test('the submission time is read only when it is a real date', () => {
  assert.equal(intake.intakeSubmittedAt({ submitted_at: '2030-07-10T09:30:00Z' }), '2030-07-10T09:30:00Z')
  for (const value of [{}, { submitted_at: null }, { submitted_at: 'soon' }, null]) assert.equal(intake.intakeSubmittedAt(value), null)
})

test('severity and field names map onto the form’s own options', () => {
  assert.equal(intake.knownSeverity(' Severe '), 'severe')
  assert.equal(intake.knownSeverity('7'), null)
  assert.equal(intake.intakeFieldFor('duration'), 'reported_duration')
  assert.equal(intake.intakeFieldFor('symptom_pattern'), null)
  assert.equal(intake.intakeFieldKey('reported_onset'), 'reportedOnset')
})

test('every intake field and severity has English and German labels', () => {
  for (const lang of ['en', 'de']) {
    for (const field of intake.INTAKE_FIELDS) assert.ok(messages[lang].intakeAnswers.fields[intake.intakeFieldKey(field)], `${lang} ${field}`)
    for (const level of intake.SEVERITY_LEVELS) assert.ok(messages[lang].intakeAnswers.severity[level], `${lang} ${level}`)
  }
})

test('internal episode states collapse into stages a patient can read', () => {
  assert.equal(progress.episodeStage('ready_for_doctor'), 'booked')
  assert.equal(progress.episodeStage('NEEDS_DOCUMENTATION'), 'finishing')
  assert.equal(progress.episodeStage('no_show'), 'closed')
  assert.equal(progress.episodeStage('something_new'), null)
  assert.equal(progress.episodeStage(undefined), null)
})

test('timeline events, actors and reviews use the patient’s point of view', () => {
  assert.equal(progress.timelineEventKey('follow_up.created'), 'followUpCreated')
  assert.equal(progress.timelineEventKey('intake.submitted'), 'intakeSubmitted')
  assert.equal(progress.timelineEventKey('internal.thing'), null)
  assert.equal(progress.timelineActor('PATIENT'), 'you')
  assert.equal(progress.timelineActor('physician'), 'doctor')
  assert.equal(progress.timelineActor('system'), 'careTeam')
  assert.equal(progress.timelineActor(''), null)
  assert.equal(progress.fieldReview('verified'), 'confirmed')
  assert.equal(progress.fieldReview('rejected'), 'notConfirmed')
  assert.equal(progress.fieldReview('ai_extracted'), 'pending')
  assert.equal(progress.humanizeFieldName('symptomPattern_detail'), 'Symptom pattern detail')
})

test('every stage, event, actor and review has English and German text', () => {
  const stages = ['preparing', 'booked', 'inConsultation', 'finishing', 'completed', 'closed', 'onHold', 'unknown']
  for (const lang of ['en', 'de']) {
    const page = messages[lang].patientEpisode
    for (const stage of stages) assert.ok(page.stage[stage], `${lang} stage ${stage}`)
    for (const type of progress.TIMELINE_EVENTS) assert.ok(page.event[progress.timelineEventKey(type)], `${lang} event ${type}`)
    assert.ok(page.event.unknown)
    for (const actor of ['you', 'doctor', 'careTeam']) assert.ok(page.actor[actor], `${lang} actor ${actor}`)
    for (const review of ['confirmed', 'notConfirmed', 'pending']) assert.ok(page.review[review], `${lang} review ${review}`)
  }
})
