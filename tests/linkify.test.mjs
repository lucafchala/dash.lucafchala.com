// A prévia do editor de paste (index.html) tem de linkar igual ao paste.js
// publicado (dash#35): texto cru → pedaços escapados + âncoras, e-mail vira mailto:.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const pega = (src, ini, fim) => { const a = src.indexOf(ini); const b = src.indexOf(fim, a); return src.slice(a, b + fim.length); };
const umaLinha = (src, ini) => { const a = src.indexOf(ini); return src.slice(a, src.indexOf('\n', a)); };
const escDash = umaLinha(html, 'function esc(');
const prevDash = pega(html, 'const LINK_RE', '\n        return out + esc(text.slice(last));\n    }');
const linkifyDash = new Function(`${escDash}\n${prevDash}\nreturn linkify;`)();

const ENTRADAS = [
  'veja "https://lucafchala.com/x" aqui',
  'entre <https://exemplo.com/a?b=1&c=2>.',
  'escreva para luca@lucafchala.com, por favor',
  'fim de frase https://a.com/b).',
  '<script>alert(1)</script> https://x.com',
  'sem link nenhum & < >',
  'https://pt.wikipedia.org/wiki/Nirvana_(banda) e (veja https://pt.wikipedia.org/wiki/Nirvana_(banda)).',
];

test('a prévia escapa e liga URL e e-mail como o paste.js', () => {
  const r = ENTRADAS.map(linkifyDash);
  assert.match(r[0], /&quot;<a href="https:\/\/lucafchala\.com\/x"/);
  assert.match(r[1], /&lt;<a href="https:\/\/exemplo\.com\/a\?b=1&amp;c=2"[^>]*>[^<]*<\/a>&gt;\./);
  assert.match(r[2], /<a href="mailto:luca@lucafchala\.com">/);
  assert.match(r[3], /<a href="https:\/\/a\.com\/b"[^>]*>https:\/\/a\.com\/b<\/a>\)\./);
  assert.doesNotMatch(r[4], /<script>/);
  assert.equal(r[5], 'sem link nenhum &amp; &lt; &gt;');
  assert.deepEqual([...r[6].matchAll(/href="([^"]+)"/g)].map(m => m[1]), Array(2).fill('https://pt.wikipedia.org/wiki/Nirvana_(banda)'));
  assert.ok(r[6].endsWith('</a>).'));
});

const pasteJs = new URL('../../paste.lucafchala.com/paste.js', import.meta.url);
test('mesma saída do paste.js (quando o repo irmão está ao lado)', { skip: !existsSync(pasteJs) }, () => {
  const p = readFileSync(pasteJs, 'utf8');
  const escP = umaLinha(p, 'function esc(');
  const linkP = pega(p, 'var LINK_RE', '\n        return out + esc(text.slice(last));\n    }');
  const linkifyPaste = new Function(`${escP}\n${linkP}\nreturn linkify;`)();
  for (const e of ENTRADAS) assert.equal(linkifyDash(e), linkifyPaste(e), e);
});
