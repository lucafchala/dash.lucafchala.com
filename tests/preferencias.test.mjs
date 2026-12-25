/* Tema e idioma valem para a rede toda. Uma página pode voltar à tela sem rodar
   nada de novo (o navegador a guarda para o botão Voltar; uma aba fica aberta) e
   mostrava a escolha antiga. Roda o trecho comum das páginas geradas, que é
   GEN_PREFS_JS, com um document de mentira. */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const ini = html.indexOf('const GEN_PREFS_JS = String.raw`') + 'const GEN_PREFS_JS = String.raw`'.length;
const PREFS = html.slice(ini, html.indexOf('`;', ini));

function pagina(potes) {
  const ouve = {};
  const junta = (tipo, f) => { (ouve[tipo] ||= []).push(f); };
  const raiz = { dataset: {}, lang: '' };
  const document = { documentElement: raiz, hidden: false, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener: junta, get cookie() { return Object.entries(potes).map(([k, v]) => `${k}=${v}`).join('; '); } };
  const depois = [];
  vm.runInNewContext(`${PREFS}\nwirePrefs({pt:{},en:{}},function(){depois.push(lang)})`, { document, depois, window: {}, navigator: { language: 'pt-BR' }, location: { hostname: 'url.lucafchala.com', protocol: 'https:' }, localStorage: { getItem: () => null }, addEventListener: junta });
  return { raiz, document, depois, dispara: (tipo, ev = {}) => (ouve[tipo] || []).forEach((f) => f(ev)), agora: () => `${raiz.dataset.theme} ${raiz.dataset.lang} ${raiz.lang}` };
}

test('páginas geradas: o botão Voltar traz a escolha feita em outro site', () => {
  const potes = { lf_theme: 'dark', lf_lang: 'pt' };
  const p = pagina(potes);
  assert.equal(p.agora(), 'dark pt pt-BR');
  Object.assign(potes, { lf_theme: 'light', lf_lang: 'en' });
  p.dispara('pageshow', { persisted: true });
  assert.equal(p.agora(), 'light en en');
  assert.deepEqual(p.depois, ['en'], 'a página redesenha o que depende do idioma');
});

test('páginas geradas: a aba deixada aberta acompanha quando reaparece', () => {
  const potes = { lf_theme: 'dark', lf_lang: 'pt' };
  const p = pagina(potes);
  Object.assign(potes, { lf_theme: 'light', lf_lang: 'en' });
  p.document.hidden = true;
  p.dispara('visibilitychange');
  assert.equal(p.agora(), 'dark pt pt-BR');
  p.document.hidden = false;
  p.dispara('visibilitychange');
  p.dispara('visibilitychange');
  assert.equal(p.agora(), 'light en en');
  Object.assign(potes, { lf_theme: 'azul', lf_lang: 'fr' });
  p.dispara('visibilitychange');
  assert.equal(p.agora(), 'light en en', 'valor estranho não muda nada');
});

test('painel: também relê os cookies quando a aba reaparece', () => {
  const i = html.indexOf("document.addEventListener('visibilitychange', () => {\n        if (document.hidden) return;");
  assert.ok(i > 0, 'o ouvinte do painel sumiu');
  const corpo = html.slice(i, html.indexOf('\n    });', i));
  assert.match(corpo, /readCookie\('lf_theme'\)/);
  assert.match(corpo, /toggleTheme\(\)/);
  assert.match(corpo, /applyLang\(l\)/);
});
