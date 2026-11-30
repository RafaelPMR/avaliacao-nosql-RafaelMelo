// Gera as capturas PNG a partir das SAÍDAS REAIS registradas (results.json, logs do servidor,
// mongosh e Database Tools) e também captura páginas ao vivo da API no Edge headless.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { launch } from './cdp.mjs';

const [, , S, OUTDIR] = process.argv;
const results = JSON.parse(readFileSync(`${S}/results.json`, 'utf8'));
const strip = (t) => t.replace(/\x1b\[[0-9;]*m/g, '');
const read = (f) => strip(readFileSync(`${S}/${f}`, 'utf8')).replace(/\r/g, '').trimEnd();
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmtTime = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });

function highlight(json) {
  return esc(json).replace(/("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\b\d+(?:\.\d+)?\b)/g, (m, str, colon, lit, num) => {
    if (str) return colon ? `<span class="k">${str}</span>${colon}` : `<span class="s">${str}</span>`;
    if (lit) return `<span class="b">${lit}</span>`;
    return `<span class="n">${num}</span>`;
  });
}

// Listagens: mostra os metadados completos e cada item resumido em uma linha.
function formatResponse(body) {
  if (body && Array.isArray(body.items)) {
    const meta = { ...body };
    delete meta.items;
    const lines = body.items.map((i) => '    ' + JSON.stringify({ _id: i._id, nome: i.nome, preco: i.preco, estoque: i.estoque, ativo: i.ativo }));
    const head = JSON.stringify(meta, null, 2).replace(/\n}$/, '');
    return { text: `${head},\n  "items": [   // ${body.items.length} item(ns) — campos resumidos: _id, nome, preco, estoque, ativo\n${lines.join(',\n')}\n  ]\n}`, summarized: true };
  }
  return { text: typeof body === 'string' ? body : JSON.stringify(body, null, 2), summarized: false };
}

const CSS = `
*{box-sizing:border-box} body{margin:0;background:#0f1419;color:#d6dde6;font:14px/1.45 'Segoe UI',sans-serif}
.wrap{padding:22px 26px}
h1{font-size:20px;margin:0 0 2px;color:#fff} .sub{color:#8b98a8;font-size:12.5px;margin-bottom:16px}
.card{background:#161d26;border:1px solid #263241;border-radius:8px;margin:0 0 14px;overflow:hidden}
.hd{display:flex;align-items:center;gap:10px;padding:9px 14px;background:#1b2430;border-bottom:1px solid #263241}
.m{font:700 12px Consolas,monospace;padding:3px 8px;border-radius:4px;color:#0f1419}
.GET{background:#61affe}.POST{background:#49cc90}.PATCH{background:#50e3c2}.DELETE{background:#f93e3e;color:#fff}
.path{font:13.5px Consolas,monospace;color:#fff;flex:1;word-break:break-all}
.st{font:700 12.5px Consolas,monospace;padding:3px 9px;border-radius:4px}
.s2{background:#163d2a;color:#5fe39a}.s4{background:#3d2f16;color:#f5c35b}.s5{background:#3d1616;color:#ff7b7b}
.res{font:700 11.5px 'Segoe UI';padding:3px 8px;border-radius:10px}
.ok{background:#1f6f43;color:#dfffe9}.fail{background:#8a1f1f;color:#fff}
.name{padding:7px 14px 0;color:#c4ccd6;font-weight:600}
.cols{display:flex;gap:12px;padding:8px 14px 12px}
.col{flex:1;min-width:0} .lbl{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#7d8a9b;margin:2px 0 4px}
pre{margin:0;background:#0b1015;border:1px solid #222c38;border-radius:6px;padding:9px 11px;font:12.5px/1.5 Consolas,monospace;white-space:pre-wrap;word-break:break-word;color:#d6dde6}
.k{color:#9cdcfe}.s{color:#ce9178}.n{color:#b5cea8}.b{color:#569cd6}
ul.chk{margin:6px 0 0;padding:0 0 0 2px;list-style:none;font-size:12.5px} ul.chk li{margin:2px 0}
.term{background:#0b1015;border:1px solid #263241;border-radius:8px;overflow:hidden;margin-bottom:14px}
.term .bar{background:#1b2430;padding:7px 12px;font:12px 'Segoe UI';color:#9aa7b6;display:flex;gap:6px;align-items:center}
.dot{width:11px;height:11px;border-radius:50%;display:inline-block}
.term pre{border:0;border-radius:0;padding:12px 14px;font-size:12.8px;background:#0b1015}
.hl{color:#5fe39a;font-weight:700}.cmd{color:#f5c35b}
.foot{color:#6c7a8b;font-size:11.5px;margin-top:6px}
table{border-collapse:collapse;width:100%;font-size:12.5px} th,td{border-bottom:1px solid #263241;padding:5px 8px;text-align:left} th{color:#8b98a8;font-weight:600}
td.mono{font-family:Consolas,monospace}
`;

