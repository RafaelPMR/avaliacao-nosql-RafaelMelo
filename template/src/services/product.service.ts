import mongoose, { FilterQuery, PipelineStage } from 'mongoose';
import { Category } from '../models/category.model';
import { Product } from '../models/product.model';
import { HttpError } from '../utils/http-error';
import { parsePagination, STABLE_SORT } from '../utils/pagination';
import { buildProductFilter as buildSafeProductFilter } from '../utils/query-builders';

// ---------------------------------------------------------------------------
// Validação de payload: somente campos previstos, com tipos verificados.
// Nenhum objeto enviado pelo cliente é repassado diretamente ao MongoDB.
// ---------------------------------------------------------------------------
const CREATE_FIELDS = ['nome', 'descricao', 'preco', 'estoque', 'ativo', 'categoriaId', 'tags'] as const;
const UPDATE_FIELDS = ['nome', 'descricao', 'preco', 'ativo', 'categoriaId', 'tags', 'estoqueDelta'] as const;

type ProductPayload = {
  nome?: string;
  descricao?: string;
  preco?: number;
  estoque?: number;
  ativo?: boolean;
  categoriaId?: string;
  tags?: string[];
};

function assertPlainObject(data: unknown): asserts data is Record<string, unknown> {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new HttpError(400, 'O corpo da requisição deve ser um objeto JSON.');
  }
}

function assertOnlyAllowedFields(data: Record<string, unknown>, allowed: readonly string[]): void {
  const invalid = Object.keys(data).filter((key) => !allowed.includes(key));
  if (invalid.length > 0) {
    throw new HttpError(400, `Campos não permitidos: ${invalid.join(', ')}.`);
  }
}

export function assertValidObjectId(id: unknown, field = 'id'): asserts id is string {
  if (typeof id !== 'string' || !mongoose.isValidObjectId(id) || !/^[a-f\d]{24}$/i.test(id)) {
    throw new HttpError(400, `${field} inválido: informe um ObjectId de 24 caracteres hexadecimais.`);
  }
}

async function assertCategoryExists(categoriaId: unknown): Promise<void> {
  assertValidObjectId(categoriaId, 'categoriaId');
  const exists = await Category.exists({ _id: categoriaId });
  if (!exists) throw new HttpError(404, 'Categoria não encontrada para o categoriaId informado.');
}

// Confere os tipos de cada campo informado e devolve somente os campos permitidos.
function sanitizeProductFields(data: Record<string, unknown>): ProductPayload {
  const out: ProductPayload = {};
  if (data.nome !== undefined) {
    if (typeof data.nome !== 'string') throw new HttpError(400, 'nome deve ser texto.');
    out.nome = data.nome;
  }
  if (data.descricao !== undefined) {
    if (typeof data.descricao !== 'string') throw new HttpError(400, 'descricao deve ser texto.');
    out.descricao = data.descricao;
  }
  if (data.preco !== undefined) {
    if (typeof data.preco !== 'number' || !Number.isFinite(data.preco)) {
      throw new HttpError(400, 'preco deve ser numérico.');
    }
    if (data.preco < 0) throw new HttpError(400, 'preco não pode ser negativo.');
    out.preco = data.preco;
  }
  if (data.estoque !== undefined) {
    if (typeof data.estoque !== 'number' || !Number.isInteger(data.estoque)) {
      throw new HttpError(400, 'estoque deve ser um número inteiro.');
    }
    if (data.estoque < 0) throw new HttpError(400, 'estoque não pode ser negativo.');
    out.estoque = data.estoque;
  }
  if (data.ativo !== undefined) {
    if (typeof data.ativo !== 'boolean') throw new HttpError(400, 'ativo deve ser true ou false.');
    out.ativo = data.ativo;
  }
  if (data.categoriaId !== undefined) {
    assertValidObjectId(data.categoriaId, 'categoriaId');
    out.categoriaId = data.categoriaId;
  }
  if (data.tags !== undefined) {
    if (!Array.isArray(data.tags) || data.tags.length > 20 || !data.tags.every((t) => typeof t === 'string')) {
      throw new HttpError(400, 'tags deve ser uma lista com até 20 textos.');
    }
    out.tags = data.tags as string[];
  }
  return out;
}

// ---------------------------------------------------------------------------
// TODO 2 – ALUNO: implementar criação e consulta por ID.
// ---------------------------------------------------------------------------
export async function createProduct(data: Record<string, unknown>) {
  assertPlainObject(data);
  assertOnlyAllowedFields(data, CREATE_FIELDS);

  const missing = ['nome', 'preco', 'estoque', 'categoriaId'].filter(
    (field) => data[field] === undefined || data[field] === null || data[field] === '',
  );
  if (missing.length > 0) {
    throw new HttpError(400, `Campos obrigatórios ausentes: ${missing.join(', ')}.`);
  }

  const payload = sanitizeProductFields(data);
  await assertCategoryExists(payload.categoriaId);

  // Product.create() executa as validações do schema (min, inteiro, tamanho, trim).
  const created = await Product.create(payload);
  return created;
}

export async function getProductById(id: string) {
  assertValidObjectId(id);
  const product = await Product.findById(id);
  if (!product) throw new HttpError(404, 'Produto não encontrado.');
  return product;
}

