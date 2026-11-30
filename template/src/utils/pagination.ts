import { HttpError } from './http-error';

export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 10;
// O guia da avaliação define limite máximo de 50 itens por página.
export const MAX_LIMIT = 50;

// Ordenação estável: createdAt sozinho pode empatar (ex.: documentos do insertMany do seed),
// então _id desempata e garante que nenhum item se repita ou desapareça entre páginas.
export const STABLE_SORT = { createdAt: -1, _id: -1 } as const;

export interface PaginationParams {
  page: number;
  limit: number;
  skip: number;
}

function parsePositiveInteger(value: unknown, field: string, fallback: number): number {
  if (value === undefined || value === '') return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) {
    throw new HttpError(400, `${field} deve ser um número inteiro positivo.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new HttpError(400, `${field} deve ser um número inteiro maior ou igual a 1.`);
  }
  return parsed;
}

/** Converte page/limit da query string: page mínimo 1 (padrão 1), limit padrão 10 e
 * no máximo 50 (valores maiores são reduzidos a 50), skip = (page - 1) * limit.
 *
 * Paginação por cursor (ex.: `_id < ultimoIdVisto`) é preferível em coleções grandes ou
 * com páginas muito distantes, pois skip precisa percorrer e descartar os documentos
 * anteriores, e também em feeds com inserções frequentes, onde skip/limit pode repetir
 * ou pular itens. Para esta avaliação, skip/limit é suficiente.
 */
export function parsePagination(page?: unknown, limit?: unknown): PaginationParams {
  const parsedPage = parsePositiveInteger(page, 'page', DEFAULT_PAGE);
  const parsedLimit = Math.min(parsePositiveInteger(limit, 'limit', DEFAULT_LIMIT), MAX_LIMIT);
  return { page: parsedPage, limit: parsedLimit, skip: (parsedPage - 1) * parsedLimit };
}
