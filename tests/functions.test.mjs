import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const github = await import('../functions/api/github.js');
const middleware = await import('../functions/_middleware.js');

const realFetch = globalThis.fetch;
let calls;
beforeEach(() => {
  calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    if (String(url).includes('turnstile')) return new Response(JSON.stringify({ success: true }));
    return new Response('{"ok":true}', { status: 200 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

function proxy(body, env = { GH_PAT: 'x' }) {
  return github.onRequestPost({
    env,
    request: new Request('https://dash.lucafchala.com/api/github', { method: 'POST', body: JSON.stringify(body) }),
  });
}

describe('/api/github path validation', () => {
  test('allows the Contents API of ecosystem repos', async () => {
    const res = await proxy({ path: 'lucafchala/lucafchala.com/contents/_redirects' });
    assert.equal(res.status, 200);
    assert.equal(calls[0].url, 'https://api.github.com/repos/lucafchala/lucafchala.com/contents/_redirects');
  });

  test('allows nested paste folders', async () => {
    const res = await proxy({ path: 'lucafchala/paste.lucafchala.com/contents/camera-gear/index.html', method: 'PUT', body: { message: 'm', content: 'eA==' } });
    assert.equal(res.status, 200);
    assert.equal(calls[0].opts.method, 'PUT');
  });

  for (const path of [
    'lucafchala/lucafchala.com/contents/%2e%2e/%2e%2e/%2e%2e/%2e%2e/user',
    'lucafchala/lucafchala.com/contents/%2E%2E/collaborators/bob',
    'lucafchala/lucafchala.com/contents/../../user',
    'lucafchala/lucafchala.com/contents/./x',
    'lucafchala/lucafchala.com/contents/a\\..\\..\\user',
    'lucafchala/lucafchala.com/contents/x?ref=evil',
    'lucafchala/lucafchala.com/contents/',
    'lucafchala/lucafchala.com/collaborators/bob',
    'someone/else/contents/README.md',
    'lucafchala/lucafchala.com/contents//x',
  ]) {
    test(`rejects ${path}`, async () => {
      const res = await proxy({ path });
      assert.equal(res.status, 400);
      assert.equal(calls.length, 0);
    });
  }

  test('rejects methods outside GET/PUT/DELETE', async () => {
    const res = await proxy({ path: 'lucafchala/lucafchala.com/contents/_redirects', method: 'PATCH' });
    assert.equal(res.status, 405);
    assert.equal(calls.length, 0);
  });

  test('501 without GH_PAT', async () => {
    const res = await proxy({ path: 'lucafchala/lucafchala.com/contents/_redirects' }, {});
    assert.equal(res.status, 501);
  });

  test('GH_REPOS overrides the allowlist', async () => {
    const env = { GH_PAT: 'x', GH_REPOS: 'me/other' };
    assert.equal((await proxy({ path: 'me/other/contents/a.txt' }, env)).status, 200);
    assert.equal((await proxy({ path: 'lucafchala/lucafchala.com/contents/a.txt' }, env)).status, 400);
  });
});

function mw(path, { method = 'GET', cookie = '', body, origin = 'https://dash.lucafchala.com', type, env = { DASH_PASSWORD: 'pw', TURNSTILE_SECRET_KEY: 's' } } = {}) {
  const headers = new Headers();
  if (cookie) headers.set('Cookie', cookie);
  if (body) headers.set('Content-Type', type || 'application/x-www-form-urlencoded');
  if (origin && method !== 'GET') headers.set('Origin', origin);
  const request = new Request('https://dash.lucafchala.com' + path, { method, headers, body });
  return middleware.onRequest({ request, env, next: async () => new Response('app') });
}

async function login(next, password = 'pw') {
  const body = new URLSearchParams({ password, 'cf-turnstile-response': 't', next }).toString();
  return mw('/login', { method: 'POST', body });
}

describe('middleware', () => {
  test('unauthenticated API calls get 401 JSON, not a redirect', async () => {
    const res = await mw('/api/github');
    assert.equal(res.status, 401);
    assert.match(res.headers.get('Content-Type'), /json/);
  });

  test('unauthenticated pages redirect to /login with next', async () => {
    const res = await mw('/foo?x=1');
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('Location'), '/login?next=%2Ffoo%3Fx%3D1');
  });

  test('public assets and healthz skip auth', async () => {
    for (const p of ['/data.json', '/icon.svg', '/fonts/jetbrains-mono-latin.woff2', '/api/healthz']) {
      assert.equal(await (await mw(p)).text(), 'app', p);
    }
  });

  test('the deleted /favicon.svg is no longer public', async () => {
    assert.equal((await mw('/favicon.svg')).status, 302);
  });

  test('login page carries its own security headers and no inline script', async () => {
    const res = await mw('/login?next=/x');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
    assert.equal(res.headers.get('X-Frame-Options'), 'DENY');
    const html = await res.text();
    assert.match(html, /Painel/);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/);
    assert.doesNotMatch(html, /\son[a-z]+=/);
  });

  test('successful login sets the cookie and honours a same-origin next', async () => {
    const res = await login('/some/page?q=1');
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('Location'), '/some/page?q=1');
    assert.match(res.headers.get('Set-Cookie'), /dash_session=\d+\.[0-9a-f]{64}; Path=\/; HttpOnly; Secure; SameSite=Strict/);
  });

  // The second row keeps the origin but normalises to a path starting with
  // `//`, which a browser follows to another host.
  for (const evil of ['/\\evil.com', '//evil.com', 'https://evil.com/', '/\t/evil.com', 'javascript:alert(1)',
    'https://dash.lucafchala.com//evil.com', '/.//evil.com', '/..//evil.com', '/a/..//evil.com', '/%2e//evil.com', '/%2E%2E//evil.com',
    'https://dash.lucafchala.com/\\evil.com', '/./\\evil.com', '/.\t//evil.com', '/.\n//evil.com']) {
    test(`login next=${JSON.stringify(evil)} stays on origin`, async () => {
      const res = await login(evil);
      const loc = res.headers.get('Location');
      assert.ok(loc.startsWith('/') && !loc.startsWith('//') && !loc.startsWith('/\\'), loc);
      assert.equal(new URL(loc, 'https://dash.lucafchala.com').origin, 'https://dash.lucafchala.com');
    });
  }

  test('the login page never renders an off-origin next', async () => {
    for (const evil of ['/.//evil.com', 'https://dash.lucafchala.com//evil.com', '/%2e//evil.com']) {
      const html = await (await mw('/login?next=' + encodeURIComponent(evil))).text();
      assert.match(html, /name="next" value="\/"/, evil);
    }
  });

  test('wrong password is rejected', async () => {
    const res = await login('/', 'nope');
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('Set-Cookie'), null);
  });

  test('a valid session reaches the app; logout clears it', async () => {
    const cookie = (await login('/')).headers.get('Set-Cookie').split(';')[0];
    assert.equal(await (await mw('/', { cookie })).text(), 'app');
    const out = await mw('/logout', { cookie });
    assert.equal(out.status, 302);
    assert.match(out.headers.get('Set-Cookie'), /Max-Age=0/);
  });

  test('a malformed cookie reads as absent instead of throwing', async () => {
    const res = await mw('/', { cookie: 'dash_session=%E0%A4%A' });
    assert.equal(res.status, 302);
    assert.match(res.headers.get('Location'), /^\/login\?next=/);
    const page = await mw('/login', { cookie: 'lf_theme=%; dash_session=%' });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /data-theme="dark"/);
  });

  test('missing DASH_PASSWORD fails closed', async () => {
    const res = await mw('/', { cookie: 'dash_session=9999999999.abc', env: {} });
    assert.equal(res.status, 302);
  });
});

