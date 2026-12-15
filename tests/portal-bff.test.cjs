const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function loadServer(name) {
  const mod = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib/server', name + '.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { module: mod, exports: mod.exports, require: dependency => dependency.startsWith('.') ? loadServer(path.join(path.dirname(name), dependency)) : require(dependency), Request, Response, Headers, URL, Buffer, TextDecoder, AbortSignal, Date, process });
  return mod.exports;
}
const { handlePortalRequest } = loadServer('portal-bff');
const origin = 'https://dev.qarevo.example';
const csrf = 'a'.repeat(64);
const env = { API_BASE_URL: 'https://api.qarevo.example' };
const roles = { patient: 'PATIENT', doctor: 'PROVIDER', admin: 'ADMIN' };
const access = portal => `header.${Buffer.from(JSON.stringify({ sid: `${portal}-family` })).toString('base64url')}.signature`;

function cookie(portal = 'patient', extra = '') {
  return `qarevo_${portal}_csrf=${csrf}; __Host-qarevo_${portal}_access=${access(portal)}; __Host-qarevo_${portal}_refresh=${portal}-refresh${extra}`;
}
function req(endpoint, { portal = 'patient', method = 'GET', headers = {}, body, url = origin, cookies = cookie(portal) } = {}) {
  return new Request(url + endpoint, { method, headers: { Cookie: cookies, 'X-Qarevo-Session': `${portal}-family`, ...(method !== 'GET' && method !== 'HEAD' ? { Origin: new URL(url).origin, 'X-Qarevo-CSRF': csrf, 'Content-Type': 'application/json' } : {}), ...headers }, ...(body !== undefined ? { body: typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body) } : {}) });
}
function run(request, portal = 'patient', fetchImpl = async () => Response.json({ ok: true }), environment = env, params) {
  return handlePortalRequest(request, { portal, path: params ?? new URL(request.url).pathname.split('/').filter(Boolean) }, { fetchImpl, env: environment });
}
function identity(portal = 'patient', extra = {}) {
  return { user_id: `${portal}-user`, role: roles[portal], provider_id: portal === 'doctor' ? 'doctor-profile' : null, session_id: `${portal}-family`, absolute_expires_at: '2030-01-01T00:00:00Z', server_time: new Date().toISOString(), ...extra };
}
function authResponse(extra = {}) { return Response.json({ access_token: 'private-access', refresh_token: 'private-refresh', expires_in: 900, ...extra }); }

test('CSRF bootstrap is random, public, no-store and portal-specific without auth cookies', async () => {
  const first = await run(req('/api/v1/browser-csrf', { cookies: '' }), 'patient', undefined, env, ['csrf']);
  const token = (await first.json()).csrf_token;
  assert.match(token, /^[a-f0-9]{64}$/);
  const set = first.headers.get('set-cookie');
  assert.match(set, /qarevo_patient_csrf=/);
  assert.match(set, /Path=\/.*SameSite=Lax; Secure/);
  assert.doesNotMatch(set, /HttpOnly|Domain=/);
  assert.equal(first.headers.get('cache-control'), 'no-store, private');
  const second = await run(req('/csrf', { cookies: '' }), 'doctor', undefined, env, ['csrf']);
  assert.notEqual((await second.json()).csrf_token, token);
  assert.match(second.headers.get('set-cookie'), /qarevo_doctor_csrf=/);
});

test('CSRF bootstrap retains valid token so concurrent tabs do not invalidate one another', async () => {
  const response = await run(req('/csrf'), 'patient', undefined, env, ['csrf']);
  assert.equal((await response.json()).csrf_token, csrf);
});

