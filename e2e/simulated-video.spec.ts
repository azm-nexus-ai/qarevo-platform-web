import { seedPortalSession } from './helpers/portal-session'
import { test, expect, type BrowserContext } from '@playwright/test'
import { expectNoSeriousA11yIssues, presetTheme } from './helpers/axe'
import de from '../messages/de.json'
import en from '../messages/en.json'

// Synthetic only: the simulated provider's media server is mocked; no device permissions are requested.
const consultationId = '99999999-9999-4999-8999-999999999999', episodeId = '77777777-7777-4777-8777-777777777777'
const join = { launch: { version: 1, mode: 'sdk', provider: 'simulated' }, meeting_id: 'sim-meeting', attendee_id: 'sim-att-doctor', join_token: 'sim-meeting.sim-att-doctor.user.9999999999.signature-synthetic', join_url: 'https://dev.example/video', media_placement: { Provider: 'simulated', SignalUrl: '/api/v1/video/simulated/signal', MeetingId: 'sim-meeting' } }

async function prepare(context: BrowserContext, role: 'doctor' | 'patient') {
  const identity = await seedPortalSession(context, role, { user_id: `synthetic-${role}` })
  const state = { joinPayload: join as unknown, signals: [] as string[], others: 0, ended: false, ends: 0, joins: 0, joinRefusal: null as null | { error_code: string, message: string } }
  await context.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (path.endsWith('/browser-csrf')) return route.fulfill({ json: { csrf_token: 'synthetic-csrf' } })
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.startsWith('/api/v1/session')) return route.fulfill({ headers, json: { browser_session: identity, server_time: new Date().toISOString(), idle_expires_at: new Date(Date.now() + 900000).toISOString(), absolute_expires_at: new Date(Date.now() + 28800000).toISOString(), warning_seconds: 120, idle_timeout_seconds: 900 } })
    if (path.endsWith('/doctor/profile')) return route.fulfill({ headers, json: { full_name: 'Synthetic Clinician', specialty: 'General Medicine' } })
    if (path.endsWith(`/consultations/${consultationId}`)) return route.fulfill({ headers, json: { consultation_id: consultationId, status: 'SCHEDULED', scheduled_at: '2030-07-10T08:00:00Z', patient_name: 'Synthetic Patient', provider_names: ['Synthetic Clinician'], episode_id: episodeId } })
    if (path.endsWith('/video-session/join')) { state.joins++; return state.joinRefusal ? route.fulfill({ headers, status: 409, json: { detail: state.joinRefusal } }) : route.fulfill({ headers, status: 201, json: state.joinPayload }) }
    if (path === '/api/v1/video/simulated/signal') { const body = route.request().postDataJSON(); expect(body.join_token).toBe(join.join_token); state.signals.push(body.signal); return route.fulfill({ headers, status: 202, json: { stored: 1, ignored: 0 } }) }
    if (path === '/api/v1/video/simulated/presence') return route.fulfill({ headers, json: { others_connected: state.others, roles: state.others ? ['PATIENT'] : [], ended: state.ended } })
    if (path.endsWith('/video-session/end')) { state.ends++; state.ended = true; return route.fulfill({ headers, json: { consultation_id: consultationId } }) }
    return route.fulfill({ headers, status: 404, json: { detail: 'No synthetic record' } })
  })
  await context.grantPermissions([])
  return state
}

