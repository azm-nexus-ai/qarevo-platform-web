const assert = require('node:assert/strict')
const fs = require('node:fs')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')
const compiled = { exports: {} }
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/doctor-registration.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { module: compiled, exports: compiled.exports })
const h = compiled.exports
const context = { today: '2030-07-10', usernameAvailable: null }
const complete = (changes = {}) => ({ ...h.emptyDoctorDraft(), firstName: 'Synthetic', lastName: 'Physician', email: 'synthetic.physician@example.test',
  password: 'Synthetic-Pass1', phone: '15112345678', dateOfBirth: '1980-05-01', gender: 'Female', consent: true, ...changes })

test('every field belongs to exactly one of the three steps', () => {
  const fields = h.DOCTOR_STEPS.flat()
  assert.equal(new Set(fields).size, fields.length)
  assert.equal(h.stepOf('email'), 0); assert.equal(h.stepOf('phone'), 1); assert.equal(h.stepOf('consent'), 2)
})

test('an empty form names its mistakes on the step that holds them', () => {
  const errors = h.doctorErrors(h.emptyDoctorDraft(), context)
  assert.deepEqual(Object.keys(errors).sort(), ['consent', 'dateOfBirth', 'email', 'firstName', 'gender', 'lastName', 'password', 'phone'])
  assert.equal(h.firstStepWithErrors(errors), 0)
  assert.equal(h.firstStepWithErrors(h.doctorErrors(complete({ phone: '12' }), context)), 1)
  assert.equal(h.firstStepWithErrors(h.doctorErrors(complete({ consent: false }), context)), 2)
  assert.equal(h.firstStepWithErrors(h.doctorErrors(complete(), context)), -1)
})

test('field rules match the API', () => {
  const error = (changes, field) => h.doctorErrors(complete(changes), context)[field]
  assert.equal(error({ password: 'short1A!' }, 'password'), undefined)
  for (const password of ['short1!', 'nouppercase1!', 'NOLOWERCASE1!', 'NoNumber!!', 'NoSpecial11', 'A1!a'.repeat(33)]) assert.equal(error({ password }, 'password'), 'valPassword')
  assert.equal(error({ username: 'Dr Synthetic' }, 'username'), 'valUsernameChars')
  assert.equal(error({ username: 'dr' }, 'username'), 'valUsernameLength')
  assert.equal(h.doctorErrors(complete({ username: 'dr.synthetic' }), { ...context, usernameAvailable: false }).username, 'valUsernameTaken')
  assert.equal(error({ username: '' }, 'username'), undefined)
  assert.equal(error({ countryCode: '49' }, 'countryCode'), 'valCountryCode')
  assert.equal(error({ phone: '0151 123' }, 'phone'), 'valPhone')
  assert.equal(error({ dateOfBirth: '2030-07-10' }, 'dateOfBirth'), 'valBirthDate')
  assert.equal(error({ dateOfBirth: '10.07.1980' }, 'dateOfBirth'), 'valBirthDate')
  assert.equal(error({ specialty: 'OTHER', customSpecialty: ' x ' }, 'customSpecialty'), 'valSpecialty')
  assert.equal(error({ specialty: 'CARDIOLOGY', customSpecialty: '' }, 'customSpecialty'), undefined)
  assert.equal(error({ experienceYears: '81' }, 'experienceYears'), 'valExperience')
  assert.equal(error({ experienceYears: '2.5' }, 'experienceYears'), 'valExperience')
  assert.equal(error({ experienceYears: ' 12 ' }, 'experienceYears'), undefined)
})

test('the request is trimmed, normalised and never opts into marketing', () => {
  const payload = h.doctorRegisterPayload(complete({ firstName: ' Synthetic ', email: ' Synthetic.Physician@Example.TEST ', username: ' Dr.Synthetic ', phone: ' 15112345678 ',
    specialty: 'OTHER', customSpecialty: ' Palliative Care ', experienceYears: ' 7 ', middleName: '  ', licenseNumber: '' }))
  assert.equal(payload.first_name, 'Synthetic'); assert.equal(payload.email, 'synthetic.physician@example.test'); assert.equal(payload.username, 'dr.synthetic')
  assert.equal(payload.phone, '15112345678'); assert.equal(payload.specialty, 'Palliative Care'); assert.equal(payload.experience_years, 7)
  assert.equal(payload.middle_name, undefined); assert.equal(payload.license_number, undefined)
  assert.deepEqual({ ...payload.consents }, { terms_privacy: true, telehealth: true, marketing: false })
  assert.equal(h.doctorRegisterPayload(complete()).specialty, undefined)
  assert.equal(h.doctorRegisterPayload(complete({ specialty: 'CARDIOLOGY' })).specialty, 'CARDIOLOGY')
})

test('a refusal from the API points at the field and step that hold it', () => {
  assert.equal(h.registerErrorField('ACCOUNT_EXISTS', ''), 'email')
  assert.equal(h.registerErrorField('SOCIAL_EMAIL_MISMATCH', ''), 'email')
  assert.equal(h.registerErrorField(null, 'Email already registered'), 'email')
  assert.equal(h.registerErrorField(null, 'Username already taken'), 'username')
  assert.equal(h.registerErrorField('USERNAME_TAKEN', 'This email address is linked to that name'), 'username')
  assert.equal(h.registerErrorField('PASSWORD_POLICY', 'too weak'), 'password')
  assert.equal(h.registerErrorField(null, 'Invalid country code'), 'countryCode')
  assert.equal(h.registerErrorField(null, 'Phone must contain digits only'), 'phone')
  assert.equal(h.registerErrorField(null, 'Invalid specialty'), 'customSpecialty')
  assert.equal(h.registerErrorField(null, 'Service unavailable'), null)
})
