/* Nas páginas geradas (404 dos dois sites, índice do url), o hover muda a cor,
   nunca a opacidade: com `opacity` a letra clareia junto com o fundo, e o botão
   da 404 caía para 3,5:1 no tema claro. O axe mede a página parada e não vê. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('páginas geradas: nenhum hover com opacity', () => {
  const geradores = html.slice(html.indexOf('const GEN_BASE'), html.indexOf('function genPasteShell'));
  const regras = [...geradores.matchAll(/^([^\n{}]*:hover[^\n{}]*)\{([^}]*)\}/gm)];
  assert.ok(regras.length >= 6, `só ${regras.length} regras lidas: o teste perdeu os geradores de vista`);
  for (const [, seletor, corpo] of regras) assert.doesNotMatch(corpo, /opacity/, seletor);
});