test('the doctor joins a simulated session, sees the patient arrive, survives a reconnect and ends it', async ({ page, context }) => {
  const state = await prepare(context, 'doctor')
  await page.goto(`/doctor/video-consultation?consultationId=${consultationId}`)
  await page.getByRole('button', { name: 'Join consultation', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: /Connected|connected/ }).first()).toBeVisible()
  await expect.poll(() => state.signals).toEqual(['CONNECTED'])
  state.others = 1
  await expect(page.getByLabel('Synthetic Patient video')).toBeVisible({ timeout: 10_000 })
  await context.setOffline(true)
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  await expect(page.getByText('Connection interrupted. Reconnecting…')).toBeVisible()
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(() => state.signals.at(-1)).toBe('CONNECTED')
  await page.getByRole('button', { name: 'End call for everyone', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm end call', exact: true }).click()
  await expect.poll(() => state.ends).toBe(1)
  await expect(page.getByText('The video call has ended.', { exact: false })).toBeVisible()
  expect(state.joins).toBe(1)
})

test('the patient leaves the room cleanly and is told when the clinician ended the call', async ({ page, context }) => {
  const state = await prepare(context, 'patient')
  state.others = 1
  await page.goto(`/patient/video-consultation/live?consultationId=${consultationId}`)
  await page.getByRole('button', { name: 'Join consultation', exact: true }).click()
  await expect(page.getByLabel('Synthetic Clinician video')).toBeVisible({ timeout: 10_000 })
  state.ended = true
  await expect(page.getByText('The video room has ended.')).toBeVisible({ timeout: 10_000 })
  expect(state.signals[0]).toBe('CONNECTED')
})

test('a coded join refusal is shown in the patient\'s language, not the API\'s English', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'qarevo_locale', value: 'de', url: baseURL! }])
  const state = await prepare(context, 'patient')
  state.joinRefusal = { error_code: 'VIDEO_ROOM_NOT_OPEN', message: 'The video room opens 15 minutes before your appointment.' }
  await page.goto(`/patient/video-consultation/live?consultationId=${consultationId}`)
  await page.getByRole('button', { name: 'Sprechstunde beitreten', exact: true }).click()
  await expect(page.getByText('Der Videoraum öffnet 15 Minuten vor Ihrem Termin.')).toBeVisible()
  await expect(page.getByText('The video room opens 15 minutes', { exact: false })).toHaveCount(0)
  expect(state.joins).toBe(1)
})

for (const width of [320, 1440]) for (const scheme of ['light', 'dark'] as const) {
  test(`simulated video room fits ${width}px in ${scheme} mode`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 900 }); await page.emulateMedia({ colorScheme: scheme })
    const state = await prepare(context, 'doctor'); state.others = 1
    await page.goto(`/doctor/video-consultation?consultationId=${consultationId}`)
    await page.getByRole('button', { name: 'Join consultation', exact: true }).click()
    await expect(page.getByLabel('Synthetic Patient video')).toBeVisible({ timeout: 10_000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
  })
}


