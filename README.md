# dash.lucafchala.com

> Painel de controle pessoal do ecossistema [lucafchala.com](https://github.com/lucafchala/lucafchala.com#the-ecosystem). Gerencia os **links curtos (PURLs)** e os **pastes** e **escreve os arquivos gerados nos outros repositórios** pela API do GitHub. Design system e convenções: [README do hub](https://github.com/lucafchala/lucafchala.com#design-system).

**No ar:** [dash.lucafchala.com](https://dash.lucafchala.com) (privado, com senha) · **Stack:** HTML/CSS/JS puro + Cloudflare Pages Functions · **Build:** nenhum

---

## Visão geral

O painel é uma **single-page app** num único `index.html` (HTML, CSS e JS inline), sem framework e sem build. O GitHub é o banco de dados: o painel lê e grava arquivos nos repositórios pela Contents API, e cada commit vira um deploy no Cloudflare Pages.

Quatro Pages Functions dão a ele um backend mínimo:

| Rota | Arquivo | O que faz |
|---|---|---|
| todas | `functions/_middleware.js` | Login com senha + Cloudflare Turnstile, sessão em cookie `HttpOnly` assinado (24 h), limite de tentativas por IP (em IPv6, por /64: trocar o fim do endereço não dá tentativas novas), `/logout`, 401 em JSON para `/api/*` quando a sessão expira. A página do painel sai com `private, no-store`: com uma cópia guardada, o botão voltar a reabria depois de sair |
| `/api/github` | `functions/api/github.js` | Proxy da Contents API do GitHub com o token `GH_PAT` guardado no servidor — o token nunca chega ao navegador. Só aceita `GET`/`PUT`/`DELETE` em `repos/<repo permitido>/contents/…`, e recusa `%`, `\`, `..` e qualquer repo fora da lista |
| `/api/healthz` | `functions/api/healthz.js` | Sonda pública para o status: diz só se os segredos estão configurados (booleans) |
| `/api/clicks` | `functions/api/clicks.js` | Cliques por link curto, atrás do login (ver "Cliques nos links curtos") |

---

## Funcionalidades

### Serviços, repositórios e links

A página segue a ordem de uso: serviços, redirecionamentos, pastes e, no fim, os atalhos de repositórios e links úteis.

- **Serviços:** cards para os subdomínios de uso diário (sem `hevy` e `restricted`), com um ponto de status **ao vivo** lido de `status.lucafchala.com/api/resumo` — o retrato que a página de status já guardou, sem disparar varredura (verde / amarelo / vermelho, com texto alternativo para leitores de tela). Retrato atrasado ou indisponível → ponto neutro ("status desconhecido"), nunca verde.
- **Repositórios:** atalhos para cada repositório do ecossistema no GitHub.
- **Links úteis:** Cloudflare, GitHub, Status, tokens do GitHub.

### PURLs — links curtos

Um PURL é `lucafchala.com/<slug> → destino`. Os mesmos links funcionam em `url.lucafchala.com/<slug>`.

| Grupo | Uso |
|---|---|
| `contact` | Contato (Instagram, Signal…) |
| `events` | Galerias de eventos (fotos.lucafchala.com) |
| `video` | Projetos de vídeo |
| `tools` | Utilidades |

- **Adicionar e editar** com validação na hora:
  - slug em minúsculas, números, `.`, `_`, `-` (acentos permitidos);
  - sem duplicados;
  - sem nomes reservados que colidiriam com arquivos dos sites (`robots.txt`, `status`, `fonts`, `404`…);
  - destino `http(s)` completo;
  - linha do `_redirects` com até 1.000 caracteres (acima disso o Cloudflare Pages ignora o link sem avisar);
  - o erro aparece ao lado do campo.
- **302 ou 301 por link.** O padrão é **302**: navegadores guardam o 301 para sempre, então mudar o destino não chegaria a quem já clicou. Marque 301 só em links que nunca vão mudar.
- **Reordenar dentro do grupo** (↑/↓ no modo de edição).
- **Remover com desfazer:** a remoção mostra um aviso com "desfazer"; nada vai ao GitHub até salvar.
- **QR code** de cada link (`https://lucafchala.com/<slug>`), com download em SVG ou PNG — gerado no próprio navegador.
- **Copiar** o link curto e **abrir** o destino.
- **Exportar / importar** a lista em JSON; a importação valida cada entrada e oferece *mesclar* ou *substituir tudo*.
- **Sincronizar:** reescreve os arquivos gerados (`_redirects`, 404, índice do url) a partir dos dados salvos, útil depois de atualizar o próprio painel.

### Pastes

- Criar, editar e remover pastes. Campos: slug, subtítulo, descrição PT/EN, idioma do conteúdo, tipo, fingerprint (PGP) e conteúdo.
- **Tipos:**
  - **texto**;
  - **chave PGP**;
  - **links** — aviso + botões, para páginas como os projetos de vídeo. Blocos separados por linha em branco: um bloco cuja última linha é uma URL vira botão (as linhas acima são a legenda), um título seguido de linhas `- item` vira lista, e o primeiro bloco restante vira o aviso. A regra está em `paste.js` (repo paste) e na prévia.
- **Prévia** do conteúdo antes de salvar (com os links já clicáveis).
- Remover um paste também apaga a página `{slug}/index.html` — mas só se for uma página gerada pelo painel. Páginas feitas à mão nunca são sobrescritas nem apagadas.
- **Regenerar páginas:** reescreve todas as páginas geradas com o modelo atual.

### Interface

- PT/EN e tema claro/escuro, **compartilhados com todos os sites `*.lucafchala.com`** (cookies `lf_lang` / `lf_theme`). Quem volta a uma página sem recarregar (botão Voltar, aba deixada aberta) vê a escolha feita nesse meio-tempo em outro site: vale para o painel e para as páginas geradas.
- Busca única que filtra PURLs (slug, destino, grupo) e pastes (slug, descrição, conteúdo).
- **Atalhos:** `/` busca · `n` novo link · `⌘S`/`Ctrl+S` salva · `Esc` cancela a edição ou limpa a busca.
- **Diálogos nativos (`<dialog>`):** Esc fecha e o foco volta ao botão que abriu. Clicar fora do editor de paste **não** fecha (antes, arrastar a seleção para fora apagava o texto).
- **Avisos** numa região `aria-live` em vez de `alert()`. Com alterações por salvar, eles aparecem acima da barra de salvar, sem tapar os botões.
- **Aviso antes de sair** da página com alterações não salvas.
- **O que você está editando não some:** a linha aberta mantém o texto e o cursor quando a lista é redesenhada (cliques chegando, fim de um salvamento, ↑/↓, PT/EN). *Tentar de novo* e salvar as configurações releem do GitHub só a lista sem alterações pendentes. *Desfazer* uma remoção nunca cria um slug repetido.
- **Funciona no celular** (360 px sem rolagem lateral), com foco visível e respeito a `prefers-reduced-motion`.
- **PWA instalável.** O service worker usa rede primeiro para a página (sempre roda a versão mais nova do painel) e nunca guarda respostas de redirecionamento — o bug do `net::ERR_FAILED` depois de a sessão expirar.

---

## Como o salvamento funciona

### PURLs

1. **Carregar:** com o proxy configurado, `data.json` é lido **do GitHub** (não da versão publicada, que pode estar atrasada), e o SHA do arquivo é guardado.
2. **Somente leitura se falhar:** se a leitura falhar, o painel fica somente leitura, com um aviso. Antes, salvar depois de uma falha de carga apagava todos os links.
3. **Snapshot:** ao salvar, o painel tira um *snapshot* da lista. O que você editar durante o salvamento continua marcado como não salvo.
4. **`data.json` primeiro, com o SHA da leitura:** se outra pessoa (ou outra aba) mudou o arquivo nesse meio tempo, o GitHub responde `409` e abre um **diálogo de conflito**. Ele mostra o que mudou no GitHub e oferece *recarregar* ou *sobrescrever com as minhas*. Nada mais é gravado até resolver.
5. **Arquivos gerados:** depois, em paralelo entre repositórios e em sequência dentro de cada um:

| Repositório | Arquivos (nesta ordem) |
|---|---|
| `lucafchala.com` | `_redirects`, `404.js`, `404.html` |
| `url.lucafchala.com` | `_redirects`, `data.json`, `url.js`, `index.html`, `404.js`, `404.html` |

   - **Sem commits vazios:** cada arquivo só é gravado se o conteúdo mudou.
   - **Script antes da página:** o script vai antes do HTML que o carrega, para nenhum deploy intermediário servir uma página sem o seu script.
6. **Relatório:** se algo falhar, um diálogo lista cada arquivo (atualizado / sem mudança / falhou) com um botão para tentar de novo só os que falharam.

> Commits simultâneos no mesmo branch dão `409` no GitHub, então nunca use `Promise.all` para gravar no mesmo repositório. `runWrites()` agrupa por repositório e já cuida disso.

### Pastes

O mesmo esquema: `pastes.json` primeiro (com verificação de conflito), depois as páginas `{slug}/index.html` dos pastes novos ou alterados, a remoção das páginas de pastes apagados e o `sitemap.xml` do paste.

---

## Arquivos que o painel gera

Todos começam com a marca `generated by dash.lucafchala.com (genX)`. **Edite a função no `index.html` do painel, não o arquivo no outro repositório** — o próximo salvamento sobrescreve edições à mão.

| Função | Arquivo(s) | Destino |
|---|---|---|
| `genRedirectsFile(items)` | `_redirects` | lucafchala.com, url |
| `genDataJson(items)` | `data.json` | dash, url |
| `gen404Html()` + `gen404Js()` | `404.html`, `404.js` | lucafchala.com, url |
| `genUrlIndex(items)` + `genUrlJs()` | `index.html`, `url.js` | url |
| `genPasteShell(p)` | `{slug}/index.html` | paste |
| `genPastesJson(items)`, `genPasteSitemap(items)` | `pastes.json`, `sitemap.xml` | paste |

Regras dos geradores:

- **Determinísticos:** mesmos dados, mesmos bytes. Nada de datas ou valores aleatórios, senão todo salvamento regravaria tudo.
- **Sem `<script>` inline nem `onclick=` no HTML gerado.** Os sites de destino só aceitam scripts de `'self'`, por isso o comportamento fica em `404.js`, `url.js` e, no paste, `paste.js`.
- **O índice do url traz a lista embutida no HTML:** aparece sem JavaScript e para buscadores.
- **A grade "PÁGINAS" do índice do url** lista as páginas públicas do ecossistema (`URL_HUBS` no `index.html`, com o texto em `hub_<chave>` nas duas línguas de `URL_T`). Para pôr uma página nova: acrescente a chave nos dois lugares, regenere o hash da CSP (ver "Segurança") e aperte *sincronizar*. Só páginas públicas: o `rg` (atrás do Access) e o `treino` (pessoal) ficam de fora.
- **O nome completo fica nos títulos.** O índice do url e cada paste terminam o título com "Luca Ferriani Chala", e o rodapé dos dois liga para lucafchala.com com esse nome (`GEN_AUTHOR`): é por ele que se procura no Google. O teste `tests/titulos.test.mjs` cobra isso.
- **A página de um paste é uma casca fina:** título, descrição, Open Graph e conteúdo embutidos. A renderização (links, copiar, baixar, PT/EN) fica em `/paste.js` e `/paste.css` no repositório do paste. O `paste.js` vai no `<head>` com `blocking="render"`: a primeira pintura espera a tradução, e quem abre em inglês não vê o português antes.
- **A entrada (`rise`, em `GEN_BASE`) só desloca, sem `opacity: 0`:** partindo do invisível, um celular lento mostra a página vazia depois de ela já ter chegado.

---

## Configuração

### Segredos do Cloudflare Pages (Settings → Environment variables)

| Nome | Obrigatório | Uso |
|---|---|---|
| `DASH_PASSWORD` | sim | Senha do login; também assina o cookie de sessão |
| `TURNSTILE_SECRET_KEY` | sim | Chave secreta do Cloudflare Turnstile (a chave do site está em `_middleware.js`) |
| `GH_PAT` | recomendado | Token *fine-grained* do GitHub com **Contents: read + write** só em `lucafchala.com`, `dash.lucafchala.com`, `paste.lucafchala.com` e `url.lucafchala.com` |
| `DASH_KV` | opcional | Binding de KV para o limite de tentativas de login valer entre instâncias (sem ele, o limite é em memória e zera a cada cold start). Se o KV falhar — cota do dia ou mais de uma escrita por segundo na mesma chave —, a contagem segue em memória e o login continua funcionando |
| `GH_REPOS` | opcional | Lista (separada por vírgulas) que substitui os 4 repositórios que o proxy pode **ler**. Gravar continua valendo só nos arquivos dos 4 padrão (`WRITE_RULES` em `functions/api/github.js`): para trocar um deles por outro, mude as regras também |
| `CF_ANALYTICS_TOKEN` | opcional | Token da Cloudflare com **Zone › Analytics › Read** só na zona `lucafchala.com`, para a contagem de cliques (`/api/clicks`) |
| `CF_ZONE_ID` | opcional | Zone ID de `lucafchala.com` (Overview da zona, coluna da direita). Sem os dois, o painel diz "Cliques: não configurado" |

Se faltar `DASH_PASSWORD` ou `TURNSTILE_SECRET_KEY`, o login **falha fechado** — nunca libera o acesso.

### No navegador (`localStorage`)

| Chave | Uso |
|---|---|
| `gh_repo_home`, `gh_repo_dash`, `gh_repo_paste`, `gh_repo_url` | Repositórios de destino (Configurações, botão **GH**). Deixe o do url vazio para não sincronizá-lo |
| `gh_pat` | **Modo antigo, opcional:** só é usado se `GH_PAT` não estiver configurado no servidor. Nesse caso o campo de token aparece nas configurações; com o proxy ligado ele some e há um botão para remover um token antigo |
| `theme`, `lang` | Espelho local de `lf_theme` / `lf_lang` |

---

## Segurança

- **CSP sem `'unsafe-inline'` para scripts:** os dois scripts inline do `index.html` são liberados por hash `sha256` no `_headers`. **Ao editar qualquer script inline, regenere os hashes** — o CI falha se eles não baterem:

  ```bash
  python3 - <<'PY'
  import re, hashlib, base64
  h = lambda x: "'sha256-" + base64.b64encode(hashlib.sha256(x.encode()).digest()).decode() + "'"
  html = open('index.html', encoding='utf-8').read()
  hs = [h(m.group(2)) for m in re.finditer(r'<script\b([^>]*)>(.*?)</script>', html, re.S) if 'src=' not in m.group(1) and m.group(2).strip()]
  hd = open('_headers', encoding='utf-8').read()
  open('_headers', 'w', encoding='utf-8').write(re.sub(r"script-src 'self'( 'sha256-[^']+')*", "script-src 'self' " + ' '.join(hs), hd, count=1))
  print(hs)
  PY
  ```

- **Eventos:** sem `onclick=` — tudo passa por `data-action` e um único `addEventListener`.
- **Texto do script inline:** nunca escreva `</script>` nem `<!--` dentro dele. Nos templates, use `<\/script>` e `<\!--`.
- **Login:**
  - a página de login tem cabeçalhos próprios (CSP, `X-Frame-Options`, `frame-ancestors`), porque o `_headers` não vale para respostas de Functions;
  - a senha é comparada em tempo constante;
  - o `next=` só aceita caminhos da mesma origem.
- **Proxy:** limitado à Contents API dos repositórios permitidos (os testes cobrem o desvio com `%2e%2e`).

---

## Desenvolvimento

Não há build. Para testar localmente, sirva a pasta com qualquer servidor estático (as Functions não rodam assim; o painel entra em modo somente leitura) ou use `wrangler pages dev .`.

```bash
node --test tests/*.test.mjs   # login, proxy, cliques, links dos pastes, edição no painel e check-links (pede python3)
```

O CI (`.github/workflows/checks.yml`) verifica:

- JSON válido;
- escapadores de HTML fracos;
- `_headers` presente;
- sintaxe das Functions;
- **sintaxe do script inline** (extraído do `index.html`) e ausência de `</script`/`<!--` dentro dele;
- **hashes da CSP** batendo com os scripts inline;
- nenhum `on*=` no HTML;
- **validade do `data.json`:** slugs únicos, não reservados e válidos; destinos `http(s)`; grupos e `status` conhecidos;
- os testes de `tests/`.

Depois de mudar o painel, abra-o, confira e use **sincronizar** (PURLs) e **regenerar páginas** (pastes) para publicar a saída nova dos geradores.

---

## Cliques nos links curtos

`/api/clicks` fica atrás do login e mostra ao lado de cada slug quantas vezes ele foi aberto.

- **De onde vem o número:** a análise HTTP da própria zona. Cada clique é um pedido a `lucafchala.com/<slug>` respondido com 301/302 pelo `_redirects`. A consulta GraphQL pede a contagem de 3xx por caminho (`httpRequestsAdaptiveGroups`, host `lucafchala.com`).
- **Por que não o Web Analytics:** ele é um beacon em JS e não vê redirecionamentos.
- **O que nunca acontece:** nada muda em como os links são servidos, nada é gravado e nenhum IP é pedido.
- **Janela:** a Cloudflare não publica o limite por plano. Por isso a função pergunta primeiro ao nó `settings` (`enabled`, `notOlderThan`, `maxDuration`) e usa a maior janela permitida, até 30 dias. O painel mostra "N cliques em X dias"; conferido em 24/12/2026: a zona dá os 30 dias.
- **Precisão:** o dataset é adaptativo (amostrado), então o número é uma estimativa.
- **Custo:** uma consulta a cada 5 min por instância, no máximo.
- **Histórico:** nada é guardado; o número é sempre dos últimos 30 dias. Se um dia for preciso ver mais longe, dá para gravar um total diário no D1 do status, que já tem agendador.

## Verificação semanal dos links

`.github/workflows/links.yml` roda toda segunda (e a cada mudança em `data.json`). `scripts/check-links.py` testa cada destino.

- **Conta como quebrado:**
  - HTTP 404/410/5xx;
  - DNS, TLS, tempo esgotado ou uma resposta que não é HTTP;
  - um link do Google Drive/Docs que cai no login do Google (compartilhamento desligado — é assim que link do Drive morre calado).
- **Não conta:** 401/403/429 e códigos como o 999 do LinkedIn. Redes sociais respondem isso a qualquer robô, e arquivos do Drive restritos a um domínio respondem 401. Eles aparecem numa lista à parte.
- **A issue "Links quebrados" (label `links-quebrados`)** é aberta, atualizada e fechada sozinha. A verificação roda no runner do GitHub, nunca no painel, então não há superfície de SSRF.

## Estrutura do repositório

```
dash.lucafchala.com/
├── index.html              # toda a aplicação (HTML + CSS + JS inline, scripts liberados por hash)
├── data.json               # fonte de verdade dos PURLs
├── functions/
│   ├── _middleware.js      # login, sessão, logout, 401 para /api/*
│   └── api/
│       ├── github.js       # proxy da Contents API (GH_PAT no servidor)
│       ├── clicks.js       # cliques por link curto (GraphQL da Cloudflare)
│       └── healthz.js      # sonda de configuração
├── tests/                  # functions (login, proxy), clicks, linkify, painel (edição), check-links
├── scripts/check-links.py  # verificação semanal dos destinos (usada por .github/workflows/links.yml)
├── sw.js                   # service worker (rede primeiro para a página)
├── manifest.json, icon.svg, robots.txt, _headers
├── fonts/                  # fontes auto-hospedadas (OFL)
├── README.md               # este arquivo
└── CLAUDE.md               # notas para assistentes de IA
```

---

## Guia de design

O sistema visual canônico está no [README do hub](https://github.com/lucafchala/lucafchala.com#design-system). Resumo do que o painel usa:

- **Fontes:** Inter (a mesma do fotos.lucafchala.com) para a interface + JetBrains Mono para código e texto de paste.
- **Tokens:** `--bg #0a0a0a / #f0ece8`, `--ctrl-bg`, `--border`, `--border-strong`, `--text`, `--muted #9a948c / #5f5852` (contraste AA), `--accent #c0a060 / #8a6428`, `--accent-dim` (só bordas), `--up` / `--down` / `--degraded` para os pontos de status.
- **Layout:** `max-width: 720px`, `padding: 48px 32px 72px` (celular `28px 18px 52px`), cantos de 6–8 px, sem sombras (exceto nos avisos) e sem textura de fundo.
- **Animação:** `rise` escalonada, desligada com `prefers-reduced-motion`.
- **Componentes:**
  - `.controls` / `.ctrl-btn` (com `aria-pressed`);
  - `.rule`, `.hub` / `.hub-primary`;
  - `.item` (linha de PURL/paste em grid, que quebra em 2–3 linhas no celular);
  - `.act-btn` (`.ok` / `.del`, altura mínima de 28 px);
  - `.save-bar`, `dialog`, `.toast`, `.banner`.

### Checklist para uma página nova do ecossistema

- [ ] `<html lang="pt-BR" data-theme="dark">` e `<meta name="theme-color">`
- [ ] Tema antes da pintura: `/theme.js` síncrono no `<head>` (lê o cookie `lf_theme`) com `data-cfasync="false"`
- [ ] Fontes em `/fonts` + `@font-face`, CSP com `font-src 'self'`
- [ ] Nenhum `<script>` inline nem `on*=`; CSP `script-src 'self'`
- [ ] Barra `PT | EN · ◐` com `aria-pressed` e `aria-label`
- [ ] `:focus-visible`, `prefers-reduced-motion`, alvos de toque ≥ 24 px, link "pular para o conteúdo"
- [ ] Sem rolagem lateral em 360 px

## Aviso de lançamento de álbum (fotos) nas páginas geradas

Os geradores das páginas do **paste** e do **url** (as páginas de cada paste, o índice do url e o `404.html` dele) incluem `<script async fetchpriority="high" data-cfasync="false" src="https://fotos.lucafchala.com/destaque.js">` antes do `</body>`. O script só desenha algo quando o fotos lança um álbum com **"Destaque máximo no site"** marcado: a faixa azul "TURMA 2026 · COLÉGIO SANTA CRUZ **Entre Nós** · o álbum está no ar · Ver o álbum →". Em 21/12/2026 o destaque está ligado, com o Entre Nós; quando for desligado no painel do fotos, nada aparece.

- **O `fetchpriority="high"` fica:** com ele a faixa já está no primeiro desenho da página; sem ele, num celular lento, chega logo depois e empurra tudo 44 px para baixo.
- **A CSP de cada página gerada** fica no `_headers` do próprio site (paste e url), que libera `https://fotos.lucafchala.com` em `script-src` (o script já vem com os dados do álbum e não faz outro pedido). O `_headers` **deste** repositório só mudou porque o hash do script embutido do painel mudou junto.
- **O painel em si (esta página) não carrega o aviso, de propósito.** Ele guarda o token do GitHub, e nenhum script de outra origem roda aqui. Quem usa o painel é só o dono.
- **Para tirar o aviso:** apague a linha nos três geradores e regenere as páginas. O quadro de todos os sites está no `docs/ALBUM.md` do fotos, "Aviso nos outros sites".
