/* As páginas geradas levam o nome completo de quem procuram. Perder o nome num
   título não quebra nada na tela, só tira a página da busca, e ninguém percebe:
   por isso a regra mora aqui. Lê o texto do gerador em vez de rodá-lo, porque
   ele vive dentro do script inline do index.html. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const corpo = (nome) => {
  const i = html.indexOf(`    function ${nome}(`);
  assert.ok(i > 0, `gerador ${nome} não encontrado`);
  return html.slice(i, html.indexOf('\n    }\n', i));
};

test('índice do url: nome no título e no og:title', () => {
  const g = corpo('genUrlIndex');
  assert.match(g, /<title>[^<]*Luca Ferriani Chala<\/title>/);
  assert.match(g, /<meta property="og:title" content="[^"]*Luca Ferriani Chala">/);
});

test('as duas páginas ligam de volta para lucafchala.com com o nome completo', () => {
  const linha = html.match(/const GEN_AUTHOR = '([^']*)';/);
  assert.ok(linha, 'GEN_AUTHOR sumiu');
  assert.match(linha[1], /<a href="https:\/\/lucafchala\.com\/" rel="author">Luca Ferriani Chala<\/a>/);
  assert.match(linha[1], /href="https:\/\/lucafchala\.com\/privacidade\/"/);
  for (const nome of ['genUrlIndex', 'genPasteShell']) assert.ok(corpo(nome).includes('${GEN_AUTHOR}'), nome);
});

test('índice do url: o texto que o status procura continua na página', () => {
  assert.match(corpo('genUrlIndex'), /url\.lucafchala\.com/);
});

test('paste: o título termina com o nome, com ou sem o campo "title"', () => {
  const g = corpo('genPasteShell');
  const m = g.match(/const title = (`[^`]*`);/);
  assert.ok(m, 'a linha do título mudou de forma');
  const titulo = (p, slug) => new Function('p', 'slug', `return ${m[1]}`)(p, slug);
  assert.equal(titulo({ title: 'Camera gear' }, 'camera-gear'), 'Camera gear · Luca Ferriani Chala');
  assert.equal(titulo({}, 'camera-gear'), 'camera-gear · Luca Ferriani Chala');
});

test('as páginas geradas levam o cartão com imagem que o link mostra no WhatsApp', () => {
  const cartao = html.match(/const GEN_CARD = '([^']*)';/);
  assert.ok(cartao, 'GEN_CARD sumiu');
  assert.match(cartao[1], /<meta property="og:image" content="https:\/\/lucafchala\.com\/og\.png\?v=\d+">/);
  for (const nome of ['genUrlIndex', 'genPasteShell']) {
    assert.ok(corpo(nome).includes('${GEN_CARD}'), nome);
    assert.doesNotMatch(corpo(nome), /og:image|twitter:card/, `${nome}: o cartão mora em GEN_CARD`);
  }
});

test('privacidade é endereço reservado: um link curto com esse nome taparia a página', () => {
  const lista = html.slice(html.indexOf('const RESERVED_PURL'), html.indexOf('const RESERVED_PASTE'));
  assert.match(lista, /'privacidade'/);
});