// ---------------------------------------------------------------------------
// TODO 3 – ALUNO: construir filtro somente com parâmetros permitidos.
// A implementação fica em utils/query-builders.ts (lista permitida + conversão de tipos).
// ---------------------------------------------------------------------------
export function buildProductFilter(query: Record<string, unknown>): FilterQuery<unknown> {
  return buildSafeProductFilter(query);
}

// ---------------------------------------------------------------------------
// TODO 4 – ALUNO: implementar update com $set e $inc (quando estoqueDelta for informado).
// ---------------------------------------------------------------------------
export async function updateProduct(id: string, data: Record<string, unknown>) {
  assertValidObjectId(id);
  assertPlainObject(data);
  assertOnlyAllowedFields(data, UPDATE_FIELDS);

  const { estoqueDelta, ...rest } = data;
  const $set = sanitizeProductFields(rest);

  if ($set.nome !== undefined && $set.nome.trim() === '') {
    throw new HttpError(400, 'nome não pode ser vazio.');
  }
  if ($set.categoriaId !== undefined) await assertCategoryExists($set.categoriaId);

  let delta: number | undefined;
  if (estoqueDelta !== undefined) {
    if (typeof estoqueDelta !== 'number' || !Number.isInteger(estoqueDelta)) {
      throw new HttpError(400, 'estoqueDelta deve ser um número inteiro (positivo ou negativo).');
    }
    delta = estoqueDelta;
  }

  const hasSet = Object.keys($set).length > 0;
  if (!hasSet && (delta === undefined || delta === 0)) {
    throw new HttpError(400, 'Nenhum campo válido para atualizar.');
  }

  // Operadores explícitos: $set para campos comuns e $inc para o estoque.
  const update: mongoose.UpdateQuery<unknown> = {};
  if (hasSet) update.$set = $set;
  if (delta !== undefined && delta !== 0) update.$inc = { estoque: delta };

  // Para baixa de estoque, a própria consulta exige saldo suficiente (estoque >= |delta|).
  // Filtro + $inc acontecem em uma única operação atômica, evitando estoque negativo
  // mesmo com requisições simultâneas.
  const filter: FilterQuery<unknown> = { _id: id };
  if (delta !== undefined && delta < 0) filter.estoque = { $gte: -delta };

  const updated = await Product.findOneAndUpdate(filter, update, {
    new: true,
    runValidators: true,
  });

  if (!updated) {
    const exists = await Product.exists({ _id: id });
    if (!exists) throw new HttpError(404, 'Produto não encontrado.');
    throw new HttpError(409, 'Estoque insuficiente: a operação deixaria o estoque negativo.');
  }
  return updated;
}

// Contrato do projeto: DELETE desativa (ativo=false) e preserva o documento para histórico.
export async function deleteProduct(id: string) {
  assertValidObjectId(id);
  const product = await Product.findByIdAndUpdate(id, { $set: { ativo: false } }, { new: true });
  if (!product) throw new HttpError(404, 'Produto não encontrado.');
  return { mensagem: 'Produto desativado (exclusão lógica).', produto: product };
}

// ---------------------------------------------------------------------------
// TODO 5 – ALUNO: implementar paginação, limit máximo 50 e ordenação estável.
// ---------------------------------------------------------------------------
export async function listProducts(query: Record<string, unknown>) {
  // Valida e monta o filtro primeiro (recusa parâmetros não permitidos).
  const filter = buildProductFilter(query);
  const { page, limit, skip } = parsePagination(query.page, query.limit);

  const [items, total] = await Promise.all([
    Product.find(filter).sort(STABLE_SORT).skip(skip).limit(limit).lean(),
    Product.countDocuments(filter),
  ]);

  return { items, page, limit, total, totalPages: Math.ceil(total / limit) };
}

// ---------------------------------------------------------------------------
// TODO 6 – ALUNO: pipeline com $match, $group, $project e $sort.
// ---------------------------------------------------------------------------
export async function stockByCategory() {
  const pipeline: PipelineStage[] = [
    // 1. Somente produtos ativos.
    { $match: { ativo: true } },
    // 2. Agrupa por categoria somando quantidade, unidades e valor (preço × estoque).
    {
      $group: {
        _id: '$categoriaId',
        quantidadeProdutos: { $sum: 1 },
        totalUnidades: { $sum: '$estoque' },
        valorTotalEstoque: { $sum: { $multiply: ['$preco', '$estoque'] } },
      },
    },
    // 3. Relaciona o grupo com a coleção de categorias.
    { $lookup: { from: 'categories', localField: '_id', foreignField: '_id', as: 'categoria' } },
    // 4. Desempacota a categoria encontrada (array de um elemento).
    { $unwind: '$categoria' },
    // 5. Seleciona e renomeia os campos do relatório.
    {
      $project: {
        _id: 0,
        categoriaId: '$_id',
        categoria: '$categoria.nome',
        quantidadeProdutos: 1,
        totalUnidades: 1,
        valorTotalEstoque: { $round: ['$valorTotalEstoque', 2] },
      },
    },
    // 6. Maior valor em estoque primeiro; nome desempata.
    { $sort: { valorTotalEstoque: -1, categoria: 1 } },
  ];

  return Product.aggregate(pipeline);
}
