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

// Regras que a suíte não prendia (24/12/2026): trocar qualquer uma destas
// linhas no _middleware.js ou no github.js deixava todos os testes verdes,
// inclusive aceitar um cookie de sessão com assinatura inventada.
describe('sessão, Turnstile e limite: o que falha calado', () => {
  const SITE = 'https://dash.lucafchala.com';
  const ENV = { DASH_PASSWORD: 'pw', TURNSTILE_SECRET_KEY: 's' };
  const app = (path, { cookie = '', env = ENV, headers = {}, method = 'GET', body } = {}) => middleware.onRequest({
    request: new Request(SITE + path, { method, body, headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers } }),
    env, next: async () => new Response('app'),
  });
  const entra = ({ env = ENV, password = 'pw', ts = 't', ip }) => middleware.onRequest({
    request: new Request(`${SITE}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': ip, Origin: SITE },
      body: new URLSearchParams({ password, 'cf-turnstile-response': ts, next: '/' }).toString(),
    }),
    env, next: async () => new Response('app'),
  });
  const sessao = async (ip) => (await entra({ ip })).headers.get('Set-Cookie').split(';')[0];
  const realNow = Date.now;
  afterEach(() => { Date.now = realNow; });

  test('assinatura inventada, trocada ou de outra validade não entra', async () => {
    const boa = await sessao('192.0.2.1');
    assert.equal(await (await app('/', { cookie: boa })).text(), 'app');
    const [exp, sig] = boa.split('=')[1].split('.');
    const outra = (sig[0] === '0' ? '1' : '0') + sig.slice(1);
    for (const t of [`${exp}.${'0'.repeat(64)}`, `${exp}.${outra}`, `${Number(exp) + 86400}.${sig}`, `${exp}.`, exp]) {
      assert.equal((await app('/', { cookie: `dash_session=${t}` })).status, 302, t);
    }
  });

  test('a sessão vence em 24 h no servidor, não só no navegador', async () => {
    const c = await sessao('192.0.2.2');
    const t0 = realNow();
    Date.now = () => t0 + 23 * 3600_000;
    assert.equal(await (await app('/', { cookie: c })).text(), 'app');
    Date.now = () => t0 + 25 * 3600_000;
    assert.equal((await app('/', { cookie: c })).status, 302);
  });

  test('Turnstile recusado, sem segredo ou sem token: a senha certa não entra', async () => {
    assert.equal((await entra({ ip: '192.0.2.3', env: { DASH_PASSWORD: 'pw' } })).status, 400);
    assert.equal((await entra({ ip: '192.0.2.3', ts: '' })).status, 400);
    globalThis.fetch = async () => new Response(JSON.stringify({ success: false }));
    const r = await entra({ ip: '192.0.2.3' });
    assert.equal(r.status, 400);
    assert.equal(r.headers.get('Set-Cookie'), null);
  });

  test('sem DASH_PASSWORD, senha vazia não casa com segredo ausente', async () => {
    for (const password of ['', 'undefined']) {
      const r = await entra({ ip: '192.0.2.4', env: { TURNSTILE_SECRET_KEY: 's' }, password });
      assert.equal(r.status, 401);
      assert.equal(r.headers.get('Set-Cookie'), null);
    }
  });

  test('o contador do KV barra a senha certa e tem prazo para sumir', async () => {
    const cheio = { get: async () => '5', put: async () => {}, delete: async () => {} };
    assert.equal((await entra({ ip: '192.0.2.5', env: { ...ENV, DASH_KV: cheio } })).status, 429);
    let opcoes;
    const kv = { get: async () => null, put: async (k, v, o) => { opcoes = o; }, delete: async () => {} };
    await entra({ ip: '192.0.2.6', env: { ...ENV, DASH_KV: kv }, password: 'errada' });
    assert.equal(opcoes.expirationTtl, 900);
  });

  test('o limite em memória solta depois de 15 minutos', async () => {
    const ip = '192.0.2.7', t0 = realNow();
    for (let i = 0; i < 5; i++) await entra({ ip, password: 'errada' });
    assert.equal((await entra({ ip })).status, 429);
    Date.now = () => t0 + 16 * 60_000;
    assert.equal((await entra({ ip })).status, 302);
  });

  test('o navegador dizendo que veio de um site irmão: 403, mesmo com o cookie', async () => {
    const cookie = await sessao('192.0.2.8');
    const manda = site => app('/api/github', { method: 'POST', body: '{}', cookie, headers: { 'Content-Type': 'application/json', Origin: SITE, 'Sec-Fetch-Site': site } });
    assert.equal((await manda('same-site')).status, 403);
    assert.equal((await manda('cross-site')).status, 403);
    assert.equal(await (await manda('same-origin')).text(), 'app');
  });

  // Com a cópia guardada, o botão voltar reabria o painel depois de sair, no Chromium e no Firefox.
  test('a página do painel não fica guardada no navegador, nem quando a resposta é 304', async () => {
    const cookie = await sessao('192.0.2.9');
    const pede = resposta => middleware.onRequest({ request: new Request(SITE + '/', { headers: { Cookie: cookie } }), env: ENV, next: async () => resposta });
    const pagina = await pede(new Response('<html>', { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate', ETag: '"1"' } }));
    assert.deepEqual([pagina.status, pagina.headers.get('Cache-Control'), pagina.headers.get('ETag'), await pagina.text()], [200, 'private, no-store', '"1"', '<html>']);
    const igual = await pede(new Response(null, { status: 304 }));
    assert.deepEqual([igual.status, igual.headers.get('Cache-Control')], [304, 'private, no-store']);
    const arquivo = await pede(new Response('{}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } }));
    assert.equal(arquivo.headers.get('Cache-Control'), 'public, max-age=60');
  });

  test('sair não manda o navegador varrer o cache: a pessoa ficava esperando', async () => {
    assert.equal((await app('/logout')).headers.get('Clear-Site-Data'), null);
  });
});

describe('/api/github: corpo e queda do GitHub', () => {
  test('sha que não é sha é recusado antes de sair daqui', async () => {
    const r = await proxy({ path: 'lucafchala/dash.lucafchala.com/contents/data.json', method: 'PUT', body: { message: 'm', content: 'eA==', sha: 'main' } });
    assert.equal(r.status, 400);
    assert.equal(calls.length, 0);
  });
  test('GitHub fora do ar vira 502 em JSON, não exceção', async () => {
    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    const r = await proxy({ path: 'lucafchala/lucafchala.com/contents/_redirects' });
    assert.equal(r.status, 502);
    assert.match(r.headers.get('Content-Type'), /json/);
  });
});