describe('limite de login por /64', () => {
  test('ipParaLimite: IPv6 vira o /64, IPv4 (e mapeado) segue por endereço', () => {
    const k = middleware.ipParaLimite;
    assert.equal(k('2001:db8:1:2:aaaa::1'), '2001:db8:1:2::/64');
    assert.equal(k('2001:DB8:1:2:ffff:ffff:ffff:ffff'), '2001:db8:1:2::/64');
    assert.equal(k('2001:db8::1'), '2001:db8:0:0::/64');
    assert.equal(k('::ffff:203.0.113.7'), '203.0.113.7');
    assert.equal(k('203.0.113.7'), '203.0.113.7');
    assert.equal(k(''), '');
  });

  test('trocar o fim do endereço dentro do mesmo /64 não ganha tentativas novas', async () => {
    const env = { DASH_PASSWORD: 'pw', TURNSTILE_SECRET_KEY: 's' };
    const tenta = (i) => {
      const headers = new Headers({ 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': `2001:db8:77:1::${(i + 1).toString(16)}`, Origin: 'https://dash.lucafchala.com' });
      const body = new URLSearchParams({ password: 'errada', 'cf-turnstile-response': 't', next: '/' }).toString();
      return middleware.onRequest({ request: new Request('https://dash.lucafchala.com/login', { method: 'POST', headers, body }), env, next: async () => new Response('app') });
    };
    const st = [];
    for (let i = 0; i < 7; i++) st.push((await tenta(i)).status);
    assert.deepEqual(st, [401, 401, 401, 401, 401, 429, 429]);
  });
});

describe('limite de login com o KV fora (cota do dia, >1 escrita/s na mesma chave)', () => {
  const kvFora = () => { throw new Error('KV: 429 Too Many Requests'); };
  const entra = (kv, ip, password) => middleware.onRequest({
    request: new Request('https://dash.lucafchala.com/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': ip, Origin: 'https://dash.lucafchala.com' },
      body: new URLSearchParams({ password, 'cf-turnstile-response': 't', next: '/' }).toString(),
    }),
    env: { DASH_PASSWORD: 'pw', TURNSTILE_SECRET_KEY: 's', DASH_KV: kv },
    next: async () => new Response('app'),
  });
  const realError = console.error;
  beforeEach(() => { console.error = () => {}; });
  afterEach(() => { console.error = realError; });

  test('a senha certa entra mesmo se o KV recusar o delete', async () => {
    const res = await entra({ get: async () => null, put: kvFora, delete: kvFora }, '198.51.100.1', 'pw');
    assert.equal(res.status, 302);
    assert.match(res.headers.get('Set-Cookie'), /^dash_session=/);
  });

  for (const [nome, get] of [['só a escrita falha', async () => null], ['tudo falha', kvFora]]) {
    test(`as erradas continuam contando (${nome})`, async () => {
      const kv = { get, put: kvFora, delete: kvFora }, ip = `198.51.100.${nome.length}`;
      const st = [];
      for (let i = 0; i < 6; i++) st.push((await entra(kv, ip, 'errada')).status);
      assert.deepEqual(st, [401, 401, 401, 401, 401, 429]);
      assert.equal((await entra(kv, ip, 'pw')).status, 429);
    });
  }

  test('com o KV de pé, é ele que conta', async () => {
    const m = new Map();
    const kv = { get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); } };
    for (let i = 0; i < 4; i++) await entra(kv, '198.51.100.90', 'errada');
    assert.equal(m.get('rl:198.51.100.90'), '4');
    assert.equal((await entra(kv, '198.51.100.90', 'pw')).status, 302);
    assert.equal(m.size, 0);
  });
});

