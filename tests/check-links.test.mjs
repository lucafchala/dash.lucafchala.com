// Um destino que responde lixo não pode derrubar a verificação semanal inteira:
// sem relatório, o links.yml não abre nem atualiza a issue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../scripts/check-links.py', import.meta.url));
const servidor = resposta => new Promise(ok => {
  const s = createServer(c => { c.on('error', () => {}); c.once('data', () => c.end(resposta)); });
  s.listen(0, '127.0.0.1', () => ok(s));
});

test('resposta que não é HTTP vira "quebrado" no relatório, sem derrubar os outros', async () => {
  const lixo = await servidor('isto não é HTTP\r\n\r\n');
  const bom = await servidor('HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok');
  const dir = mkdtempSync(join(tmpdir(), 'links-'));
  try {
    const url = s => `http://127.0.0.1:${s.address().port}/`;
    writeFileSync(join(dir, 'data.json'), JSON.stringify({ redirects: [{ slug: 'lixo', destination: url(lixo) }, { slug: 'bom', destination: url(bom) }] }));
    const env = { ...process.env, no_proxy: '127.0.0.1', NO_PROXY: '127.0.0.1' };
    const saida = await new Promise(ok => execFile('python3', [SCRIPT, join(dir, 'data.json'), join(dir, 'r.md')], { env }, (erro, out, err) => ok({ code: erro ? erro.code : 0, out, err })));
    assert.equal(saida.code, 1, saida.err);
    assert.match(saida.out, /ok=1 broken=1 unverifiable=0/, saida.err);
    assert.match(readFileSync(join(dir, 'r.md'), 'utf8'), /`\/lixo`.*BadStatusLine/);
  } finally { lixo.close(); bom.close(); rmSync(dir, { recursive: true, force: true }); }
});