function page(title, sub, body, fonte = 'execução real contra a API em http://localhost:3000 (MongoDB local, banco de teste avaliacao_nosql_dsm)') {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head>
<body><div class="wrap"><h1>${esc(title)}</h1><div class="sub">${sub}</div>${body}
<div class="foot">Fonte: ${fonte}. Dados brutos em docs/evidencias/logs/.</div></div></body></html>`;
}

function card(r) {
  const stClass = r.status < 300 ? 's2' : r.status < 500 ? 's4' : 's5';
  const resp = formatResponse(r.response);
  const req = r.requestBody === undefined ? '' :
    `<div class="col"><div class="lbl">Corpo da requisição</div><pre>${typeof r.requestBody === 'string' ? esc(r.requestBody) + '   ← JSON malformado proposital' : highlight(JSON.stringify(r.requestBody, null, 2))}</pre></div>`;
  const checks = [`status HTTP ${r.status} (esperado ${r.expectStatus})`, ...r.checks.map((c) => c.msg)];
  const chkHtml = `<ul class="chk">${checks.map((c, i) => `<li>${(i === 0 ? r.status === r.expectStatus : r.checks[i - 1].ok) ? '✅' : '❌'} ${esc(c)}</li>`).join('')}</ul>`;
  return `<div class="card"><div class="hd"><span class="m ${r.method}">${r.method}</span><span class="path">${esc(r.path)}</span>
<span class="st ${stClass}">HTTP ${r.status}</span><span class="res ${r.passed ? 'ok' : 'fail'}">${r.passed ? 'APROVADO' : 'REPROVADO'}</span></div>
<div class="name">${esc(r.name)} <span style="color:#6c7a8b;font-weight:400;font-size:12px">· ${fmtTime(r.at)}</span></div>
<div class="cols">${req}<div class="col"><div class="lbl">Resposta${resp.summarized ? ' (itens resumidos)' : ''}</div><pre>${highlight(resp.text).replace(/\/\/ (.*)$/m, '<span style="color:#6a9955">// $1</span>')}</pre>${chkHtml}</div></div></div>`;
}

function terminal(title, text, highlights = []) {
  let h = esc(text).replace(/^(\$ .*)$/gm, '<span class="cmd">$1</span>');
  for (const re of highlights) h = h.replace(re, (m) => `<span class="hl">${m}</span>`);
  return `<div class="term"><div class="bar"><span class="dot" style="background:#ff5f56"></span><span class="dot" style="background:#ffbd2e"></span><span class="dot" style="background:#27c93f"></span>&nbsp;${esc(title)}</div><pre>${h}</pre></div>`;
}

const by = (g) => results.filter((r) => r.group === g);
const t0 = fmtTime(results[0].at);
const pages = [];
const add = (file, title, sub, body, fonte) => pages.push({ file, html: page(title, sub, body, fonte) });

// 01 — servidor + health
const serverLines = read('server.log').split('\n').filter((l) => l.trim()).slice(0, 5).join('\n');
add('01-api-health', 'Etapa 1 — API em execução, conexão com MongoDB e health check',
  `npm run dev · Node ${process.version} · ${t0}`,
  terminal('Terminal — template> npm run dev', `$ npm run dev\n${serverLines}`, [/Conexão com MongoDB estabelecida\./, /API disponível na porta 3000\./]) + by('health').map(card).join(''));

add('02-criacao-produto', 'Etapa 3 — Criação de produto (POST /api/products)', 'Produto válido (HTTP 201) e testes negativos de validação', by('criacao').map(card).join(''));
add('03-consulta-produto', 'Etapa 3 — Consulta por ID e listagem', 'GET /api/products/:id (válido, inválido, inexistente) e GET /api/products', by('consulta').map(card).join(''));
add('04-atualizacao-produto', 'Etapa 3 — Atualização com $set e $inc (PATCH)', 'Preço/descrição via $set, estoqueDelta via $inc, bloqueio de estoque negativo', by('atualizacao').map(card).join(''));
add('05-exclusao-produto', 'Etapa 3 — Exclusão lógica (DELETE → ativo=false)', 'Documento preservado para histórico', by('exclusao').map(card).join(''));
const filtros = by('filtros');
add('06-filtros', 'Etapa 4 — Filtros e operadores MongoDB', 'Igualdade, $lte, $gte/$lte, regex, $and, $or (modo=ou), $exists — totais conferidos com contagem direta no MongoDB',
  filtros.filter((r) => r.status === 200 && !r.name.startsWith('Segurança')).map(card).join(''));
add('06b-filtros-seguranca', 'Etapa 4/7 — Segurança dos filtros', 'Operadores injetados, parâmetros repetidos, regex escapada, termo longo e valores inválidos',
  filtros.filter((r) => r.name.startsWith('Segurança') || r.name.startsWith('Validação')).map(card).join(''));
add('07-paginacao', 'Etapa 5 — Paginação (page, limit, máximo 50, ordenação estável)', 'skip = (page − 1) × limit · sort { createdAt: -1, _id: -1 }', by('paginacao').map(card).join(''));

// 08 — aggregation + pipeline
const pipeline = readFileSync(`${S}/pipeline.txt`, 'utf8');
add('08-aggregation', 'Etapa 6 — Aggregation Framework: estoque por categoria', 'GET /api/reports/stock-by-category · valores conferidos com cálculo manual (preço × estoque dos produtos ativos)',
  by('aggregation').map(card).join('') + terminal('src/services/product.service.ts — pipeline utilizado', pipeline));

add('09-explain', 'Etapa 8 — Monitoramento com explain("executionStats")', 'mongosh · banco avaliacao_nosql_dsm',
  terminal('mongosh avaliacao_nosql_dsm', read('explain.txt'), [/FETCH <- IXSCAN \(ativo_1_preco_1\)/, /totalDocsExamined ......: \d+/g, /COLLSCAN/]), 'saída real do mongosh / MongoDB Database Tools no servidor MongoDB local (127.0.0.1:27017)');
add('10-backup', 'Etapa 9 — Backup com mongodump', 'MongoDB Database Tools · banco de teste avaliacao_nosql_dsm',
  terminal('Terminal — template>', read('backup.txt'), [/done dumping .*$/gm]), 'saída real do mongosh / MongoDB Database Tools no servidor MongoDB local (127.0.0.1:27017)');
add('11-restauracao', 'Etapa 9 — Restauração com mongorestore em outro banco de teste', 'Destino: avaliacao_nosql_dsm_restore (banco novo, criado pela restauração)',
  terminal('Terminal — template>', read('restore.txt'), [/21 document\(s\) restored successfully\. 0 document\(s\) failed to restore\./, / OK$/gm]), 'saída real do mongosh / MongoDB Database Tools no servidor MongoDB local (127.0.0.1:27017)');

// 12 — resumo
const rows = results.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.group)}</td><td>${esc(r.name)}</td><td class="mono">${r.method} ${esc(r.path.length > 70 ? r.path.slice(0, 67) + '...' : r.path)}</td><td class="mono">${r.status}</td><td>${r.passed ? '✅ Aprovado' : '❌ Reprovado'}</td></tr>`).join('');
const passed = results.filter((r) => r.passed).length;
add('12-resumo-testes', `Resumo da bateria de testes — ${passed}/${results.length} aprovados`, `Executada em ${t0} · inclui testes positivos e negativos`,
  `<div class="card" style="padding:8px 12px"><table><tr><th>#</th><th>Grupo</th><th>Cenário</th><th>Requisição</th><th>HTTP</th><th>Resultado</th></tr>${rows}</table></div>`);