test('unsafe requests require exact origin, same-site metadata and matching CSRF', async () => {
  for (const headers of [{ Origin: 'https://attacker.example' }, { Origin: '' }, { 'X-Qarevo-CSRF': 'b'.repeat(64) }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    let calls = 0;
    const response = await run(req('/api/v1/patient/settings', { method: 'PUT', body: {}, headers }), 'patient', async () => { calls++; return Response.json({}); });
    assert.equal(response.status, 403);
    assert.equal(calls, 0);
  }
});

test('duplicate scoped cookies fail closed instead of using an ambiguous domain cookie', async () => {
  const response = await run(req('/api/v1/session', { cookies: cookie('patient', '; __Host-qarevo_patient_access=forged') }));
  assert.equal(response.status, 400);
});

test('one portal cannot use another portal cookies or call its namespace', async () => {
  let calls = 0;
  const mock = async () => { calls++; return Response.json({}); };
  assert.equal((await run(req('/api/v1/patient/dashboard', { cookies: cookie('doctor') }), 'patient', mock)).status, 401);
  assert.equal((await run(req('/api/v1/doctor/workspace'), 'patient', mock)).status, 403);
  assert.equal((await run(req('/api/v1/auth/admin/login', { method: 'POST', body: {} }), 'patient', mock)).status, 403);
  assert.equal(calls, 0);
});

test('configured portal origins reject other logical scopes on that host', async () => {
  const bound = { ...env, PORTAL_PATIENT_ORIGIN: origin };
  assert.equal((await run(req('/api/v1/session', { portal: 'doctor' }), 'doctor', undefined, bound)).status, 403);
  assert.equal((await run(req('/api/v1/session'), 'patient', async () => Response.json(identity()), bound)).status, 200);
});

test('invalid portal, traversal, encoded separators and unknown namespaces never proxy', async () => {
  for (const segments of [['api', 'v1', '..', 'admin'], ['api', 'v1', 'patient%2Fadmin'], ['api', 'v1', 'patient', '..'], ['api', 'v1', 'patient', 'a/b'], ['internal', 'v1', 'patient'], ['api', 'v1', 'internal']]) {
    let calls = 0;
    assert.ok([403, 404].includes((await run(req('/anything'), 'patient', async () => { calls++; return Response.json({}); }, env, segments)).status));
    assert.equal(calls, 0);
  }
  assert.equal((await run(req('/api/v1/session'), 'owner')).status, 404);
});

test('upstream origin is fixed, secure and never taken from request headers or path', async () => {
  for (const base of ['http://api.qarevo.example', 'https://user:password@api.qarevo.example', 'https://api.qarevo.example/path', 'https://api.qarevo.example/?secret=1', 'file:///tmp/api']) {
    assert.equal((await run(req('/api/v1/session'), 'patient', undefined, { API_BASE_URL: base })).status, 503);
  }
  assert.equal((await run(req('/api/v1/session'), 'patient', undefined, {})).status, 503);
  assert.equal((await run(req('/api/v1/session', { url: 'http://dev.qarevo.example' }))).status, 400);
});

test('browser Authorization, cookies, forwarding and refresh headers are not trusted or forwarded', async () => {
  await run(req('/api/v1/patient/dashboard?limit=10', { headers: { Authorization: 'Bearer attacker', 'X-Qarevo-Refresh-Token': 'attacker-refresh', 'X-Forwarded-For': '1.1.1.1', Host: 'attacker.example' } }), 'patient', async (url, init) => {
    assert.equal(url.toString(), 'https://api.qarevo.example/api/v1/patient/dashboard?limit=10');
    assert.equal(init.headers.get('authorization'), `Bearer ${access('patient')}`);
    for (const name of ['cookie', 'x-qarevo-refresh-token', 'x-forwarded-for', 'host']) assert.equal(init.headers.get(name), null);
    assert.equal(init.redirect, 'manual');
    assert.equal(init.cache, 'no-store');
    return Response.json({ ok: true });
  });
});

test('public sign-in does not accidentally forward an existing identity', async () => {
  const response = await run(req('/api/v1/auth/login', { method: 'POST', body: { email: 'synthetic@example.test', password: 'not-a-real-secret' } }), 'patient', async (_url, init) => {
    assert.equal(init.headers.get('authorization'), null);
    assert.equal(init.headers.get('cookie'), null);
    return Response.json({ detail: 'Invalid credentials' }, { status: 401 });
  });
  assert.equal(response.status, 401);
});

for (const portal of Object.keys(roles)) test(`${portal} sign-in verifies role before issuing host-only HttpOnly cookies and strips all credentials`, async () => {
  const endpoint = portal === 'patient' ? '/api/v1/auth/login' : `/api/v1/auth/${portal}/login`;
  let calls = 0;
  const response = await run(req(endpoint, { portal, method: 'POST', body: {} }), portal, async (url, init) => {
    if (++calls === 1) return authResponse({ nested: { temp_token: 'never-expose', preserved: true } });
    assert.equal(url.pathname, '/api/v1/session');
    assert.equal(init.headers.Authorization, 'Bearer private-access');
    return Response.json(identity(portal));
  });
  assert.equal(calls, 2);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.deepEqual(payload.browser_session, { user_id: `${portal}-user`, role: roles[portal], provider_id: portal === 'doctor' ? 'doctor-profile' : null, session_id: `${portal}-family` });
  assert.deepEqual(payload.nested, { preserved: true });
  assert.equal(payload.access_token, undefined);
  assert.equal(payload.refresh_token, undefined);
  const allCookies = response.headers.getSetCookie();
  assert.equal(allCookies.length, 3);
  assert.match(allCookies[0], new RegExp(`^__Host-qarevo_${portal}_access=private-access;`));
  assert.match(allCookies[1], new RegExp(`^__Host-qarevo_${portal}_refresh=private-refresh;`));
  for (const value of allCookies) {
    assert.match(value, /Path=\/; Expires=.*SameSite=Lax; Secure; HttpOnly$/);
    assert.doesNotMatch(value, /Domain=/);
  }
  assert.equal(response.headers.get('cache-control'), 'no-store, private');
});

test('role mismatch, missing clinician identity, invalid deadline and failed session verification issue no cookies', async () => {
  const cases = [
    { data: identity('doctor'), portal: 'patient', status: 403 },
    { data: identity('doctor', { provider_id: null }), portal: 'doctor', status: 403 },
    { data: identity('patient', { session_id: '' }), portal: 'patient', status: 403 },
    { data: identity('patient', { absolute_expires_at: 'invalid' }), portal: 'patient', status: 401 },
    { data: identity('patient', { absolute_expires_at: '2020-01-01T00:00:00Z' }), portal: 'patient', status: 401 },
  ];
  for (const item of cases) {
    const endpoint = item.portal === 'doctor' ? '/api/v1/auth/doctor/login' : '/api/v1/auth/login';
    let count = 0;
    const response = await run(req(endpoint, { portal: item.portal, method: 'POST', body: {} }), item.portal, async () => ++count === 1 ? authResponse() : Response.json(item.data));
    assert.equal(response.status, item.status);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.doesNotMatch(await response.text(), /private-access|private-refresh/);
  }
  let count = 0;
  const unavailable = await run(req('/api/v1/auth/login', { method: 'POST', body: {} }), 'patient', async () => ++count === 1 ? authResponse() : Response.json({ detail: 'Down' }, { status: 500 }));
  assert.equal(unavailable.status, 502);
  assert.equal(unavailable.headers.get('set-cookie'), null);
});

test('physician MFA token stays HttpOnly and is used only for verify/resend operations', async () => {
  const challenge = await run(req('/api/v1/auth/doctor/login', { portal: 'doctor', method: 'POST', body: {} }), 'doctor', async () => Response.json({ temp_token: 'mfa-secret', expires_in: 600, email_verified: true }));
  const body = await challenge.json();
  assert.equal(body.mfa_pending, true);
  assert.equal(body.temp_token, undefined);
  assert.ok(challenge.headers.getSetCookie().some(value => value.startsWith('__Host-qarevo_doctor_mfa=mfa-secret;') && value.endsWith('; Secure; HttpOnly')));
  const response = await run(req('/api/v1/auth/mfa/resend-email', { portal: 'doctor', method: 'POST', body: {}, cookies: cookie('doctor', '; __Host-qarevo_doctor_mfa=stored-mfa'), headers: { Authorization: 'Bearer injected' } }), 'doctor', async (_url, init) => {
    assert.equal(init.headers.get('authorization'), 'Bearer stored-mfa');
    return Response.json({ message: 'Sent' });
  });
  assert.equal(response.status, 200);
  assert.equal((await run(req('/api/v1/auth/mfa/verify-email', { portal: 'doctor', method: 'POST', body: {} }), 'doctor')).status, 401);
});

test('administrator MFA challenge stays HttpOnly and only admin verify/resend use it', async () => {
  const challenge = await run(req('/api/v1/auth/admin/login', { portal: 'admin', method: 'POST', body: {} }), 'admin', async () => Response.json({ temp_token: 'admin-mfa-secret', mfa_required: true, expires_in: 600, email_verified: true, phone_verified: false }));
  const body = await challenge.json();
  assert.equal(body.mfa_pending, true);
  assert.equal(body.temp_token, undefined);
  assert.ok(challenge.headers.getSetCookie().some(value => value.startsWith('__Host-qarevo_admin_mfa=admin-mfa-secret;') && value.endsWith('; Secure; HttpOnly')));
  const verified = await run(req('/api/v1/auth/admin/mfa/verify', { portal: 'admin', method: 'POST', body: { code: '123456' }, cookies: cookie('admin', '; __Host-qarevo_admin_mfa=stored-admin-mfa') }), 'admin', async (_url, init) => {
    assert.equal(init.headers.get('authorization'), 'Bearer stored-admin-mfa');
    return Response.json({ message: 'checked' });
  });
  assert.equal(verified.status, 200);
  // Another portal cannot reach the administrator step, and a patient login cannot return a challenge.
  assert.equal((await run(req('/api/v1/auth/admin/mfa/verify', { portal: 'doctor', method: 'POST', body: {} }), 'doctor')).status, 403);
  assert.equal((await run(req('/api/v1/auth/login', { method: 'POST', body: {} }), 'patient', async () => Response.json({ temp_token: 'x', expires_in: 60 }))).status, 502);
});

test('provider sign-up ticket stays HttpOnly and reaches only the same portal registration', async () => {
  const finished = await run(req('/api/v1/auth/social/google/finish', { method: 'POST', body: {} }), 'patient', async () => Response.json({ registration_required: true, registration_ticket: 'signed-ticket', profile: { email: 'new@example.com' }, expires_in: 1800 }));
  const body = await finished.json();
  assert.equal(body.registration_ticket, undefined);
  assert.equal(body.profile.email, 'new@example.com');
  assert.ok(finished.headers.getSetCookie().some(value => value.startsWith('__Host-qarevo_patient_social=signed-ticket;') && value.endsWith('; Secure; HttpOnly')));
  const withTicket = cookie('patient', '; __Host-qarevo_patient_social=stored-ticket');
  const registered = await run(req('/api/v1/patient/register', { method: 'POST', body: {}, cookies: withTicket, headers: { 'X-Qarevo-Social-Ticket': 'injected' } }), 'patient', async (_url, init) => {
    assert.equal(init.headers.get('x-qarevo-social-ticket'), 'stored-ticket');
    return Response.json({ user_id: 'synthetic', message: 'ok' }, { status: 201 });
  });
  assert.equal(registered.status, 201);
  assert.ok(registered.headers.getSetCookie().some(value => value.startsWith('__Host-qarevo_patient_social=;')));
  // Other requests never carry the ticket.
  await run(req('/api/v1/patient/settings', { cookies: withTicket }), 'patient', async (_url, init) => {
    assert.equal(init.headers.get('x-qarevo-social-ticket'), null);
    return Response.json({});
  });
});

test('refresh and logout inject only their portal refresh cookie, never the supplied body token', async () => {
  for (const endpoint of ['refresh', 'logout']) {
    const response = await run(req(`/api/v1/auth/${endpoint}`, { method: 'POST', body: { refresh_token: 'injected-refresh' } }), 'patient', async (_url, init) => {
      assert.equal(JSON.parse(init.body).refresh_token, 'patient-refresh');
      return Response.json({ message: endpoint }, { status: endpoint === 'refresh' ? 401 : 200 });
    });
    const values = response.headers.getSetCookie();
    assert.equal(values.length, 3);
    for (const value of values) {
      assert.match(value, /^__Host-qarevo_patient_/);
      assert.match(value, /Expires=Thu, 01 Jan 1970/);
      assert.doesNotMatch(value, /doctor|admin/);
    }
  }
});

test('shared session metadata is nonsecret and refresh header is injected on device/security actions only', async () => {
  const response = await run(req('/api/v1/session'), 'patient', async () => Response.json(identity()));
  assert.equal((await response.json()).browser_session.session_id, 'patient-family');
  assert.equal(response.headers.get('X-Qarevo-Session-Id'), 'patient-family');
  for (const endpoint of ['/api/v1/security', '/api/v1/patient/settings/active-devices']) {
    await run(req(endpoint), 'patient', async (_url, init) => {
      assert.equal(init.headers.get('X-Qarevo-Refresh-Token'), 'patient-refresh');
      return Response.json({});
    });
  }
});

test('stale tabs cannot mutate, refresh or log out a newer session and cannot clear its cookies', async () => {
  for (const endpoint of ['/api/v1/patient/settings', '/api/v1/auth/refresh', '/api/v1/auth/logout']) {
    for (const marker of ['older-family', '']) {
      let calls = 0;
      const response = await run(req(endpoint, { method: 'POST', body: {}, headers: { 'X-Qarevo-Session': marker } }), 'patient', async () => { calls++; return Response.json({}); });
      assert.equal(response.status, 409);
      assert.equal((await response.json()).detail.error_code, 'SESSION_CHANGED');
      assert.equal(response.headers.get('set-cookie'), null);
      assert.equal(calls, 0);
    }
  }
});

test('session bootstrap alone accepts absent marker; a conflicting explicit marker is rejected', async () => {
  const bootstrap = await run(req('/api/v1/session', { headers: { 'X-Qarevo-Session': '' } }), 'patient', async () => Response.json(identity()));
  assert.equal(bootstrap.status, 200);
  assert.equal(bootstrap.headers.get('X-Qarevo-Session-Id'), 'patient-family');
  const changed = await run(req('/api/v1/session', { headers: { 'X-Qarevo-Session': 'old-family' } }));
  assert.equal(changed.status, 409);
});

test('social linking requires scoped auth and cannot request a different portal', async () => {
  assert.equal((await run(req('/api/v1/auth/social/google/link/start', { method: 'POST', body: {}, cookies: `qarevo_patient_csrf=${csrf}` }))).status, 401);
  assert.equal((await run(req('/api/v1/auth/social/google/start', { method: 'POST', body: { portal: 'PROVIDER' } }))).status, 403);
  assert.equal((await run(req('/api/v1/auth/social/providers', { portal: 'admin' }), 'admin')).status, 403);
});

test('binary uploads/downloads preserve bytes and safe headers without leaking upstream cookies', async () => {
  const bytes = new Uint8Array([0, 255, 1, 128]);
  const response = await run(req('/api/v1/patient/medical-records/upload', { method: 'POST', body: bytes, headers: { 'Content-Type': 'multipart/form-data; boundary=synthetic' } }), 'patient', async (_url, init) => {
    assert.deepEqual(new Uint8Array(init.body), bytes);
    assert.equal(init.headers.get('content-type'), 'multipart/form-data; boundary=synthetic');
    return new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="synthetic.bin"', 'Server-Timing': 'db;dur=8', 'X-Query-Count': '2', 'Retry-After': '30', 'Set-Cookie': 'global=bad; Domain=.example', 'Cache-Control': 'public' } });
  });
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="synthetic.bin"');
  assert.equal(response.headers.get('server-timing'), 'db;dur=8');
  assert.equal(response.headers.get('x-query-count'), '2');
  assert.equal(response.headers.get('retry-after'), '30');
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('cache-control'), 'no-store, private');
});

