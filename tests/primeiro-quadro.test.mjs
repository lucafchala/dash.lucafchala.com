/* O que as páginas geradas mostram no primeiro quadro. Nenhuma das duas regras
   quebra nada na tela de quem tem um celular bom, então ninguém percebe quando
   uma some: por isso moram aqui. Lê o texto do gerador (ver titulos.test.mjs). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('a entrada só desloca: partindo do invisível, a página fica vazia num celular lento', () => {
  const base = html.slice(html.indexOf('const GEN_BASE'));
  const rise = base.match(/@keyframes rise\{(.*)\}\n/);
  assert.ok(rise, 'o @keyframes rise de GEN_BASE mudou de forma');
  assert.match(rise[1], /translateY/);
  assert.doesNotMatch(rise[1], /opacity/);
});

test('paste: a primeira pintura espera o paste.js, e o script está no <head>', () => {
  const i = html.indexOf('    function genPasteShell(');
  const casca = html.slice(i, html.indexOf('\n    }\n', i));
  const cabeca = casca.slice(casca.indexOf('<head>'), casca.indexOf('</head>'));
  assert.match(cabeca, /<script[^>]*src="\/paste\.js"[^>]* blocking="render"/);
});
