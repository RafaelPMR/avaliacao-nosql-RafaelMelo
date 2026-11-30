import { ErrorRequestHandler } from 'express';
import mongoose from 'mongoose';
import { HttpError } from '../utils/http-error';

// Não envia stack trace, URI, credenciais ou detalhes internos ao consumidor da API.
// O Express só reconhece o middleware de erro com 4 parâmetros, por isso _next permanece.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  let status = 500;
  let message = 'Erro interno do servidor.';

  if (err instanceof HttpError) {
    status = err.statusCode;
    message = err.message;
  } else if (err instanceof mongoose.Error.ValidationError) {
    // Regras do schema (min, inteiro, tamanho...): devolve só as mensagens de validação.
    status = 400;
    message = Object.values(err.errors).map((e) => e.message).join(' ');
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400;
    message = `Valor inválido para o campo ${err.path}.`;
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    message = 'JSON malformado no corpo da requisição.';
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    message = 'Corpo da requisição excede o tamanho permitido.';
  }

  if (status === 500) console.error('Falha interna ao processar requisição.');
  res.status(status).json({ erro: message });
};
