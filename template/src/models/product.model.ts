import { Schema, model } from 'mongoose';

// TODO 1 – ALUNO: completar validações, normalização e índice(s) adequados.
// A referência para Category demonstra o relacionamento referencing:
// a categoria é compartilhada por muitos produtos e pode mudar de forma independente,
// por isso o produto guarda apenas o ObjectId (categoriaId).
// Já as tags são pequenas, pertencem ao produto e são lidas junto com ele,
// por isso ficam embutidas (embedding) como array de strings no próprio documento.
const productSchema = new Schema(
  {
    nome: {
      type: String,
      required: [true, 'nome é obrigatório.'],
      trim: true,
      minlength: [2, 'nome deve ter ao menos 2 caracteres.'],
      maxlength: [100, 'nome deve ter no máximo 100 caracteres.'],
    },
    descricao: { type: String, trim: true, maxlength: [500, 'descricao deve ter no máximo 500 caracteres.'] },
    preco: {
      type: Number,
      required: [true, 'preco é obrigatório.'],
      min: [0, 'preco não pode ser negativo.'],
    },
    estoque: {
      type: Number,
      // Sem default: com default o "required" nunca seria acionado.
      required: [true, 'estoque é obrigatório.'],
      min: [0, 'estoque não pode ser negativo.'],
      validate: { validator: Number.isInteger, message: 'estoque deve ser um número inteiro.' },
    },
    ativo: { type: Boolean, default: true },
    categoriaId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      required: [true, 'categoriaId é obrigatório.'],
    },
    tags: [{ type: String, trim: true, maxlength: [30, 'cada tag deve ter no máximo 30 caracteres.'] }],
  },
  { timestamps: true },
);

// Índice composto para consultas recorrentes por categoria e situação
// (ex.: produtos ativos de uma categoria e o $match/$group do relatório por categoria).
productSchema.index({ categoriaId: 1, ativo: 1 });
// Índice de apoio ao filtro mais usado na listagem: situação + faixa de preço
// (igualdade primeiro, intervalo depois — regra ESR). É o índice observado no explain.
productSchema.index({ ativo: 1, preco: 1 });

export const Product = model('Product', productSchema);