test('bounded uploads reject oversized declared and streamed bodies before upstream', async () => {
  for (const options of [{ body: '{}', headers: { 'Content-Length': String(5 * 1024 * 1024) } }, { body: new Uint8Array(4 * 1024 * 1024 + 1) }]) {
    let calls = 0;
    const response = await run(req('/api/v1/patient/medical-records/upload', { method: 'POST', ...options }), 'patient', async () => { calls++; return Response.json({}); });
    assert.equal(response.status, 413);
    assert.equal(calls, 0);
  }
});

test('redirects, credentials in query and upstream errors never become an open proxy or secret leak', async () => {
  assert.equal((await run(req('/api/v1/patient/dashboard?access_token=bad'))).status, 400);
  const redirected = await run(req('/api/v1/patient/dashboard'), 'patient', async () => new Response(null, { status: 307, headers: { Location: 'https://attacker.example' } }));
  assert.equal(redirected.status, 502);
  assert.equal(redirected.headers.get('location'), null);
  const error = await run(req('/api/v1/patient/dashboard'), 'patient', async () => Response.json({ detail: { message: 'Unavailable', refresh_token: 'private' } }, { status: 500 }));
  assert.equal(error.status, 500);
  assert.equal((await error.json()).detail.refresh_token, undefined);
  const network = await run(req('/api/v1/patient/dashboard'), 'patient', async () => { throw new Error('sensitive upstream URL/token'); });
  assert.equal(network.status, 502);
  assert.doesNotMatch(await network.text(), /sensitive/);
});