// Invalid handshakes must never fall through to a different media client.
for (const role of ['doctor', 'patient'] as const) for (const locale of ['de', 'en'] as const) for (const issue of ['unsupported', 'invalid', 'unsupported-launch', 'conflicting-launch'] as const) {
  test(`${role} ${locale}: ${issue} video provider response is private, actionable and recoverable`, async ({ page, context, baseURL }) => {
    const c = (locale === 'de' ? de : en).videoRoom, theme = locale === 'de' ? 'dark' : 'light'
    await context.addCookies([{ name: 'qarevo_locale', value: locale, url: baseURL! }])
    await presetTheme(context, theme); await page.setViewportSize({ width: locale === 'de' ? 320 : 1280, height: 900 })
    await context.addInitScript(() => {
      Object.defineProperty(window, '__syntheticDeviceRequests', { value: { count: 0 }, configurable: true })
      const devices = navigator.mediaDevices
      if (devices) Object.defineProperty(devices, 'getUserMedia', { value: () => { (window as unknown as { __syntheticDeviceRequests: { count: number } }).__syntheticDeviceRequests.count++; return Promise.reject(new Error('No real media in synthetic tests')) }, configurable: true })
    })
    const state = await prepare(context, role)
    state.joinPayload = issue === 'unsupported'
      ? { ...join, media_placement: { ...join.media_placement, Provider: 'synthetic-private-external-provider' } }
      : issue === 'unsupported-launch'
        ? { ...join, launch: { version: 1, mode: 'hosted', provider: 'simulated' } }
        : issue === 'conflicting-launch'
          ? { ...join, launch: { version: 1, mode: 'sdk', provider: 'chime' } }
          : { ...join, join_token: '' }
    const path = role === 'doctor' ? '/doctor/video-consultation' : '/patient/video-consultation/live'
    await page.goto(`${path}?consultationId=${consultationId}`)
    await page.getByRole('button', { name: c.join, exact: true }).click()
    await expect(page.locator('.consultation-room').getByRole('alert')).toHaveText(issue === 'unsupported' || issue === 'unsupported-launch' ? c.unsupportedProvider : c.invalidJoinResponse)
    expect(state.signals).toEqual([]); expect(state.joins).toBe(1)
    expect(await page.evaluate(() => (window as unknown as { __syntheticDeviceRequests: { count: number } }).__syntheticDeviceRequests.count)).toBe(0)
    await expect(page.locator('body')).not.toContainText('synthetic-private-external-provider')
    await expect(page.locator('body')).not.toContainText(join.join_token)
    expect(await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toContain(join.join_token)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expectNoSeriousA11yIssues(page, theme)
    state.joinPayload = join
    await page.getByRole('button', { name: c.join, exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => state.signals).toEqual(['CONNECTED'])
    await expect(page.locator('.consultation-room').getByRole('alert')).toHaveCount(0)
    expect(state.joins).toBe(2)
    await page.getByRole('button', { name: c.leave, exact: true }).click()
    await expect.poll(() => state.signals).toEqual(['CONNECTED', 'DISCONNECTED'])
  })
}


for (const role of ['doctor', 'patient'] as const) test(`${role}: legacy API responses still join without launch metadata`, async ({ page, context }) => {
  const state = await prepare(context, role)
  const { launch, ...legacy } = join
  expect(launch.version).toBe(1)
  state.joinPayload = legacy
  const path = role === 'doctor' ? '/doctor/video-consultation' : '/patient/video-consultation/live'
  await page.goto(`${path}?consultationId=${consultationId}`)
  await page.getByRole('button', { name: 'Join consultation', exact: true }).click()
  await expect.poll(() => state.signals).toEqual(['CONNECTED'])
  await expect(page.locator('.consultation-room').getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: en.videoRoom.leave, exact: true }).click()
  await expect.poll(() => state.signals).toEqual(['CONNECTED', 'DISCONNECTED'])
})

for (const role of ['doctor', 'patient'] as const) {
  const language = role === 'doctor' ? 'de' : 'en'
  const theme = language === 'de' ? 'dark' : 'light'
  const copy = (language === 'de' ? de : en).videoRoom
  const path = '/' + role + '/video-consultation' + (role === 'patient' ? '/live' : '') + '?consultationId=' + consultationId
  test(role + ' portal presentation stays local through a provider end', async ({ context, page, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: language, url: baseURL! }])
    await presetTheme(context, theme)
    await page.setViewportSize({ width: 320, height: 900 })
    const state = await prepare(context, role)
    state.joinPayload = { ...join, branding: { logo: 'https://untrusted.invalid/logo', text: 'External identity', color: 'magenta' } }
    const foreign: string[] = []
    page.on('request', request => { if (new URL(request.url()).hostname === 'untrusted.invalid') foreign.push(request.url()) })
    state.ended = true
    await page.goto(path)
    const panel = page.locator('.consultation-room')
    await panel.getByRole('button', { name: copy.join, exact: true }).click()
    await expect(panel.getByRole('status').filter({ hasText: copy.roomEnded })).toBeVisible()
    await expect(panel.getByRole('button', { name: copy.join, exact: true })).toHaveCount(0)
    await expect(panel.locator('video')).toHaveCount(0)
    await expect(panel).not.toContainText('External identity')
    expect(await panel.evaluate(el => {
      const css = getComputedStyle(el)
      return ['surface', 'text', 'border', 'font-body', 'focus-ring'].every(key => {
        const value = css.getPropertyValue('--' + key).trim()
        return value && value === css.getPropertyValue('--service-' + key).trim()
      }) && document.documentElement.scrollWidth <= innerWidth
    })).toBe(true)
    await expectNoSeriousA11yIssues(page, theme)
    expect(foreign).toEqual([])
  })

  test(role + ' appointment check keeps unknown errors private and supports recovery', async ({ context, page, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: language, url: baseURL! }])
    const state = await prepare(context, role)
    const panel = page.locator('.consultation-room')
    const joinButton = panel.getByRole('button', { name: copy.join, exact: true })
    let refusal = 503
    await page.route('**/api/v1/consultations/' + consultationId, route => refusal
      ? route.fulfill({ status: refusal, json: { detail: 'Synthetic partner debug detail' } })
      : route.fallback())
    await page.goto(path)
    await expect(panel.getByRole('alert')).toHaveText(copy.checkFailed)
    await expect(panel).not.toContainText(copy.readyToJoin)
    await expect(joinButton).toHaveCount(0)
    refusal = 0
    await panel.getByRole('button', { name: copy.retryCheck }).click()
    await expect(joinButton).toBeVisible()
    await page.route('**/video-session/join', route => route.fulfill({
      status: 503,
      json: { detail: 'Live video is not enabled in this development environment. Your appointment remains saved.' },
    }))
    await joinButton.click()
    await expect(panel.getByRole('alert')).toHaveText(copy.videoDisabled)
    refusal = 404
    await page.reload()
    await expect(panel.getByRole('alert')).toHaveText(copy.notFound)
    await expect(panel.getByRole('link', { name: copy.backToAppointments })).toHaveAttribute('href', '/' + role + '/appointments')
    await expect(joinButton).toHaveCount(0)
    await expect(page.locator('body')).not.toContainText('Synthetic partner debug detail')
    expect(state.signals).toEqual([])
  })

  test(role + ' provider detail remains private and a failed join can be retried', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'qarevo_locale', value: language, url: baseURL! }])
    const state = await prepare(context, role)
    state.joinRefusal = { error_code: 'UNRECOGNIZED', message: 'Synthetic partner debug detail' }
    await page.goto(path)
    const panel = page.locator('.consultation-room')
    const joinButton = panel.getByRole('button', { name: copy.join, exact: true })
    await joinButton.click()
    await expect(panel.getByRole('alert')).toHaveText(copy.connectFailed)
    await expect(page.locator('body')).not.toContainText('Synthetic partner debug detail')
    expect(state.signals).toEqual([])
    state.joinRefusal = null
    await joinButton.click()
    await expect(panel.getByText(copy.statusConnected, { exact: true })).toBeVisible()
    expect(state.signals).toEqual(['CONNECTED'])
  })
}