describe('write allowlist and CSRF (review 2026-12-12)', () => {
  const sha = 'a'.repeat(40);
  for (const path of [
    'lucafchala/dash.lucafchala.com/contents/functions/_middleware.js',
    'lucafchala/dash.lucafchala.com/contents/_headers',
    'lucafchala/dash.lucafchala.com/contents/index.html',
    'lucafchala/lucafchala.com/contents/index.html',
    'lucafchala/lucafchala.com/contents/.github/workflows/x.yml',
    'lucafchala/paste.lucafchala.com/contents/fonts/index.html',
    'lucafchala/paste.lucafchala.com/contents/a/b/index.html',
    'lucafchala/paste.lucafchala.com/contents/paste.js',
  ]) {
    test(`refuses a write to ${path}`, async () => {
      const res = await proxy({ path, method: 'PUT', body: { message: 'm', content: 'eA==' } });
      assert.equal(res.status, 403);
      assert.equal(calls.length, 0);
    });
  }
  for (const path of [
    'lucafchala/lucafchala.com/contents/_redirects',
    'lucafchala/url.lucafchala.com/contents/index.html',
    'lucafchala/dash.lucafchala.com/contents/data.json',
    'lucafchala/paste.lucafchala.com/contents/pastes.json',
    'lucafchala/paste.lucafchala.com/contents/sitemap.xml',
    'lucafchala/paste.lucafchala.com/contents/camera-gear/index.html',
    'lucafchala/paste.lucafchala.com/contents/vela_f5-2024/index.html',
    'lucafchala/paste.lucafchala.com/contents/pgp/index.html',
  ]) {
    test(`allows a write to ${path}`, async () => {
      const res = await proxy({ path, method: 'PUT', body: { message: 'm', content: 'eA==', sha } });
      assert.equal(res.status, 200);
    });
  }
  test('reads stay open across allowed repos', async () => {
    assert.equal((await proxy({ path: 'lucafchala/dash.lucafchala.com/contents/functions/_middleware.js' })).status, 200);
  });
  test('extra body keys (branch, committer) are refused', async () => {
    const res = await proxy({ path: 'lucafchala/dash.lucafchala.com/contents/data.json', method: 'PUT', body: { message: 'm', content: 'eA==', branch: 'evil' } });
    assert.equal(res.status, 400);
    assert.equal(calls.length, 0);
  });
  test('DELETE needs a sha and no content', async () => {
    const path = 'lucafchala/paste.lucafchala.com/contents/old/index.html';
    assert.equal((await proxy({ path, method: 'DELETE', body: { message: 'm' } })).status, 400);
    assert.equal((await proxy({ path, method: 'DELETE', body: { message: 'm', sha } })).status, 200);
  });
  test('a POST from a sibling subdomain is refused before auth', async () => {
    const res = await mw('/api/github', { method: 'POST', body: '{}', type: 'application/json', origin: 'https://paste.lucafchala.com' });
    assert.equal(res.status, 403);
  });
  test('a POST with no Origin and no Sec-Fetch-Site is refused', async () => {
    const res = await mw('/api/github', { method: 'POST', body: '{}', type: 'application/json', origin: '' });
    assert.equal(res.status, 403);
  });
  test('an API POST that is not JSON is refused', async () => {
    const res = await mw('/api/github', { method: 'POST', body: '{}', type: 'text/plain' });
    assert.equal(res.status, 403);
  });
  test('a same-origin JSON POST reaches auth (401 without a session)', async () => {
    const res = await mw('/api/github', { method: 'POST', body: '{}', type: 'application/json' });
    assert.equal(res.status, 401);
  });
});