mkdirSync(`${S}/html`, { recursive: true });
mkdirSync(OUTDIR, { recursive: true });
const browser = await launch(`${S}/edge-profile`);
try {
  for (const p of pages) {
    const f = `${S}/html/${p.file}.html`;
    writeFileSync(f, p.html);
    const dim = await browser.screenshot(pathToFileURL(f).href, `${OUTDIR}/${p.file}.png`);
    console.log(`${p.file}.png  ${dim.width}x${dim.height}`);
  }
  // Capturas ao vivo: o próprio navegador acessando a API em execução.
  for (const [file, url] of [
    ['01b-api-health-navegador', 'http://localhost:3000/api/health'],
    ['08b-aggregation-navegador', 'http://localhost:3000/api/reports/stock-by-category'],
    ['07b-paginacao-limit100-navegador', 'http://localhost:3000/api/products?limit=100'],
  ]) {
    const prepare = `(() => {         const b = document.createElement('div');
        b.textContent = 'Microsoft Edge (headless) · GET ${url} · capturado em ' + new Date().toLocaleString('pt-BR');
        b.style.cssText = 'font:13px Segoe UI,sans-serif;background:#1b2430;color:#9fd3ff;padding:8px 10px;margin-top:30px;border-bottom:2px solid #61affe';
        document.body.prepend(b); })()`;
    const dim = await browser.screenshot(url, `${OUTDIR}/${file}.png`, 900, prepare);
    console.log(`${file}.png  ${dim.width}x${dim.height} (ao vivo: ${url})`);
  }
} finally {
  await browser.close();
}