test('presence recovery stops on withdrawal and removes participant details', async ({ context, page }) => {
  const state = await prepare(context, 'doctor')
  let reads = 0
  await page.route('**/video/simulated/presence', route => route.fulfill({
    status: ++reads === 1 ? 503 : 403, json: { detail: 'Synthetic partner debug detail' },
  }))
  await page.goto('/doctor/video-consultation?consultationId=' + consultationId)
  const room = page.locator('.consultation-room')
  await room.getByRole('button', { name: en.videoRoom.join, exact: true }).click()
  await expect(room.getByText(en.videoRoom.presenceDelayed)).toBeVisible()
  await expect(room.getByRole('alert')).toHaveText(en.videoRoom.accessLost, { timeout: 10000 })
  await expect(room).not.toContainText('Synthetic Patient')
  await expect(room).not.toContainText('Synthetic partner debug detail')
  await expect(room.locator('video, audio, button')).toHaveCount(0)
  await expect(room.getByRole('link')).toHaveAttribute('href', '/doctor/appointments')
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.waitForTimeout(3300)
  expect(reads).toBe(2)
  expect(state.signals).toEqual(['CONNECTED'])
})

for (const role of ['doctor','patient'] as const) {
  test(role + ' restored room hides the previous appointment until authorization returns', async ({ context, page }) => {
    const state = await prepare(context, role)
    const room = page.locator('.consultation-room')
    const joinButton = room.getByRole('button', { name: en.videoRoom.join, exact: true })
    await page.goto('/' + role + '/video-consultation' + (role === 'patient' ? '/live' : '') + '?consultationId=' + consultationId)
    await joinButton.click()
    await expect(room.getByText(en.videoRoom.statusConnected, { exact: true })).toBeVisible()
    if (role === 'doctor') await room.getByRole('button', {name: en.videoRoom.endForAll, exact: true}).click()
    let checks = 0
    await page.route('**/consultations/' + consultationId, async route => {
      if (route.request().method() === 'OPTIONS') return route.fallback()
      checks++
      return route.fulfill({ status: 403, json: {detail: 'private upstream detail'} })
    })
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted:true}))
      window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}))
    })
    await expect(room.getByRole('alert')).toHaveText(en.videoRoom.accessLost)
    await expect(room.locator('dialog, button, audio, video, .consultation-context')).toHaveCount(0)
    await expect(room).not.toContainText(/Synthetic|private upstream/)
    expect(checks).toBe(1)
    expect(state.joins).toBe(1)
    expect(state.ends).toBe(0)
  })
}

