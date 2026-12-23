// O que o painel não pode perder nem duplicar enquanto alguém edita. As funções
// saem do index.html (não há build) e rodam aqui com um DOM de mentira.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function pega(nome) {
  const m = new RegExp(`\\n    (?:async )?function ${nome}\\(`).exec(html);
  assert.ok(m, `função ${nome} não encontrada no index.html`);
  return html.slice(m.index, html.indexOf('\n    }\n', m.index) + 7);
}

describe('desfazer uma remoção', () => {
  function painel(items) {
    const purl = { items: structuredClone(items) };
    let desfazer;
    const deletePurl = new Function('purl', 'afterPurlChange', 'toast', 's', `let editingSlug = null;${html.includes('function restoreRemoved(') ? pega('restoreRemoved') : ''}${pega('deletePurl')}return deletePurl;`)(
      purl, () => {}, (_m, o) => { desfazer = o.onAction; }, () => ({ deleted: x => x, undo: 'desfazer' }));
    return { purl, deletePurl, desfazer: () => desfazer() };
  }
  const A = { slug: 'a', destination: 'https://a.com', group: 'tools' }, B = { slug: 'b', destination: 'https://b.com', group: 'tools' };

  test('volta para o mesmo lugar', () => {
    const p = painel([A, B]);
    p.deletePurl('a'); p.desfazer();
    assert.deepEqual(p.purl.items, [A, B]);
  });

  test('depois de "descartar", não cria um slug repetido', () => {
    const p = painel([A, B]);
    p.deletePurl('a');
    p.purl.items = [structuredClone(A), structuredClone(B)]; // discard-purls
    p.desfazer();
    assert.deepEqual(p.purl.items.map(r => r.slug), ['a', 'b']);
  });
});

describe('recarregar com alterações não salvas', () => {
  function monta({ purlSujo, pasteSujo, purlOk = true, pasteOk = true }) {
    const chamadas = [];
    const f = n => () => { chamadas.push(n); };
    const reloadAll = new Function('probeProxy', 'updateGhBtn', 'purl', 'paste', 'purlDirty', 'pasteDirty', 'loadPurls', 'loadPastes', 'afterPurlChange', 'afterPasteChange',
      `let serverGh;${pega('reloadAll')}return reloadAll;`)(async () => true, () => {}, { loaded: purlOk }, { loaded: pasteOk }, () => purlSujo, () => pasteSujo,
      f('lê purls'), f('lê pastes'), f('redesenha purls'), f('redesenha pastes'));
    return reloadAll().then(() => chamadas.sort());
  }

  test('"tentar de novo" por causa dos pastes não joga fora os links editados', async () => {
    assert.deepEqual(await monta({ purlSujo: true, pasteSujo: false, pasteOk: false }), ['lê pastes', 'redesenha purls']);
  });
  test('sem nada pendente, lê os dois do GitHub', async () => {
    assert.deepEqual(await monta({ purlSujo: false, pasteSujo: false }), ['lê pastes', 'lê purls']);
  });
});

describe('destino de link curto', () => {
  const checkDest = new Function('s', `const REDIRECT_LINE_MAX = 1000;${html.match(/\n    function redirectLine\(.*/)[0]}${pega('checkDest')}return checkDest;`)(
    () => ({ err: { dest_invalid: 'inválido', dest_long: 'longo' } }));
  const url = n => 'https://a.com/'.padEnd(n, 'x');

  test('recusa a linha que o Cloudflare ignoraria (mais de 1.000 caracteres)', () => {
    const sobra = '/abc'.length + 2 + 2 + '302'.length;
    assert.equal(checkDest(url(1000 - sobra), 'abc'), null);
    assert.equal(checkDest(url(1001 - sobra), 'abc'), 'longo');
    assert.equal(checkDest('ftp://a.com', 'abc'), 'inválido');
  });
});

describe('linha aberta para edição', () => {
  test('o texto digitado e o cursor sobrevivem a um redesenho da lista', () => {
    let campos;
    const doc = {
      activeElement: null,
      querySelector: () => ({ dataset: { slug: 'a' }, contains: e => Object.values(campos).includes(e) }),
      getElementById: id => campos[id],
    };
    const campo = (id, value) => ({ id, value, selectionStart: value.length, selectionEnd: value.length, focus() { doc.activeElement = this; }, setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; } });
    const desenha = () => { campos = Object.fromEntries([['ep-slug', 'a'], ['ep-dest', 'https://a.com'], ['ep-group', 'tools'], ['ep-status', '302']].map(([k, v]) => [k, campo(k, v)])); };
    const { readDraft, restoreDraft } = new Function('document', `const editingSlug = 'a'; const el = id => document.getElementById(id);${/\n    const EDIT_FIELDS = .*/.exec(html)[0]}${pega('readDraft')}${pega('restoreDraft')}return { readDraft, restoreDraft };`)(doc);
    desenha();
    campos['ep-dest'].value = 'https://novo.com/x';
    campos['ep-dest'].focus(); campos['ep-dest'].setSelectionRange(8, 8);
    const rascunho = readDraft();
    desenha(); // clicks chegando, fim de um salvamento, ↑/↓
    restoreDraft(rascunho);
    assert.equal(campos['ep-dest'].value, 'https://novo.com/x');
    assert.equal(doc.activeElement, campos['ep-dest']);
    assert.equal(campos['ep-dest'].selectionStart, 8);
  });
  test('renderRedirects usa o rascunho', () => {
    assert.match(pega('renderRedirects'), /const draft = readDraft\(\);\s+list\.innerHTML = html;\s+if \(editingSlug !== null\) restoreDraft\(draft\);/);
  });
});

describe('página de paste que não deu para apagar', () => {
  function painel(falha) {
    const guardado = {};
    const localStorage = { getItem: k => guardado[k] ?? null, setItem: (k, v) => { guardado[k] = v; } };
    const applyWrite = async (w, results) => { results.push({ repo: w.repo, path: w.path, state: w.del ? (falha.agora ? 'failed' : 'deleted') : 'unchanged' }); };
    return new Function('localStorage', 'applyWrite', 'diffBySlug', 'genPasteShell', 'genPasteSitemap', 'isManagedPastePage',
      `${pega('pendingPages')}${pega('runWrites')}${pega('pasteWrites')}return { runWrites, pasteWrites };`)(
      localStorage, applyWrite, (a, b) => ({ added: [], changed: [], removed: a.filter(x => !b.some(y => y.slug === x.slug)).map(x => x.slug) }), () => '', () => '', () => true);
  }
  const apaga = ws => ws.filter(w => w.del).map(w => w.path);

  test('é tentada de novo na próxima vez, até dar certo', async () => {
    const falha = { agora: true };
    const p = painel(falha);
    await p.runWrites(p.pasteWrites([{ slug: 'velho' }], [], 'r'), []);
    falha.agora = false;
    const depois = p.pasteWrites([], [], 'r', true);
    assert.deepEqual(apaga(depois), ['velho/index.html']);
    await p.runWrites(depois, []);
    assert.deepEqual(apaga(p.pasteWrites([], [], 'r', true)), []);
  });

  test('não apaga a página se o slug voltou a existir', async () => {
    const p = painel({ agora: true });
    await p.runWrites(p.pasteWrites([{ slug: 'velho' }], [], 'r'), []);
    assert.deepEqual(apaga(p.pasteWrites([], [{ slug: 'velho' }], 'r', true)), []);
  });
});
