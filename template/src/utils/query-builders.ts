import { FilterQuery } from 'mongoose';
import { HttpError } from './http-error';

/** Filtros construídos explicitamente a partir de query strings permitidas.
 * Demonstra igualdade, comparação, intervalo, regex escapada, $and/$or e $exists.
 * NUNCA use Model.find(req.query) ou Model.find(req.body), nem aceite operadores arbitrários.
 */

// Lista permitida de parâmetros de consulta. Qualquer outro (ex.: preco[$gt]=0) é recusado.
export const ALLOWED_QUERY_PARAMS = [
  'ativo',
  'estoqueMax',
  'precoMin',
  'precoMax',
  'termo',
  'modo',
  'somenteComDescricao',
  'page',
  'limit',
] as const;

export const MAX_TERMO_LENGTH = 50;

// Lê um parâmetro garantindo que seja texto simples. O parser do Express aceita
// `?x[$gt]=1` (objeto) e `?x=1&x=2` (array); ambos são recusados aqui.
function readString(query: Record<string, unknown>, key: string): string | undefined {
  const value = query[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new HttpError(400, `Parâmetro ${key} deve ser informado uma única vez, como valor simples.`);
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function readBoolean(query: Record<string, unknown>, key: string): boolean | undefined {
  const value = readString(query, key);
  if (value === undefined) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new HttpError(400, `Parâmetro ${key} deve ser true ou false.`);
}

function readNonNegativeNumber(query: Record<string, unknown>, key: string): number | undefined {
  const value = readString(query, key);
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!/^\d+(\.\d+)?$/.test(value) || !Number.isFinite(parsed)) {
    throw new HttpError(400, `Parâmetro ${key} deve ser um número maior ou igual a zero.`);
  }
  return parsed;
}

// Escapa metacaracteres para que o termo seja tratado como texto literal na regex.
export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function assertAllowedParams(query: Record<string, unknown>): void {
  const invalid = Object.keys(query).filter(
    (key) => !(ALLOWED_QUERY_PARAMS as readonly string[]).includes(key),
  );
  if (invalid.length > 0) {
    throw new HttpError(400, `Parâmetros não permitidos: ${invalid.join(', ')}.`);
  }
}

export function buildProductFilter(query: Record<string, unknown>): FilterQuery<unknown> {
  assertAllowedParams(query);
  const conditions: FilterQuery<unknown>[] = [];

  // Igualdade booleana.
  const ativo = readBoolean(query, 'ativo');
  if (ativo !== undefined) conditions.push({ ativo });

  // Comparação: estoque menor ou igual ($lte).
  const estoqueMax = readNonNegativeNumber(query, 'estoqueMax');
  if (estoqueMax !== undefined) conditions.push({ estoque: { $lte: estoqueMax } });

  // Intervalo de preço ($gte / $lte). Com os dois limites vira uma única condição de faixa.
  const precoMin = readNonNegativeNumber(query, 'precoMin');
  const precoMax = readNonNegativeNumber(query, 'precoMax');
  if (precoMin !== undefined && precoMax !== undefined && precoMin > precoMax) {
    throw new HttpError(400, 'precoMin não pode ser maior que precoMax.');
  }
  if (precoMin !== undefined || precoMax !== undefined) {
    const preco: Record<string, number> = {};
    if (precoMin !== undefined) preco.$gte = precoMin;
    if (precoMax !== undefined) preco.$lte = precoMax;
    conditions.push({ preco });
  }

  // Regex segura: tamanho limitado, metacaracteres escapados e busca sem diferenciar maiúsculas.
  const termo = readString(query, 'termo');
  if (termo !== undefined) {
    if (termo.length > MAX_TERMO_LENGTH) {
      throw new HttpError(400, `termo deve ter no máximo ${MAX_TERMO_LENGTH} caracteres.`);
    }
    const regex = new RegExp(escapeRegex(termo), 'i');
    conditions.push({ $or: [{ nome: regex }, { descricao: regex }, { tags: regex }] });
  }

  // Existência do campo descricao ($exists).
  const somenteComDescricao = readBoolean(query, 'somenteComDescricao');
  if (somenteComDescricao === true) conditions.push({ descricao: { $exists: true, $ne: '' } });
  if (somenteComDescricao === false) conditions.push({ descricao: { $exists: false } });

  // Operadores lógicos: $and por padrão; modo=ou combina as condições com $or.
  const modo = readString(query, 'modo') ?? 'e';
  if (modo !== 'e' && modo !== 'ou') {
    throw new HttpError(400, 'Parâmetro modo deve ser "e" ou "ou".');
  }

  if (conditions.length === 0) return {};
  if (conditions.length === 1) return conditions[0];
  return modo === 'ou' ? { $or: conditions } : { $and: conditions };
}