test('restored room requires an explicit new join after a temporary failure', async ({context,page}) => {
  const state = await prepare(context,'doctor')
  await page.goto('/doctor/video-consultation?consultationId=' + consultationId)
  const room = page.locator('.consultation-room')
  await room.getByRole('button', { name: en.videoRoom.join, exact: true }).click()
  await expect(room.getByText(en.videoRoom.statusConnected, {exact:true})).toBeVisible()
  let reads = 0
  await page.route('**/consultations/' + consultationId, async route => {
    if(route.request().method()==='OPTIONS') return route.fallback()
    if(++reads === 1) return route.fulfill({status:503,json:{detail:'private error'}})
    return route.fallback()
  })
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))
  })
  await expect(room.getByRole('alert')).toHaveText(en.videoRoom.checkFailed)
  await expect(room).not.toContainText('Synthetic Patient')
  await room.getByRole('button', {name:en.videoRoom.retryCheck}).click()
  await expect(room.getByText(en.videoRoom.restored)).toBeVisible()
  await expect(room.getByRole('checkbox')).not.toBeChecked()
  expect(state.joins).toBe(1)
  await room.getByRole('button',{name:en.videoRoom.join,exact:true}).click()
  await expect.poll(()=>state.joins).toBe(2)
})

test('mismatched appointment data cannot open a video room',async({context,page})=>{
  const state=await prepare(context,'doctor')
  await page.route('**/consultations/'+consultationId,route=>route.request().method()==='OPTIONS'?route.fallback():route.fulfill({
    json:{consultation_id:episodeId,patient_name:'Other participant',status:'SCHEDULED',episode_id:episodeId},
  }))
  await page.goto('/doctor/video-consultation?consultationId='+consultationId)
  const room=page.locator('.consultation-room')
  await expect(room.getByRole('alert')).toHaveText(en.videoRoom.accessLost)
  await expect(room).not.toContainText('Other participant')
  await expect(room.locator('button, audio, video')).toHaveCount(0)
  expect(state.joins).toBe(0)
})

test('revoked end permission closes the confirmation and hides the previous patient',async({context,page})=>{
  await prepare(context,'doctor')
  await page.route('**/video-session/end',route=>route.request().method()==='OPTIONS'?route.fallback():route.fulfill({status:403,json:{detail:'private refusal'}}))
  await page.goto('/doctor/video-consultation?consultationId='+consultationId)
  const room=page.locator('.consultation-room')
  await room.getByRole('button',{name:en.videoRoom.join,exact:true}).click()
  await room.getByRole('button',{name:en.videoRoom.endForAll,exact:true}).click()
  await room.getByRole('dialog').getByRole('button',{name:en.videoRoom.confirmEnd,exact:true}).click()
  await expect(room.getByRole('alert')).toHaveText(en.videoRoom.accessLost)
  await expect(room.locator('dialog, button, audio, video')).toHaveCount(0)
  await expect(room).not.toContainText(/Synthetic Patient|private refusal/)
})