test('loopback development alone uses non-Secure development names', async () => {
  let count = 0;
  const response = await run(req('/api/v1/auth/login', { url: 'http://localhost:3000', method: 'POST', body: {}, cookies: `qarevo_patient_csrf=${csrf}` }), 'patient', async () => ++count === 1 ? authResponse() : Response.json(identity()), { API_BASE_URL: 'http://127.0.0.1:8000' });
  assert.equal(response.status, 200);
  assert.match(response.headers.getSetCookie()[0], /^qarevo_patient_access=/);
  assert.doesNotMatch(response.headers.getSetCookie()[0], /Secure|Domain=/);
  assert.match(response.headers.getSetCookie()[0], /HttpOnly/);
});

test('JSON arrays/null, structured JSON types, HEAD and no-content responses preserve supported shapes', async () => {
  for (const body of [null, [{ id: 'synthetic', temp_token: 'must-strip' }]]) {
    const response = await run(req('/api/v1/patient/appointments'), 'patient', async () => Response.json(body));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), body === null ? null : [{ id: 'synthetic' }]);
    assert.equal(response.headers.get('X-Qarevo-Session-Id'), 'patient-family');
  }
  const problem = await run(req('/api/v1/patient/dashboard'), 'patient', async () => new Response(JSON.stringify({ detail: 'Unavailable', access_token: 'secret' }), { status: 500, headers: { 'Content-Type': 'application/problem+json' } }));
  assert.equal(problem.status, 500);
  assert.equal((await problem.json()).access_token, undefined);
  for (const method of ['DELETE', 'HEAD']) {
    const response = await run(req('/api/v1/patient/settings/passkeys/synthetic', { method, ...(method === 'DELETE' ? { body: {} } : {}) }), 'patient', async () => new Response(null, { status: 204, headers: { 'Content-Type': 'application/json' } }));
    assert.equal(response.status, 204);
    assert.equal(await response.text(), '');
  }
});

test('incomplete or non-JSON identity responses never leak credentials or issue cookies', async () => {
  for (const upstream of [Response.json({ access_token: 'secret' }), Response.json({ refresh_token: 'secret' }), Response.json(null), new Response('secret', { headers: { 'Content-Type': 'text/plain' } })]) {
    const response = await run(req('/api/v1/auth/login', { method: 'POST', body: {} }), 'patient', async () => upstream);
    assert.equal(response.status, 502);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.doesNotMatch(await response.text(), /secret/);
  }
});

test('route wrapper requires portal header and preserves existing API paths', () => {
  const wrapper = fs.readFileSync(path.join(__dirname, '../app/api/v1/[...path]/route.ts'), 'utf8');
  assert.match(wrapper, /request.headers.get\('X-Qarevo-Portal'\)/);
  assert.match(wrapper, /'api', 'v1', \.\.\.path/);
  assert.match(wrapper, /'browser-csrf'/);
});

test('proxy client context is signed only in Vercel with an explicit sufficient secret and valid overwritten IP', () => {
  const { signProxyContext } = loadServer('proxy-context');
  const request = new Request(origin + '/api/v1/patient/dashboard', { headers: {
    'X-Forwarded-For': '198.51.100.55', 'X-Qarevo-Client-IP': '198.51.100.99', 'X-Qarevo-Proxy-Signature': 'forged',
  } });
  const target = new URL('https://api.qarevo.example/api/v1/patient/dashboard?limit=10');
  const secret = 'synthetic-test-secret-at-least-32-characters';
  for (const environment of [{}, { VERCEL: '1' }, { VERCEL: '1', BROWSER_PROXY_SECRET: 'short' }, { VERCEL: '0', BROWSER_PROXY_SECRET: secret }]) {
    assert.equal(Object.keys(signProxyContext(request, target, environment)).length, 0);
  }
  assert.equal(Object.keys(signProxyContext(request, target, { VERCEL: '1', BROWSER_PROXY_SECRET: secret })).length, 0);
  for (const invalid of ['not-an-ip', '198.51.100.1, 198.51.100.2', '127.0.0.1:3000', '198.51.100.1\nforged']) {
    const headers = new Headers();
    // Native Headers rejects newlines before they can reach the signer.
    if (invalid.includes('\n')) { assert.throws(() => headers.set('x-vercel-forwarded-for', invalid)); continue; }
    headers.set('x-vercel-forwarded-for', invalid);
    assert.equal(Object.keys(signProxyContext(new Request(origin, { headers }), target, { VERCEL: '1', BROWSER_PROXY_SECRET: secret })).length, 0);
  }
});

test('proxy signature binds exact timestamp, method, path, query and client IP without exposing the secret', () => {
  const { signProxyContext } = loadServer('proxy-context');
  const { createHmac } = require('node:crypto');
  const secret = 'synthetic-test-secret-at-least-32-characters';
  const environment = { VERCEL: '1', BROWSER_PROXY_SECRET: secret };
  const target = new URL('https://api.qarevo.example/api/v1/patient/settings?version=2');
  for (const ip of ['198.51.100.12', '2001:db8::12']) {
    const request = new Request(origin + '/api/v1/patient/settings', { method: 'PUT', headers: { 'x-vercel-forwarded-for': ip, 'x-forwarded-for': '198.51.100.99' } });
    const result = signProxyContext(request, target, environment, 2_000_000_001_234);
    assert.equal(result['X-Qarevo-Client-IP'], ip);
    assert.equal(result['X-Qarevo-Proxy-Time'], '2000000001');
    const expected = createHmac('sha256', secret).update(`2000000001\nPUT\n/api/v1/patient/settings?version=2\n${ip}`).digest('hex');
    assert.equal(result['X-Qarevo-Proxy-Signature'], expected);
    assert.doesNotMatch(JSON.stringify(result), new RegExp(secret));
    const nextTime = signProxyContext(request, target, environment, 2_000_000_002_234);
    assert.notEqual(nextTime['X-Qarevo-Proxy-Signature'], expected);
    const nextPath = signProxyContext(request, new URL('https://api.qarevo.example/api/v1/patient/settings?version=3'), environment, 2_000_000_001_234);
    assert.notEqual(nextPath['X-Qarevo-Proxy-Signature'], expected);
    const nextMethod = signProxyContext(new Request(origin, { headers: { 'x-vercel-forwarded-for': ip } }), target, environment, 2_000_000_001_234);
    assert.notEqual(nextMethod['X-Qarevo-Proxy-Signature'], expected);
  }
});

test('identity routes the API does not serve are refused without an upstream request', async () => {
  // The physician phone check lives under doctor/; the bare names were never API routes.
  for (const suffix of ['verify-phone-code', 'resend-verification-sms']) {
    for (const portal of ['patient', 'doctor', 'admin']) {
      let calls = 0
      const response = await run(req(`/api/v1/auth/${suffix}`, { portal, method: 'POST', body: { code: '123456' }, cookies: `qarevo_${portal}_csrf=${csrf}` }), portal, async () => { calls++; return Response.json({}) })
      assert.equal(response.status, 403)
      assert.equal(calls, 0)
    }
  }
})

