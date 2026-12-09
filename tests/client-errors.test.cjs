// Every message browser code in lib/ throws for people has a German translation, and the API
// client gives known refusals and messages in the interface language.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const root = path.join(__dirname, '..')
const load = file => {
  const mod = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(code, { module: mod, exports: mod.exports })
  return mod.exports
}
const errors = load('lib/client-errors.ts')
const messages = lang => JSON.parse(fs.readFileSync(path.join(root, 'messages', `${lang}.json`), 'utf8')).clientErrors

function thrownMessages() {
  const found = new Set()
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) { if (entry.name !== 'server') walk(full); continue }
      if (!/\.tsx?$/.test(entry.name)) continue
      const source = fs.readFileSync(full, 'utf8')
      for (const match of source.matchAll(/throw new (?:Error|SessionRefreshError|ProfileImageError)\(\s*(['"])((?:(?!\1).)+)\1\s*\)/g)) found.add(match[2].replace(/\\'/g, "'"))
      // Messages kept in a constant or returned as a problem before being thrown.
      for (const match of source.matchAll(/(?:const (?!\w*NOTICE)\w+ = |return (?:translateClientMessage\()?|constructor\(message = )(['"])((?:(?!\1).){20,})\1/g)) if (/[.!?”]$/.test(match[2])) found.add(match[2])
    }
  }
  walk(path.join(root, 'lib'))
  return found
}

test('every message thrown in lib/ is listed for translation', () => {
  const missing = [...thrownMessages()].filter(message => !(message in errors.CLIENT_MESSAGES) && !/Unexpected import|^PORTAL_|must be|Configure all|^[a-z_]+$/.test(message))
  assert.deepEqual(missing, [])
})

test('every listed message and refusal has English and German text', () => {
  const en = messages('en'), de = messages('de')
  for (const key of [...Object.values(errors.CLIENT_MESSAGES), ...Object.values(errors.REFUSAL_CODES)]) {
    assert.ok(en[key], `en clientErrors.${key}`); assert.ok(de[key], `de clientErrors.${key}`)
  }
  for (const [english, key] of Object.entries(errors.CLIENT_MESSAGES)) assert.equal(en[key], english, key)
})

test('without a translator the English wording stays; with one, known text is translated', () => {
  assert.equal(errors.translateClientMessage('Your session changed. Reload this page.'), 'Your session changed. Reload this page.')
  assert.equal(errors.translateRefusal('BOOKING_TIME_TAKEN'), null)
  const de = messages('de')
  errors.registerErrorTranslator(key => de[key])
  assert.equal(errors.translateClientMessage('Your session changed. Reload this page.'), 'Ihre Sitzung hat sich geändert. Bitte laden Sie diese Seite neu.')
  assert.equal(errors.translateClientMessage('A message written on a page, already translated.'), 'A message written on a page, already translated.')
  assert.equal(errors.translateRefusal('BOOKING_TIME_TAKEN'), de.bookingTimeTaken)
  assert.equal(errors.translateRefusal('PUBLICATION_VERSION_MISMATCH'), de.publicationVersionMismatch)
  assert.equal(errors.translateRefusal('VIDEO_CALL_ENDED'), de.videoCallEnded)
  assert.equal(errors.translateRefusal('PHONE_ALREADY_REGISTERED'), de.phoneAlreadyRegistered)
  assert.equal(errors.translateRefusal('PROFILE_IMAGE_TOO_LARGE'), de.profileImageTooLarge)
  assert.equal(errors.translateRefusal('SOCIAL_SIGN_IN_EXPIRED'), de.socialRequestExpired)
  assert.equal(errors.translateRefusal('PRACTICE_ALREADY_MEMBER'), de.practiceAlreadyMember)
  assert.equal(errors.translateRefusal('TIME_OFF_ALREADY_DECIDED'), de.timeOffAlreadyDecided)
  assert.equal(errors.translateRefusal('SELF_PAY_CONFIRMATION_REQUIRED'), de.selfPayConfirmationRequired)
  assert.equal(errors.translateRefusal('EVIDENCE_STORAGE_UNAVAILABLE'), de.fileStorageUnavailable)
  assert.equal(errors.translateRefusal('PORTAL_ACCESS_DENIED'), de.socialPortalNotAllowed)
  assert.equal(errors.translateRefusal('SAVED_RECORD_NEEDS_REVIEW'), de.savedRecordNeedsReview)
  assert.equal(errors.translateRefusal('LAB_VISIT_TIME_INVALID'), de.labVisitTimeInvalid)
  assert.equal(errors.translateRefusal('VERSION_CREATED_CONCURRENTLY'), de.versionCreatedConcurrently)
  assert.equal(errors.translateRefusal('STATEMENT_EMPTY'), de.statementEmpty)
  assert.equal(errors.translateRefusal('CURRENT_PASSWORD_INCORRECT'), de.currentPasswordIncorrect)
  assert.equal(errors.translateRefusal('FILE_TOO_LARGE'), de.fileTooLarge)
  assert.equal(errors.translateRefusal('SETTLEMENT_STATEMENT_CHANGED'), de.settlementStatementChanged)
  assert.equal(errors.translateRefusal('WORKFLOW_DELIVERY_UNAVAILABLE'), de.workflowDeliveryUnavailable)
  assert.equal(errors.translateRefusal('SOMETHING_ELSE'), null)
  errors.registerErrorTranslator(null)
})
