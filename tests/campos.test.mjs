/* Campo com letra menor que 16 px: o Safari do iPhone dá zoom na página inteira ao
   tocar nele, e ela não volta. Não quebra nada, só aparece no aparelho. Vale para o
   painel e para a página que ele gera em url.lucafchala.com. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('painel: no toque, todo campo tem 16 px', () => {
  const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
  assert.match(css, /@media \(pointer: coarse\) \{ input, select, textarea \{ font-size: 16px !important; \} \}/);
});

test('url: a busca da página gerada também, depois da regra que ela corrige', () => {
  const gerador = html.slice(html.indexOf('function genUrlIndex'));
  const base = gerador.search(/^#q\{[^}]*font-size:13px/m), toque = gerador.indexOf('@media(pointer:coarse){#q{font-size:16px}}');
  assert.ok(base > 0 && toque > base, `base ${base}, toque ${toque}`);
});