test('doctor registration phone verification is public only within the physician portal', async () => {
  for (const suffix of ['doctor/resend-phone-verification', 'doctor/verify-phone-code']) {
    let calls = 0
    const endpoint = `/api/v1/auth/${suffix}`
    const response = await run(req(endpoint, { portal: 'doctor', method: 'POST', body: { phone: '15123456789', country_code: '49', code: '123456' }, cookies: `qarevo_doctor_csrf=${csrf}` }), 'doctor', async (url, init) => {
      calls++
      assert.equal(url.pathname, endpoint)
      assert.equal(init.headers.get('Authorization'), null)
      return Response.json({ message: 'Synthetic verification response' })
    })
    assert.equal(response.status, 200)
    assert.equal(calls, 1)
    for (const portal of ['patient', 'admin']) {
      assert.equal((await run(req(endpoint, { portal, method: 'POST', body: {} }), portal)).status, 403)
    }
  }
})

 test('browser origin uses HTTP Host when Next constructs an internal localhost URL; forwarded host is ignored',async()=>{
  let calls=0;
  const request=req('/api/v1/auth/login',{url:'http://localhost:3000',cookies:`qarevo_patient_csrf=${csrf}`,method:'POST',body:{},headers:{Host:'127.0.0.1:3100',Origin:'http://127.0.0.1:3100','X-Forwarded-Host':'attacker.example'}});
  const result=await run(request,'patient',async()=>{calls++;return Response.json({detail:'Invalid credentials'},{status:401})});
  assert.equal(result.status,401);assert.equal(calls,1);
  const forged=req('/api/v1/auth/login',{url:'http://localhost:3000',cookies:`qarevo_patient_csrf=${csrf}`,method:'POST',body:{},headers:{Host:'127.0.0.1:3100',Origin:'https://attacker.example','X-Forwarded-Host':'attacker.example'}});
  assert.equal((await run(forged)).status,403);
});
 test('malformed HTTP Host is rejected before any upstream request',async()=>{
  for(const host of ['good.example,evil.example','good.example/evil','evil@example.test','good.example?bad']) {
    const result=await run(req('/api/v1/session',{headers:{Host:host}}));assert.equal(result.status,400);
  }
});

const requestUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
test('the boundary mints one reference per request, ignores browser/upstream IDs and preserves safe timing metadata', async () => {
  for (const portal of ['patient', 'doctor', 'admin']) {
    const forged = '11111111-1111-4111-8111-111111111111'; let forwarded;
    const response = await run(req(`/api/v1/${portal}/settings`, { portal, headers: { 'X-Request-ID': forged } }), portal, async (_url, init) => {
      forwarded = init.headers.get('X-Request-ID'); assert.match(forwarded, requestUuid); assert.notEqual(forwarded, forged);
      return Response.json({ detail: 'Synthetic service unavailable' }, { status: 503, headers: { 'X-Request-ID': 'malformed-upstream', 'Server-Timing': 'db;dur=4', 'X-Query-Count': '2', 'Set-Cookie': 'foreign=private; Domain=.example' } });
    });
    assert.equal(response.headers.get('X-Request-ID'), forwarded); assert.equal(response.status, 503);
    assert.equal(response.headers.get('server-timing'), 'db;dur=4'); assert.equal(response.headers.get('x-query-count'), '2');
    assert.equal(response.headers.get('set-cookie'), null); assert.equal(response.headers.get('cache-control'), 'no-store, private');
    assert.equal((await response.json()).detail, 'Synthetic service unavailable');
  }
});
test('local boundary failures and unavailable upstreams always return fresh references without sensitive exception data', async () => {
  const responses = [await run(req('/api/v1/patient/settings', { method: 'POST', body: {}, headers: { Origin: 'https://foreign.invalid' } })),
    await run(req('/api/v1/doctor/settings'), 'patient'), await run(req('/api/v1/patient/settings'), 'patient', async () => { throw new Error('Synthetic secret token https://private.invalid/clinical'); }),
    await run(req('/api/v1/patient/settings'), 'unknown'), await run(req('/api/v1/patient/settings'), 'patient', undefined, {})];
  const references = responses.map(response => response.headers.get('X-Request-ID'));
  references.forEach(value => assert.match(value, requestUuid)); assert.equal(new Set(references).size, references.length);
  for (const response of responses) { assert.equal(response.headers.get('cache-control'), 'no-store, private'); assert.doesNotMatch(await response.text(), /secret token|private.invalid|clinical/); }
});
test('login and its private identity verification share correlation without changing host-only cookies or browser payloads', async () => {
  const references = [];
  const response = await run(req('/api/v1/auth/login', { method: 'POST', body: { email: 'synthetic@example.test' } }), 'patient', async (url, init) => {
    references.push(init.headers instanceof Headers ? init.headers.get('X-Request-ID') : init.headers['X-Request-ID']);
    return new URL(url).pathname === '/api/v1/session' ? Response.json(identity()) : authResponse();
  });
  assert.equal(response.status, 200); assert.equal(references.length, 2); references.forEach(value => assert.equal(value, response.headers.get('X-Request-ID')));
  assert.match(response.headers.get('set-cookie'), /__Host-qarevo_patient_access=.*HttpOnly/); assert.doesNotMatch(response.headers.get('set-cookie'), /Domain=/);
  const body = await response.json(); assert.equal(body.access_token, undefined); assert.equal(body.refresh_token, undefined); assert.equal(body.browser_session.role, 'PATIENT');
});
test('CSRF bootstrap, no-content and HEAD keep their original body/cookie semantics with a boundary reference', async () => {
  const csrfResponse = await run(req('/api/v1/browser-csrf', { cookies: '' }), 'patient', undefined, env, ['csrf']); assert.match(csrfResponse.headers.get('X-Request-ID'), requestUuid); assert.match(csrfResponse.headers.get('set-cookie'), /qarevo_patient_csrf=/);
  for (const method of ['GET', 'HEAD']) { const response = await run(req('/api/v1/patient/settings', { method }), 'patient', async () => new Response(null, { status: 204 })); assert.match(response.headers.get('X-Request-ID'), requestUuid); assert.equal(response.status, 204); assert.equal(await response.text(), ''); }
});

