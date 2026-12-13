// GitHub Contents API proxy — the dash routes every GitHub call here and
// GH_PAT (a Pages secret) never reaches the browser. Session auth is enforced
// by the root _middleware before this runs.
//
// Only the Contents API of the ecosystem repos is reachable. The path is
// validated segment by segment and '%' is refused outright: fetch() decodes
// %2e%2e into '..' while building the URL, which would otherwise let a
// "contents/%2e%2e/%2e%2e/…" path climb out to any GitHub endpoint.

const DEFAULT_REPOS = [
  'lucafchala/lucafchala.com',
  'lucafchala/dash.lucafchala.com',
  'lucafchala/paste.lucafchala.com',
  'lucafchala/url.lucafchala.com',
];
const METHODS = new Set(['GET', 'PUT', 'DELETE']);

/* Writes (PUT/DELETE) only reach the files the dash itself generates. Reads
   stay open across the allowed repos (they are public anyway). A session —
   or a CSRF from a sibling *.lucafchala.com page — can no longer rewrite
   functions/, _headers, .github/ or anything else that would be deployed. */
const PASTE_RESERVED = new Set(['fonts', 'functions']);
const WRITE_RULES = {
  'lucafchala/lucafchala.com': p => ['_redirects', '404.js', '404.html'].includes(p),
  'lucafchala/url.lucafchala.com': p => ['_redirects', 'data.json', 'url.js', 'index.html', '404.js', '404.html'].includes(p),
  'lucafchala/dash.lucafchala.com': p => p === 'data.json',
  'lucafchala/paste.lucafchala.com': p => {
    if (p === 'pastes.json' || p === 'sitemap.xml') return true;
    const m = /^([\p{Ll}\p{Nd}][\p{Ll}\p{Nd}_.-]{0,119})\/index\.html$/u.exec(p);
    return !!m && !PASTE_RESERVED.has(m[1]);
  },
};
const BODY_KEYS = new Set(['message', 'content', 'sha']);

export function writeAllowed(path) {
  const segs = String(path).split('/');
  const repo = `${segs[0]}/${segs[1]}`;
  const rule = WRITE_RULES[repo];
  return !!rule && rule(segs.slice(3).join('/'));
}

function cleanBody(body, method) {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) return null;
  const keys = Object.keys(body);
  if (keys.some(k => !BODY_KEYS.has(k))) return null;
  if (typeof body.message !== 'string' || !body.message || body.message.length > 300) return null;
  if (method === 'PUT' && typeof body.content !== 'string') return null;
  if (method === 'DELETE' && (typeof body.sha !== 'string' || 'content' in body)) return null;
  if ('sha' in body && !/^[0-9a-f]{40}$/.test(body.sha)) return null;
  return JSON.stringify(body);
}
const SEGMENT_RE = /^[\p{L}\p{N}_.-]+$/u;

export async function onRequestGet({ env }) {
  return json({ configured: !!env.GH_PAT, repos: allowedRepos(env) });
}

export async function onRequestPost({ request, env }) {
  if (!env.GH_PAT) return json({ message: 'GH_PAT não configurado' }, 501);

  let payload;
  try { payload = await request.json(); } catch { return json({ message: 'JSON inválido' }, 400); }
  const { path, method = 'GET', body = null } = payload || {};

  const target = resolvePath(path, allowedRepos(env));
  if (!target) return json({ message: 'Caminho inválido — apenas a Contents API dos repositórios do ecossistema' }, 400);
  if (!METHODS.has(method)) return json({ message: 'Método não permitido' }, 405);

  let outBody = null;
  if (method !== 'GET') {
    if (!writeAllowed(path)) return json({ message: 'Escrita fora dos arquivos gerados pelo painel' }, 403);
    outBody = cleanBody(typeof body === 'string' ? safeParse(body) : body, method);
    if (!outBody) return json({ message: 'Corpo inválido: só message, content e sha' }, 400);
  }

  let res;
  try {
    res = await fetch(target, {
      method,
      headers: {
        'Authorization': `Bearer ${env.GH_PAT}`,
        'Accept': 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'dash.lucafchala.com',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: outBody,
    });
  } catch {
    return json({ message: 'GitHub indisponível' }, 502);
  }

  return new Response(await res.text(), {
    status: res.status,
    headers: { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' },
  });
}

function safeParse(s) { try { return JSON.parse(s); } catch { return null; } }

function allowedRepos(env) {
  const extra = String(env.GH_REPOS || '').split(',').map(s => s.trim()).filter(Boolean);
  return extra.length ? extra : DEFAULT_REPOS;
}

function resolvePath(path, repos) {
  if (typeof path !== 'string' || !path || path.length > 512) return null;
  if (/[%\\?#\s]/.test(path)) return null;
  const segs = path.split('/');
  if (segs.length < 4 || segs[2] !== 'contents') return null;
  if (!segs.every(s => s && s !== '.' && s !== '..' && SEGMENT_RE.test(s))) return null;
  const repo = `${segs[0]}/${segs[1]}`;
  if (!repos.includes(repo)) return null;
  const url = new URL(`https://api.github.com/repos/${path}`);
  const prefix = `/repos/${repo}/contents/`;
  if (url.origin !== 'https://api.github.com' || !decodeURIComponent(url.pathname).startsWith(prefix)) return null;
  return url.href;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' },
  });
}
