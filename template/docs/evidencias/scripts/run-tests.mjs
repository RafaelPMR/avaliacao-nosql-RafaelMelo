// Executa os cenários HTTP reais contra a API em execução e confere os resultados
// de forma independente no MongoDB (driver nativo). Gera results.json.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const TEMPLATE = process.argv[2];
const OUT = process.argv[3];
const require = createRequire(TEMPLATE + '/package.json');
const { MongoClient } = require('mongodb');

const BASE = 'http://localhost:3000';
const client = new MongoClient('mongodb://127.0.0.1:27017');
await client.connect();
const db = client.db('avaliacao_nosql_dsm');
const products = db.collection('products');

const results = [];
let currentGroup = '';
const group = (g) => (currentGroup = g);

async function call(name, method, path, body, expectStatus, checks = () => []) {
  const started = new Date();
  const res = await fetch(BASE + path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  const failures = [];
  if (res.status !== expectStatus) failures.push(`status esperado ${expectStatus}, obtido ${res.status}`);
  let extra = [];
  try { extra = (await checks(json)) ?? []; } catch (e) { extra = [`erro na verificação: ${e.message}`]; }
  for (const c of extra) if (!c.ok) failures.push(c.msg);
  const r = {
    group: currentGroup, name, method, path,
    requestBody: body, status: res.status, expectStatus,
    response: json, checks: extra.map((c) => ({ ok: c.ok, msg: c.msg })),
    passed: failures.length === 0, failures, at: started.toISOString(),
  };
  results.push(r);
  console.log(`${r.passed ? 'PASS' : 'FAIL'} [${res.status}] ${method} ${path} — ${name}${failures.length ? ' :: ' + failures.join('; ') : ''}`);
  return json;
}
const chk = (ok, msg) => ({ ok: !!ok, msg });

// Contagem independente direto no MongoDB para comparar com a API.
const countDb = (f) => products.countDocuments(f);

// ---------------- 1. Health ----------------
group('health');
await call('Health check', 'GET', '/api/health', undefined, 200, (b) => [
  chk(b.status === 'ok' && b.database === true, 'status ok e database true'),
]);

// Categoria existente obtida pela própria API (produto do seed "Monitor 24" está em Periféricos).
const lookup = await fetch(BASE + '/api/products?termo=Mouse&limit=1').then((r) => r.json());
const categoriaId = lookup.items[0].categoriaId;
const catDoc = await db.collection('categories').findOne({ _id: lookup.items[0].categoriaId ? new (require('mongodb').ObjectId)(categoriaId) : null });

// ---------------- 2. Criação ----------------
group('criacao');
const novo = {
  nome: '  Monitor 24 TESTE-AVALIACAO  ',
  descricao: 'Monitor Full HD (registro de teste da avaliação)',
  preco: 899.9,
  estoque: 10,
  ativo: true,
  categoriaId,
  tags: ['monitor', 'fullhd', 'teste-avaliacao'],
};
const created = await call('POST produto válido', 'POST', '/api/products', novo, 201, (b) => [
  chk(b._id && b.createdAt && b.updatedAt, 'retorna _id e timestamps'),
  chk(b.nome === 'Monitor 24 TESTE-AVALIACAO', 'nome normalizado com trim'),
  chk(String(b.categoriaId) === String(categoriaId), `categoriaId = categoria existente (${catDoc?.nome})`),
]);
const id = created._id;
await call('POST preço negativo', 'POST', '/api/products', { ...novo, preco: -1 }, 400);
await call('POST estoque não inteiro', 'POST', '/api/products', { ...novo, estoque: 2.5 }, 400);
await call('POST sem campos obrigatórios', 'POST', '/api/products', { descricao: 'sem nome' }, 400);
await call('POST categoriaId com formato inválido', 'POST', '/api/products', { ...novo, categoriaId: 'abc123' }, 400);
await call('POST categoria inexistente', 'POST', '/api/products', { ...novo, categoriaId: '000000000000000000000000' }, 404);
await call('POST com operador MongoDB no corpo', 'POST', '/api/products', { ...novo, $where: 'sleep(1000)' }, 400);
await call('POST com JSON malformado', 'POST', '/api/products', '{"nome": "x",', 400, (b) => [
  chk(typeof b.erro === 'string' && !/stack|at \w+ \(/.test(JSON.stringify(b)), 'sem stack trace na resposta'),
]);

// ---------------- 3. Consulta ----------------
group('consulta');
await call('GET por ID existente', 'GET', `/api/products/${id}`, undefined, 200, (b) => [chk(b._id === id, 'mesmo _id')]);
await call('GET por ID inválido', 'GET', '/api/products/123', undefined, 400);
await call('GET por ID inexistente', 'GET', '/api/products/64b7f0c2a1b2c3d4e5f60718', undefined, 404);
await call('GET listagem (sem filtros)', 'GET', '/api/products', undefined, 200, async (b) => [
  chk(b.total === (await countDb({})), `total = ${await countDb({})} documentos no banco`),
]);

// ---------------- 4. Atualização ----------------
group('atualizacao');
await call('PATCH preço ($set) + estoqueDelta -2 ($inc) + descrição', 'PATCH', `/api/products/${id}`,
  { preco: 950, estoqueDelta: -2, descricao: 'Monitor atualizado' }, 200, (b) => [
    chk(b.preco === 950, 'preco = 950'),
    chk(b.estoque === 8, 'estoque 10 → 8'),
    chk(b.descricao === 'Monitor atualizado', 'descricao atualizada'),
  ]);
await call('PATCH estoqueDelta +5 ($inc positivo)', 'PATCH', `/api/products/${id}`, { estoqueDelta: 5 }, 200, (b) => [
  chk(b.estoque === 13, 'estoque 8 → 13'),
]);
await call('PATCH estoque insuficiente (estoqueDelta -100)', 'PATCH', `/api/products/${id}`, { estoqueDelta: -100 }, 409, async () => {
  const doc = await products.findOne({ nome: 'Monitor 24 TESTE-AVALIACAO' });
  return [chk(doc.estoque === 13, 'estoque permaneceu 13 no banco (não ficou negativo)')];
});
await call('PATCH preço negativo', 'PATCH', `/api/products/${id}`, { preco: -10 }, 400);
await call('PATCH campo não permitido (estoque absoluto)', 'PATCH', `/api/products/${id}`, { estoque: 999 }, 400);
await call('PATCH operador injetado ($set no corpo)', 'PATCH', `/api/products/${id}`, { $set: { preco: 0 } }, 400);
await call('PATCH ID inexistente', 'PATCH', '/api/products/64b7f0c2a1b2c3d4e5f60718', { preco: 1 }, 404);

// ---------------- 5. Exclusão lógica ----------------
group('exclusao');
await call('DELETE (desativação)', 'DELETE', `/api/products/${id}`, undefined, 200, (b) => [
  chk(b.produto?.ativo === false, 'ativo=false'),
]);
await call('GET após DELETE confirma ativo=false', 'GET', `/api/products/${id}`, undefined, 200, async (b) => {
  const doc = await products.findOne({ _id: new (require('mongodb').ObjectId)(id) });
  return [chk(b.ativo === false, 'API: ativo=false'), chk(doc && doc.ativo === false, 'documento preservado no banco com ativo=false')];
});
await call('DELETE ID inválido', 'DELETE', '/api/products/xyz', undefined, 400);

// ---------------- 6. Filtros ----------------
group('filtros');
const all = (pred, label) => (b) => [chk(b.items.length === b.total, 'todos os itens retornados (limit=50)'), chk(b.items.every(pred), label)];
async function filterTest(name, qs, mongoFilter, pred, label) {
  const expected = await countDb(mongoFilter);
  await call(name, 'GET', `/api/products?${qs}&limit=50`, undefined, 200, async (b) => [
    ...all(pred, label)(b),
    chk(b.total === expected, `total ${b.total} = contagem direta no MongoDB (${expected})`),
  ]);
}
await filterTest('Igualdade: ativo=true', 'ativo=true', { ativo: true }, (p) => p.ativo === true, 'todos ativo=true');
await filterTest('Comparação: estoqueMax=10 ($lte)', 'estoqueMax=10', { estoque: { $lte: 10 } }, (p) => p.estoque <= 10, 'todos estoque <= 10');
await filterTest('Intervalo: precoMin=100&precoMax=500', 'precoMin=100&precoMax=500', { preco: { $gte: 100, $lte: 500 } }, (p) => p.preco >= 100 && p.preco <= 500, 'todos 100 <= preco <= 500');
const reUsb = /usb/i;
await filterTest('Regex: termo=usb', 'termo=usb', { $or: [{ nome: reUsb }, { descricao: reUsb }, { tags: reUsb }] },
  (p) => reUsb.test(p.nome) || reUsb.test(p.descricao ?? '') || (p.tags ?? []).some((t) => reUsb.test(t)), 'todos contêm "usb" em nome/descricao/tags');
await filterTest('Lógico AND: ativo=true&precoMin=100', 'ativo=true&precoMin=100', { $and: [{ ativo: true }, { preco: { $gte: 100 } }] },
  (p) => p.ativo === true && p.preco >= 100, 'todos ativo=true E preco >= 100');
await filterTest('Lógico OR: ativo=true&precoMin=100&modo=ou', 'ativo=true&precoMin=100&modo=ou', { $or: [{ ativo: true }, { preco: { $gte: 100 } }] },
  (p) => p.ativo === true || p.preco >= 100, 'todos ativo=true OU preco >= 100');
await filterTest('Existência: somenteComDescricao=true ($exists)', 'somenteComDescricao=true', { descricao: { $exists: true, $ne: '' } },
  (p) => typeof p.descricao === 'string' && p.descricao.length > 0, 'todos possuem descricao');
await filterTest('Combinação AND com 3 filtros: ativo=true&estoqueMax=10&precoMin=1000', 'ativo=true&estoqueMax=10&precoMin=1000',
  { ativo: true, estoque: { $lte: 10 }, preco: { $gte: 1000 } }, (p) => p.ativo && p.estoque <= 10 && p.preco >= 1000, 'todas as condições');
await call('Segurança: operador injetado na query (preco[$gt]=0)', 'GET', '/api/products?preco[$gt]=0', undefined, 400);
await call('Segurança: parâmetro repetido (ativo=true&ativo=false)', 'GET', '/api/products?ativo=true&ativo=false', undefined, 400);
await call('Segurança: regex escapada (termo=.*)', 'GET', '/api/products?termo=.*', undefined, 200, (b) => [
  chk(b.total === 0, '".*" tratado como texto literal (0 resultados, não "todos")'),
]);
await call('Segurança: termo acima de 50 caracteres', 'GET', `/api/products?termo=${'a'.repeat(51)}`, undefined, 400);
await call('Validação: ativo=talvez', 'GET', '/api/products?ativo=talvez', undefined, 400);
await call('Validação: precoMin > precoMax', 'GET', '/api/products?precoMin=500&precoMax=100', undefined, 400);

// ---------------- 7. Paginação ----------------
group('paginacao');
const total = await countDb({});
await call('Paginação padrão (sem page/limit)', 'GET', '/api/products', undefined, 200, (b) => [
  chk(b.page === 1 && b.limit === 10, 'page=1 e limit=10 por padrão'),
  chk(b.items.length === Math.min(10, total), `${Math.min(10, total)} itens`),
  chk(b.totalPages === Math.ceil(total / 10), `totalPages = ceil(${total}/10)`),
  chk(['items', 'page', 'limit', 'total', 'totalPages'].every((k) => k in b), 'contém items, page, limit, total, totalPages'),
]);
const p1 = await call('page=1&limit=5', 'GET', '/api/products?page=1&limit=5', undefined, 200, (b) => [
  chk(b.items.length === 5 && b.totalPages === Math.ceil(total / 5), `5 itens, totalPages=${Math.ceil(total / 5)}`),
]);
await call('page=2&limit=5 (skip=5, sem repetir itens da página 1)', 'GET', '/api/products?page=2&limit=5', undefined, 200, async (b) => {
  const ids1 = new Set(p1.items.map((i) => i._id));
  const sorted = await products.find({}).sort({ createdAt: -1, _id: -1 }).skip(5).limit(5).toArray();
  return [
    chk(b.items.every((i) => !ids1.has(i._id)), 'nenhum item repetido da página 1'),
    chk(JSON.stringify(b.items.map((i) => i._id)) === JSON.stringify(sorted.map((d) => String(d._id))), 'mesma ordem de sort({createdAt:-1,_id:-1}).skip(5).limit(5) no banco'),
  ];
});
await call('Limite máximo: limit=50', 'GET', '/api/products?limit=50', undefined, 200, (b) => [chk(b.limit === 50, 'limit=50')]);
await call('limit=100 é reduzido para 50', 'GET', '/api/products?limit=100', undefined, 200, (b) => [
  chk(b.limit === 50, 'limit retornado = 50'),
  chk(b.items.length <= 50, 'no máximo 50 itens'),
]);
await call('page=0 inválido', 'GET', '/api/products?page=0', undefined, 400);
await call('limit=abc inválido', 'GET', '/api/products?limit=abc', undefined, 400);

// ---------------- 8. Aggregation ----------------
group('aggregation');
await call('Relatório stock-by-category', 'GET', '/api/reports/stock-by-category', undefined, 200, async (b) => {
  // Cálculo manual independente em JavaScript a partir dos documentos ativos.
  const cats = await db.collection('categories').find().toArray();
  const ativos = await products.find({ ativo: true }).toArray();
  const checks = [];
  for (const row of b) {
    const ps = ativos.filter((p) => String(p.categoriaId) === String(row.categoriaId));
    const valor = Math.round(ps.reduce((s, p) => s + p.preco * p.estoque, 0) * 100) / 100;
    const unidades = ps.reduce((s, p) => s + p.estoque, 0);
    const nome = cats.find((c) => String(c._id) === String(row.categoriaId))?.nome;
    checks.push(chk(row.categoria === nome && row.quantidadeProdutos === ps.length && row.totalUnidades === unidades && row.valorTotalEstoque === valor,
      `${row.categoria}: ${ps.length} produtos, ${unidades} unidades, R$ ${valor} (conferido manualmente)`));
  }
  checks.push(chk(b.every((r, i) => i === 0 || b[i - 1].valorTotalEstoque >= r.valorTotalEstoque), 'ordenado por valorTotalEstoque desc'));
  return checks;
});

await client.close();
writeFileSync(OUT, JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.passed);
console.log(`\n${results.length - failed.length}/${results.length} cenários aprovados.`);
process.exit(failed.length ? 1 : 0);