test('local boundary failures produce one safe diagnostic with the exact returned reference', async () => {
  const events = [], sentinel = 'SyntheticPrivateClinicalToken', request = req('/api/v1/patient/' + sentinel + '?q=' + sentinel, { method: 'POST', body: { note: sentinel }, headers: { Origin: 'https://foreign.invalid/' + sentinel, 'X-Request-ID': sentinel, 'X-Sensitive': sentinel } });
  const response = await handlePortalRequest(request, { portal: 'patient', path: ['api', 'v1', 'patient', sentinel] }, { env, now: () => 10, diagnosticLogger: (level, event) => events.push({ level, event }), fetchImpl: async () => { throw new Error('Must not forward'); } });
  assert.equal(response.status, 403); assert.equal(events.length, 1); assert.equal(events[0].level, 'warn');
  assert.equal(events[0].event.request_id, response.headers.get('X-Request-ID')); assert.equal(events[0].event.route_template, '/api/v1/[...path]');
  assert.deepEqual(Object.keys(events[0].event).sort(), ['duration_ms', 'event', 'method', 'portal', 'request_id', 'route_template', 'status_code']);
  assert.equal(events[0].event.method, 'POST'); assert.equal(events[0].event.portal, 'patient'); assert.equal(events[0].event.status_code, 403);
  assert.doesNotMatch(JSON.stringify(events), new RegExp(sentinel + '|foreign.invalid|Origin|X-Sensitive|Cookie|Authorization|stack|note'));
});
test('upstream timeout and invalid portal diagnostics exclude exception text, raw route values and incoming references', async () => {
  const events = [], sentinel = 'SyntheticPrivateTimeout https://private.invalid/record', references = [];
  for (const portal of ['doctor', 'private-portal-sentinel']) {
    let tick = 0;
    const request = req('/api/v1/doctor/private-record?clinical=private-query-sentinel', { portal: 'doctor', headers: { 'X-Request-ID': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' } });
    const response = await handlePortalRequest(request, { portal, path: ['api', 'v1', 'doctor', 'private-record'] }, { env, now: () => (tick++ ? 30001 : 0), diagnosticLogger: (level, event) => events.push({ level, event }), fetchImpl: async () => { throw new DOMException(sentinel, 'TimeoutError'); } });
    references.push(response.headers.get('X-Request-ID')); assert.equal(events.at(-1).event.request_id, references.at(-1));
    assert.equal(response.headers.get('cache-control'), 'no-store, private'); assert.doesNotMatch(await response.text(), /SyntheticPrivateTimeout|private.invalid|private-query-sentinel/);
  }
  assert.equal(events[0].level, 'error'); assert.equal(events[0].event.status_code, 502); assert.equal(events[0].event.duration_ms, 30001);
  assert.equal(events[1].event.portal, 'unknown'); assert.equal(events[1].event.status_code, 404);
  assert.doesNotMatch(JSON.stringify(events), /SyntheticPrivateTimeout|private.invalid|private-record|private-query-sentinel|private-portal-sentinel|aaaaaaaa-aaaa/);
});
test('slow successes log one warning while a failed sink cannot change response headers, bytes or cookies', async () => {
  let tick = 0; const events = [];
  const response = await handlePortalRequest(req('/api/v1/patient/settings'), { portal: 'patient', path: ['api', 'v1', 'patient', 'settings'] }, { env, now: () => tick++ ? 1250.4 : 0, diagnosticLogger: (level, event) => events.push({ level, event }), fetchImpl: async () => Response.json({ ok: true }) });
  assert.equal(response.status, 200); assert.equal(events.length, 1); assert.equal(events[0].level, 'warn'); assert.equal(events[0].event.event, 'bff_request_slow'); assert.equal(events[0].event.duration_ms, 1250); assert.equal(events[0].event.request_id, response.headers.get('X-Request-ID'));
  const failedSink = await handlePortalRequest(req('/api/v1/browser-csrf', { cookies: '' }), { portal: 'patient', path: ['csrf'] }, { env, fetchImpl: async () => { throw new Error('CSRF must not forward'); }, now: () => 1000 * tick++, diagnosticLogger: () => { throw new Error('Synthetic sink unavailable'); } });
  assert.equal(failedSink.status, 200); assert.match(failedSink.headers.get('X-Request-ID'), requestUuid); assert.match(failedSink.headers.get('set-cookie'), /qarevo_patient_csrf=.*SameSite=Lax; Secure/); assert.match((await failedSink.json()).csrf_token, /^[a-f0-9]{64}$/);
});

test('a rejected asynchronous diagnostic sink is isolated from the actual boundary response', async () => {
  const response = await handlePortalRequest(req('/api/v1/doctor/settings'), { portal: 'patient', path: ['api', 'v1', 'doctor', 'settings'] }, { env, fetchImpl: async () => Response.json({}), diagnosticLogger: async () => { throw new Error('Synthetic asynchronous sink failure'); } });
  assert.equal(response.status, 403); assert.match(response.headers.get('X-Request-ID'), requestUuid); assert.equal(response.headers.get('cache-control'), 'no-store, private');
  assert.doesNotMatch(await response.text(), /asynchronous sink failure/);
})

test('doctor conditional PUT/DELETE forwards only one validated strong version without weakening session or CSRF', async () => {
  const version = '"qwv1_' + 'a'.repeat(43) + '"'
  for (const [method, endpoint] of [['PUT', '/api/v1/doctor/prescriptions'], ['PUT', '/api/v1/doctor/lab-orders'], ['PUT', '/api/v1/doctor/care-plans/patient/cp-record'], ...['prescriptions', 'care-plans', 'lab-orders'].map(kind => ['DELETE', `/api/v1/doctor/${kind}/patient/record`])]) {
    const result = await run(req(endpoint, { portal: 'doctor', method, body: method === 'PUT' ? { patient_id: 'patient' } : undefined, headers: { 'If-Match': version, Authorization: 'Bearer forged', 'X-Qarevo-Refresh-Token': 'forged' } }), 'doctor', async (_url, init) => {
      assert.equal(init.headers.get('If-Match'), version); assert.equal(init.headers.get('Authorization'), `Bearer ${access('doctor')}`); assert.equal(init.headers.get('Cookie'), null); assert.equal(init.headers.get('X-Qarevo-Refresh-Token'), null)
      return Response.json({ detail: { error_code: 'CLINICAL_RECORD_CHANGED', message: 'This clinical record has changed. Reload it before saving or deleting.' } }, { status: 412 })
    })
    assert.equal(result.status, 412); assert.equal((await result.json()).detail.error_code, 'CLINICAL_RECORD_CHANGED'); assert.equal(result.headers.get('cache-control'), 'no-store, private')
  }
  for (const headers of [{ Origin: 'https://forged.invalid', 'If-Match': version }, { 'X-Qarevo-CSRF': 'wrong', 'If-Match': version }]) assert.equal((await run(req('/api/v1/doctor/prescriptions', { portal: 'doctor', method: 'PUT', body: {}, headers }), 'doctor')).status, 403)
})
test('weak, wildcard, malformed and duplicate conditional versions fail closed and never echo their values', async () => {
  const valid = '"qwv1_' + 'a'.repeat(43) + '"'
  for (const value of ['*', 'W/' + valid, valid + ', ' + valid, '', 'synthetic-private-version']) {
    let calls = 0
    const response = await run(req('/api/v1/doctor/prescriptions', { portal: 'doctor', method: 'PUT', body: {}, headers: { 'If-Match': value } }), 'doctor', async () => { calls++; return Response.json({}) })
    assert.equal(response.status, 400); assert.equal(calls, 0); assert.doesNotMatch(await response.text(), /synthetic-private-version|qwv1_/)
  }
})
test('If-Match is not a generic browser header override and legacy missing values are not fabricated', async () => {
  const value = '"qwv1_' + 'a'.repeat(43) + '"'
  for (const [portal, method, endpoint] of [['doctor', 'POST', '/api/v1/doctor/lab-orders'], ['doctor', 'PUT', '/api/v1/doctor/profile'], ['patient', 'PUT', '/api/v1/patient/settings']]) {
    const response = await run(req(endpoint, { portal, method, body: {}, headers: { 'If-Match': value } }), portal, async (_url, init) => { assert.equal(init.headers.get('If-Match'), null); return Response.json({}) })
    assert.equal(response.status, 200)
  }
  const legacy = await run(req('/api/v1/doctor/prescriptions', { portal: 'doctor', method: 'PUT', body: {} }), 'doctor', async (_url, init) => { assert.equal(init.headers.get('If-Match'), null); return Response.json({}) })
  assert.equal(legacy.status, 200)
})

for (const endpoint of ['/api/v1/auth/practice/verify', '/api/v1/auth/practice/invitations/accept-owner']) test('practice identity entry verifies its separate purpose before cookies: ' + endpoint, async () => {
  const paths = [], adminCookie = cookie('admin');
  const response = await run(req(endpoint, { portal: 'practice', method: 'POST', cookies: `qarevo_practice_csrf=${csrf}; ${adminCookie}`, body: { challenge_id: 'synthetic-challenge', code: '123456' } }), 'practice', async (url, init) => {
    paths.push(new URL(url).pathname);
    if (paths.length === 1) { assert.equal(new Headers(init.headers).get('Authorization'), null); return authResponse(); }
    assert.equal(new URL(url).pathname, '/api/v1/practice/session'); assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer private-access');
    return Response.json(identity('admin', { role: 'PRACTICE', provider_id: null, session_id: 'practice-family' }));
  });
  assert.equal(response.status, 200);
  const body = await response.json(); assert.equal(body.browser_session.role, 'PRACTICE'); assert.equal(body.browser_session.user_id, 'admin-user');
  assert.equal(body.access_token, undefined); assert.equal(body.refresh_token, undefined);
  assert.match(response.headers.get('set-cookie'), /__Host-qarevo_practice_access=.*HttpOnly/); assert.doesNotMatch(response.headers.get('set-cookie'), /qarevo_admin_|qarevo_doctor_|qarevo_patient_|Domain=/);
});

test('practice cookies and generic session/refresh/logout map only to practice-purpose routes', async () => {
  const calls = [];
  const status = await run(req('/api/v1/session', { portal: 'practice' }), 'practice', async (url, init) => {
    calls.push(new URL(url).pathname); assert.equal(new Headers(init.headers).get('Authorization'), `Bearer ${access('practice')}`);
    return Response.json(identity('patient', { role: 'PRACTICE', provider_id: null, session_id: 'practice-family' }));
  });
  assert.equal(status.status, 200); assert.deepEqual(calls, ['/api/v1/practice/session']); assert.equal((await status.json()).browser_session.role, 'PRACTICE');
  const logout = await run(req('/api/v1/auth/logout', { portal: 'practice', method: 'POST', body: {} }), 'practice', async (url, init) => {
    assert.equal(new URL(url).pathname, '/api/v1/auth/practice/logout'); assert.equal(JSON.parse(init.body).refresh_token, 'practice-refresh'); return Response.json({ message: 'Signed out' });
  });
  assert.equal(logout.status, 200); assert.match(logout.headers.get('set-cookie'), /qarevo_practice_access=;/); assert.doesNotMatch(logout.headers.get('set-cookie'), /qarevo_patient_|qarevo_admin_|qarevo_doctor_/);
  const refreshed = await run(req('/api/v1/auth/refresh', { portal: 'practice', method: 'POST', body: {} }), 'practice', async (url, init) => {
    assert.equal(new URL(url).pathname, '/api/v1/auth/practice/refresh'); assert.equal(JSON.parse(init.body).refresh_token, 'practice-refresh'); return Response.json({ detail: 'Expired practice session.' }, { status: 401 });
  });
  assert.equal(refreshed.status, 401); assert.match(refreshed.headers.get('set-cookie'), /qarevo_practice_access=;/);
});

test('practice scope refuses clinical/admin namespaces, OAuth and other-portal cookies', async () => {
  let calls = 0;
  for (const endpoint of ['/api/v1/patient/medical-records', '/api/v1/doctor/workspace', '/api/v1/admin/practices', '/api/v1/consultations', '/api/v1/meetings', '/api/v1/security', '/api/v1/auth/social/providers', '/api/v1/auth/social/google/start', '/api/v1/auth/social/apple/start']) {
    const response = await run(req(endpoint, { portal: 'practice' }), 'practice', async () => { calls++; return Response.json({}); }); assert.equal(response.status, 403, endpoint);
  }
  const forbidden = await run(req('/api/v1/practice/workspace', { portal: 'practice', cookies: cookie('admin') }), 'practice', async () => { calls++; return Response.json({}); });
  assert.equal(forbidden.status, 401); assert.equal(calls, 0);
});

test('practice conditional writes retain saved versions and reject weak validators', async () => {
  const endpoint = '/api/v1/practice/practices/11111111-1111-4111-8111-111111111111';
  const response = await run(req(endpoint, { portal: 'practice', method: 'PATCH', body: { name: 'Synthetic Practice' }, headers: { 'If-Match': '"3"' } }), 'practice', async (_url, init) => { assert.equal(new Headers(init.headers).get('If-Match'), '"3"'); return Response.json({ ok: true }); });
  assert.equal(response.status, 200);
  assert.equal((await run(req(endpoint, { portal: 'practice', method: 'PATCH', body: {}, headers: { 'If-Match': 'W/"3"' } }), 'practice')).status, 400);
});

test('practice role verification rejects a global administrator session before setting cookies', async () => {
  let calls = 0;
  const response = await run(req('/api/v1/auth/practice/verify', { portal: 'practice', method: 'POST', body: {} }), 'practice', async () => ++calls === 1 ? authResponse() : Response.json(identity('admin')));
  assert.equal(response.status, 403); assert.equal(response.headers.get('set-cookie'), null);
});

for (const [portal, endpoint] of [['practice', '/api/v1/auth/reset-password'], ['patient', '/api/v1/auth/reset-password'], ['admin', '/api/v1/auth/admin/login'], ['practice', '/api/v1/practice/security/password']]) test('identity422neverechoesvalidationinput/context in ' + portal + endpoint, async () => {
  const response = await run(req(endpoint, { portal, method: 'POST', body: {} }), portal, async () => Response.json({ detail: [{ loc: ['body', 'new_password'], type: 'value_error', msg: 'Use a stronger password.', input: 'PRIVATE-PASSWORD', ctx: { token: 'PRIVATE-RESET-TOKEN' } }], secret: 'PRIVATE-SECRET' }, { status: 422 }));
  assert.equal(response.status, 422); const body = await response.text(); assert.doesNotMatch(body, /PRIVATE|input|ctx|secret/); assert.deepEqual(JSON.parse(body), { detail: [{ loc: ['body', 'new_password'], type: 'value_error', msg: 'Use a stronger password.' }] });
});

test('practice self-registration is public only in the practice portal and forwards no identity', async () => {
  let calls = 0
  const endpoint = '/api/v1/auth/practice/register'
  const response = await run(req(endpoint, { portal: 'practice', method: 'POST', body: { email: 'owner@example.com' }, cookies: `qarevo_practice_csrf=${csrf}` }), 'practice', async (url, init) => {
    calls++
    assert.equal(new URL(url).pathname, endpoint)
    assert.equal(new Headers(init.headers).get('Authorization'), null)
    return Response.json({ challenge_id: 'synthetic-challenge', expires_in: 300, resend_after: 60, message: 'Check your inbox.' }, { status: 202 })
  })
  assert.equal(response.status, 202)
  assert.equal(calls, 1)
  assert.equal(response.headers.get('set-cookie'), null)
  for (const portal of ['patient', 'doctor', 'admin']) {
    assert.equal((await run(req(endpoint, { portal, method: 'POST', body: {} }), portal)).status, 403)
  }
})

test('published legal documents are public reads in every portal; other legal paths never proxy', async () => {
  for (const portal of ['patient', 'doctor', 'admin', 'practice']) {
    for (const endpoint of ['/api/v1/legal/documents', '/api/v1/legal/documents/PLATFORM_AGREEMENT']) {
      let forwarded = null
      const response = await run(req(endpoint + '?locale=de', { portal, cookies: '' }), portal, async (url, init) => {
        forwarded = new URL(url)
        assert.equal(new Headers(init.headers).get('Authorization'), null)
        return Response.json({ kind: 'PLATFORM_AGREEMENT' })
      })
      assert.equal(response.status, 200, `${portal} ${endpoint}`)
      assert.equal(forwarded.pathname, endpoint)
    }
    for (const endpoint of ['/api/v1/legal/acceptances', '/api/v1/legal/documents/lowercase/extra']) {
      assert.equal((await run(req(endpoint, { portal, cookies: '' }), portal, async () => { throw new Error('must not proxy') })).status, 404, endpoint)
    }
  }
})

test('admin verification decisions forward one strong submission version and refuse weak ones', async () => {
  const endpoint = '/api/v1/admin/verifications/11111111-1111-4111-8111-111111111111/approve'
  let forwarded = null
  const response = await run(req(endpoint, { portal: 'admin', method: 'POST', headers: { 'If-Match': '"2"' }, body: { reason: 'Synthetic' } }), 'admin', async (url, init) => {
    forwarded = new Headers(init.headers).get('If-Match'); return Response.json({ submission: {} })
  })
  assert.equal(response.status, 200)
  assert.equal(forwarded, '"2"')
  for (const weak of ['W/"2"', '*', '"0"', '"2", "3"']) {
    const refused = await run(req(endpoint, { portal: 'admin', method: 'POST', headers: { 'If-Match': weak }, body: {} }), 'admin', async () => { throw new Error('must not proxy') })
    assert.equal(refused.status, 400, weak)
  }
})

test('issuing a settlement invoice forwards one strong statement version and refuses weak ones', async () => {
  const endpoint = '/api/v1/admin/settlement/statements/11111111-1111-4111-8111-111111111111/issue'
  let forwarded = null
  const response = await run(req(endpoint, { portal: 'admin', method: 'POST', headers: { 'If-Match': '"3"' }, body: {} }), 'admin', async (url, init) => {
    forwarded = new Headers(init.headers).get('If-Match'); return Response.json({ id: 'statement' })
  })
  assert.equal(response.status, 200)
  assert.equal(forwarded, '"3"')
  for (const weak of ['W/"3"', '*', '"0"']) {
    const refused = await run(req(endpoint, { portal: 'admin', method: 'POST', headers: { 'If-Match': weak }, body: {} }), 'admin', async () => { throw new Error('must not proxy') })
    assert.equal(refused.status, 400, weak)
  }
  const other = await run(req('/api/v1/admin/settlement/statements/11111111-1111-4111-8111-111111111111/issue', { portal: 'practice', method: 'POST', headers: { 'If-Match': '"3"' }, body: {} }), 'practice', async () => { throw new Error('must not proxy') })
  assert.equal(other.status, 403)
})

test('fee codes forward one saved version for the physician only and refuse weak ones', async () => {
  const base = '/api/v1/doctor/appointments/11111111-1111-4111-8111-111111111111/fees'
  for (const [method, endpoint] of [['PUT', base], ['POST', `${base}/release`]]) {
    let forwarded = null
    const response = await run(req(endpoint, { portal: 'doctor', method, headers: { 'If-Match': '"4"' }, body: method === 'PUT' ? { items: [] } : {} }), 'doctor', async (_url, init) => {
      forwarded = new Headers(init.headers).get('If-Match'); return Response.json({ enabled: true })
    })
    assert.equal(response.status, 200)
    assert.equal(forwarded, '"4"')
    for (const weak of ['W/"4"', '*', '"0"', '"4", "5"']) {
      const refused = await run(req(endpoint, { portal: 'doctor', method, headers: { 'If-Match': weak }, body: {} }), 'doctor', async () => { throw new Error('must not proxy') })
      assert.equal(refused.status, 400, weak)
    }
  }
  // The first save has no version yet; nothing is fabricated.
  const first = await run(req(base, { portal: 'doctor', method: 'PUT', body: { items: [] } }), 'doctor', async (_url, init) => { assert.equal(new Headers(init.headers).get('If-Match'), null); return Response.json({ enabled: true }) })
  assert.equal(first.status, 200)
  // Reading never forwards a browser-supplied version.
  const read = await run(req(base, { portal: 'doctor', method: 'GET', headers: { 'If-Match': '"4"' } }), 'doctor', async (_url, init) => { assert.equal(new Headers(init.headers).get('If-Match'), null); return Response.json({ enabled: true }) })
  assert.equal(read.status, 200)
})

test('the notification bell reaches the API for patients, clinicians and administrators', async () => {
  for (const portal of ['patient', 'doctor', 'admin']) {
    for (const [endpoint, method] of [['/api/v1/notifications/unread-count', 'GET'], ['/api/v1/notifications', 'GET'], ['/api/v1/notifications/read-all', 'POST']]) {
      let forwarded = ''
      const response = await run(req(endpoint, { portal, method, body: method === 'POST' ? {} : undefined }), portal, async url => { forwarded = String(url); return Response.json({ unread_count: 0, enabled: true }) })
      assert.equal(response.status, 200, `${portal} ${endpoint}`)
      assert.ok(forwarded.endsWith(endpoint), forwarded)
    }
  }
  const practice = await run(req('/api/v1/notifications/unread-count', { portal: 'practice' }), 'practice')
  assert.equal(practice.status, 403)
})

// 2 Dec 2026: the API sent `access_token: null` on registration and on a physician's
// confirmed email; the proxy read that as a broken session and turned created
// accounts into errors. Null or absent tokens mean "no session"; half sessions fail.
test('registration and verification replies with null token fields pass through without a session', async () => {
  const created = await run(req('/api/v1/patient/register', { method: 'POST', body: { email: 'synthetic@example.test' }, cookies: `qarevo_patient_csrf=${csrf}` }), 'patient',
    async () => Response.json({ user_id: 'synthetic-user', email_verified: false, next_action: 'VERIFY_EMAIL', access_token: null, refresh_token: null, token_type: null }, { status: 201 }));
  assert.equal(created.status, 201);
  const body = await created.json();
  assert.equal(body.next_action, 'VERIFY_EMAIL');
  assert.ok(!created.headers.getSetCookie().some(value => value.includes('_access=') && !value.includes('_access=;')));
  const confirmed = await run(req('/api/v1/auth/verify-email-code', { portal: 'doctor', method: 'POST', body: { email: 'synthetic@example.test', code: '123456' }, cookies: `qarevo_doctor_csrf=${csrf}` }), 'doctor',
    async () => Response.json({ message: 'Email verified successfully.', next_action: 'AWAIT_APPROVAL', access_token: null, refresh_token: null }));
  assert.equal(confirmed.status, 200);
  assert.equal((await confirmed.json()).next_action, 'AWAIT_APPROVAL');
  const half = await run(req('/api/v1/patient/register', { method: 'POST', body: {}, cookies: `qarevo_patient_csrf=${csrf}` }), 'patient',
    async () => Response.json({ user_id: 'synthetic-user', access_token: 'private-access', refresh_token: null }, { status: 201 }));
  assert.equal(half.status, 502);
});
