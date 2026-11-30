# Evidências do estudante

Nome: Rafael Prado de Melo Raimundo
Turma: 3DSM — 3º semestre DSM, FATEC
Data: 30/11/2026

> **Ambiente da execução:** Windows 11 · Node.js v24.15.0 · npm 11.12.1 · MongoDB Server 8.3 local (serviço Windows, `127.0.0.1:27017`) · mongosh · MongoDB Database Tools 100.20.1.
> Banco de teste: `avaliacao_nosql_dsm` (populado com `npm run seed`: 4 categorias e 16 produtos fictícios). Banco de restauração: `avaliacao_nosql_dsm_restore`.
> Todas as requisições foram executadas de verdade contra a API em `http://localhost:3000` (`npm run dev`). A bateria tem **45 cenários (positivos e negativos), com 45 aprovados**. Cada resultado foi conferido também por contagem/consulta direta no MongoDB.
> As capturas estão em [`docs/evidencias/`](./evidencias/). Os dados brutos de cada execução (requisição, status e resposta completa) ficam em [`docs/evidencias/logs/`](./evidencias/logs/), e os scripts usados para executar e capturar ficam em [`docs/evidencias/scripts/`](./evidencias/scripts/).
> Registro criado durante os testes: produto **`Monitor 24 TESTE-AVALIACAO`** (`_id 6b0e05f93efa190b5f760370`, tag `teste-avaliacao`), na categoria Periféricos (`6b0e054809b629d806c37797`).

| Captura | Conteúdo |
|---|---|
| [01-api-health.png](./evidencias/01-api-health.png) | `npm run dev` (conexão com MongoDB + porta 3000) e `GET /api/health` |
| [01b-api-health-navegador.png](./evidencias/01b-api-health-navegador.png) | Health check aberto ao vivo no navegador (Edge) |
| [02-criacao-produto.png](./evidencias/02-criacao-produto.png) | POST válido (201) + 7 testes negativos |
| [03-consulta-produto.png](./evidencias/03-consulta-produto.png) | GET por ID (200/400/404) e listagem |
| [04-atualizacao-produto.png](./evidencias/04-atualizacao-produto.png) | PATCH com `$set`/`$inc`, estoque insuficiente (409) e validações |
| [05-exclusao-produto.png](./evidencias/05-exclusao-produto.png) | DELETE (exclusão lógica) e confirmação `ativo=false` |
| [06-filtros.png](./evidencias/06-filtros.png) | Igualdade, comparação, intervalo, regex, `$and`, `$or`, `$exists` |
| [06b-filtros-seguranca.png](./evidencias/06b-filtros-seguranca.png) | Bloqueio de operadores injetados, regex escapada, parâmetros inválidos |
| [07-paginacao.png](./evidencias/07-paginacao.png) | page/limit padrão, `limit=5`, página 2, `limit=50`, `limit=100 → 50` |
| [07b-paginacao-limit100-navegador.png](./evidencias/07b-paginacao-limit100-navegador.png) | `GET /api/products?limit=100` ao vivo no navegador |
| [08-aggregation.png](./evidencias/08-aggregation.png) | Relatório por categoria + pipeline utilizado |
| [08b-aggregation-navegador.png](./evidencias/08b-aggregation-navegador.png) | Relatório ao vivo no navegador |
| [09-explain.png](./evidencias/09-explain.png) | `explain("executionStats")` com índice × varredura completa |
| [10-backup.png](./evidencias/10-backup.png) | `mongodump` e arquivos gerados |
| [11-restauracao.png](./evidencias/11-restauracao.png) | `mongorestore` em outro banco e conferência das contagens |
| [12-resumo-testes.png](./evidencias/12-resumo-testes.png) | Tabela com os 45 cenários executados |

> As imagens 01–12 foram geradas automaticamente a partir das saídas reais registradas em `logs/` e renderizadas no Microsoft Edge headless. As imagens `*-navegador.png` são capturas do Edge acessando diretamente a API em execução.

## 1. API e CRUD

| Endpoint | Método | Cenário | HTTP obtido |
|---|---|---|---|
| `/api/health` | GET | API conectada ao MongoDB → `{"status":"ok","database":true}` | **200** |
| `/api/products` | POST | Produto válido | **201** |
| `/api/products` | POST | Preço negativo / estoque não inteiro / campos obrigatórios ausentes | 400 / 400 / 400 |
| `/api/products` | POST | `categoriaId` com formato inválido / categoria inexistente | 400 / 404 |
| `/api/products` | POST | Corpo com `$where` / JSON malformado | 400 / 400 (sem stack trace) |
| `/api/products/:id` | GET | ID existente / ID `123` / ID válido inexistente | **200** / 400 / 404 |
| `/api/products` | GET | Listagem sem filtros (`total` = 17 documentos no banco) | **200** |
| `/api/products/:id` | PATCH | `{"preco":950,"estoqueDelta":-2,"descricao":"Monitor atualizado"}` | **200** |
| `/api/products/:id` | PATCH | `{"estoqueDelta":5}` | **200** |
| `/api/products/:id` | PATCH | `{"estoqueDelta":-100}` → estoque insuficiente | 409 |
| `/api/products/:id` | PATCH | Preço negativo / `estoque` absoluto / corpo `{"$set":...}` / ID inexistente | 400 / 400 / 400 / 404 |
| `/api/products/:id` | DELETE | Desativação (`ativo=false`) / ID inválido | **200** / 400 |
| `/api/reports/stock-by-category` | GET | Relatório agregado | **200** |

- **POST:** `POST /api/products` com `nome: "  Monitor 24 TESTE-AVALIACAO  "`, `preco 899.9`, `estoque 10`, categoria Periféricos. Retornou **201** com `_id`, `createdAt` e `updatedAt`. O nome foi gravado já normalizado pelo `trim`. A categoria é conferida com `Category.exists()` antes do `Product.create()`. Ver [02](./evidencias/02-criacao-produto.png).
- **GET por ID:** **200** com o documento. `GET /api/products/123` retornou **400** (ObjectId inválido) e um ObjectId válido inexistente retornou **404**. Ver [03](./evidencias/03-consulta-produto.png).
- **PATCH:** `preco` e `descricao` foram aplicados com `$set` e `estoqueDelta` com `$inc` (estoque 10 → 8 → 13). Com `estoqueDelta: -100` a API respondeu **409** e o estoque continuou 13 no banco. Isso acontece porque a baixa usa o filtro atômico `{ _id, estoque: { $gte: 100 } }` junto do `$inc`, de modo que o estoque nunca fica negativo. Ver [04](./evidencias/04-atualizacao-produto.png).
- **DELETE:** exclusão lógica conforme o contrato do projeto. `$set: { ativo: false }` retorna **200** e o `GET` seguinte confirma `ativo: false`, com o documento preservado no banco para histórico. Ver [05](./evidencias/05-exclusao-produto.png).

## 2. Operadores

Todos os testes usaram `limit=50` para trazer todos os itens. Cada `total` foi comparado com `countDocuments()` executado diretamente no MongoDB com o filtro equivalente.

| Recurso | Requisição | Filtro MongoDB gerado | total |
|---|---|---|---|
| Igualdade | `?ativo=true` | `{ ativo: true }` | 12 |
| Comparação | `?estoqueMax=10` | `{ estoque: { $lte: 10 } }` | 9 |
| Intervalo | `?precoMin=100&precoMax=500` | `{ preco: { $gte: 100, $lte: 500 } }` | 6 |
| Regex | `?termo=usb` | `{ $or: [ {nome:/usb/i}, {descricao:/usb/i}, {tags:/usb/i} ] }` | 5 |
| Lógico E | `?ativo=true&precoMin=100` | `{ $and: [ {ativo:true}, {preco:{$gte:100}} ] }` | 9 |
| Lógico OU | `?ativo=true&precoMin=100&modo=ou` | `{ $or: [ {ativo:true}, {preco:{$gte:100}} ] }` | 16 |
| Existência | `?somenteComDescricao=true` | `{ descricao: { $exists: true, $ne: "" } }` | 17 |
| Combinação | `?ativo=true&estoqueMax=10&precoMin=1000` | `$and` com 3 condições | 3 |

- **Igualdade:** `ativo=true` retornou 12 produtos, todos com `ativo: true`.
- **Comparação/intervalo:** `estoqueMax=10` (`$lte`) retornou 9 itens e `precoMin=100&precoMax=500` (`$gte`/`$lte`) retornou 6. Com `precoMin > precoMax` a API responde 400.
- **Regex:** `termo=usb` retornou 5 itens (Pen Drive, Microfone USB, Headset USB, Webcam HD pela tag e Mouse Óptico pela descrição). A regex é segura: o termo tem no máximo 50 caracteres e os metacaracteres são escapados, por isso `termo=.*` retorna **0** itens em vez de "todos". Um termo com 51 caracteres recebe 400.
- **Operadores lógicos:** as condições são combinadas com `$and` por padrão. Com `modo=ou` passam a ser combinadas com `$or`: o mesmo par de filtros retornou 9 itens no modo E e 16 no modo OU.
- **$exists:** `somenteComDescricao=true` retornou 17 itens, todos com descrição.
- **Segurança dos filtros** ([06b](./evidencias/06b-filtros-seguranca.png)):
  - `?preco[$gt]=0` → **400** "Parâmetros não permitidos".
  - `?ativo=true&ativo=false` → **400**.
  - `?ativo=talvez` → **400**.

## 3. Paginação e aggregation

- **Parâmetros de paginação testados** ([07](./evidencias/07-paginacao.png)):

  | Requisição | page | limit | itens | total | totalPages | Observação |
  |---|---|---|---|---|---|---|
  | `GET /api/products` | 1 | 10 | 10 | 17 | 2 | padrões aplicados |
  | `?page=1&limit=5` | 1 | 5 | 5 | 17 | 4 | |
  | `?page=2&limit=5` | 2 | 5 | 5 | 17 | 4 | skip=5. Nenhum item repete a página 1 e a ordem é idêntica a `sort({createdAt:-1,_id:-1}).skip(5).limit(5)` no banco |
  | `?limit=50` | 1 | 50 | 17 | 17 | 1 | limite máximo |
  | `?limit=100` | 1 | **50** | 17 | 17 | 1 | reduzido ao máximo de 50 |
  | `?page=0` / `?limit=abc` | — | — | — | — | — | 400 |

  A ordenação estável `{ createdAt: -1, _id: -1 }` é necessária porque os 16 produtos do seed foram inseridos por `insertMany` e podem ter o mesmo `createdAt`. O `_id` desempata.

- **Resultado do relatório por categoria** (`GET /api/reports/stock-by-category`, [08](./evidencias/08-aggregation.png)). O pipeline usa `$match` (ativos) → `$group` (`$sum` e `$multiply` preço × estoque) → `$lookup` (categories) → `$unwind` → `$project` → `$sort`.

  | Categoria | Produtos ativos | Unidades | Valor total em estoque (R$) | Conferência manual |
  |---|---|---|---|---|
  | Informática | 3 | 16 | 66.500,00 | 4200×8 + 3100×5 + 5800×3 |
  | Armazenamento | 3 | 91 | 18.380,00 | 520×20 + 45×60 + 480×11 |
  | Periféricos | 3 | 62 | 14.959,00 | 65×40 + 280×12 + 899,9×10 |
  | Áudio | 3 | 46 | 6.947,50 | 190×15 + 79,9×25 + 350×6 |

  Os valores conferem com o cálculo manual feito sobre os documentos ativos. Os produtos inativos do seed (Mini PC, Webcam HD, Caixa Bluetooth e Cartão de Memória) e o produto de teste, desativado pelo DELETE, não entram no relatório.
  *Leitura de uma linha:* "Informática" tem 3 produtos ativos, que somam 16 unidades e R$ 66.500,00 em estoque.

## 4. Segurança e monitoramento

- **Como as credenciais são protegidas:**
  - A URI fica apenas no `.env`, carregada por `src/config/env.ts`. O `.env` está no `.gitignore`, o que foi confirmado com `git check-ignore -v .env`; `node_modules/`, `dist/` e `backup/` também estão ignorados.
  - O código não contém URI fixa e os logs só mostram "Conexão com MongoDB estabelecida.".
  - O `error-handler` responde apenas `{ "erro": "<mensagem>" }`: nunca envia stack trace, URI ou credenciais. Erros de validação do Mongoose, `CastError` e JSON malformado viram 400; qualquer outro erro vira 500 genérico.
- **Validações/filtros permitidos:**
  - **Payload:** existe uma lista permitida de campos (`CREATE_FIELDS`/`UPDATE_FIELDS` em `product.service.ts`), e campos desconhecidos ou com `$` recebem 400. Os tipos são conferidos (`preco` numérico ≥ 0, `estoque` inteiro ≥ 0, `ativo` booleano, `tags` como lista de textos).
  - **IDs:** todo ObjectId é validado antes de qualquer consulta.
  - **Query string** (`ALLOWED_QUERY_PARAMS` em `utils/query-builders.ts`):
    - só parâmetros previstos são aceitos e cada valor deve ser texto simples, o que bloqueia `?x[$gt]=` e parâmetros repetidos;
    - os valores são convertidos para o tipo correto;
    - a regex é escapada e limitada a 50 caracteres;
    - nunca se usa `find(req.query)`.
  - **Schema:** o Mongoose aplica `min: 0`, validação de inteiro, `trim`, tamanhos e `categoriaId` obrigatório com `ref: 'Category'`.
- **Usuário MongoDB com privilégio mínimo:** o servidor local desta máquina roda **sem autenticação** (instalação padrão; `connectionStatus` mostra `authenticatedUsers: []`). Por isso não foi possível demonstrar um usuário restrito. Para o banco do professor ou do Atlas, o recomendado é um usuário com apenas `readWrite` no banco da avaliação:
  `db.getSiblingDB("avaliacao_nosql_dsm").createUser({ user: "api_avaliacao", pwd: passwordPrompt(), roles: [{ role: "readWrite", db: "avaliacao_nosql_dsm" }] })`
  Isso deve ser feito com `security.authorization: enabled` no `mongod.cfg`. Não alterei essa configuração porque ela afeta os outros bancos da máquina.
- **Explain** ([09](./evidencias/09-explain.png)). Consulta: `db.products.find({ ativo: true, preco: { $gte: 100, $lte: 1000 } }).explain("executionStats")`.

  | Métrica | Plano escolhido (índice `ativo_1_preco_1`) | Comparação: `.hint({$natural:1})` (sem índice) |
  |---|---|---|
  | Estágio/plano | `FETCH ← IXSCAN (ativo_1_preco_1)` | `COLLSCAN` |
  | nReturned | 6 | 6 |
  | **executionTimeMillis** | 28 | 1 |
  | **totalKeysExamined** | 6 | 0 |
  | **totalDocsExamined** | 6 | 17 |

- **Explain: executionTimeMillis:** 28 ms na primeira execução (plano escolhido pelo MongoDB).
- **Explain: totalDocsExamined / totalKeysExamined:** 6 / 6, isto é, 1 chave e 1 documento examinados para cada documento retornado, o cenário ideal.
- **Interpretação:**
  - Com o índice composto `{ ativo: 1, preco: 1 }` (igualdade primeiro, intervalo depois), o MongoDB percorre só o trecho do índice entre `ativo=true` e `preco ∈ [100, 1000]` e busca apenas os 6 documentos que satisfazem o filtro.
  - Sem índice, o `COLLSCAN` lê os 17 documentos e descarta 11.
  - Com 17 documentos o tempo é desprezível nos dois casos. Os 28 ms da primeira execução refletem o custo de planejamento e cache frio, não a leitura em si, por isso o tempo não serve de comparação numa base tão pequena.
  - A métrica que importa é o trabalho: documentos examinados ÷ retornados. Em uma coleção com milhões de documentos, o `COLLSCAN` continuaria lendo tudo, enquanto o `IXSCAN` continuaria lendo só o necessário. É por isso que índices adequados às consultas frequentes reduzem tempo, I/O e uso de memória.
  - O índice `{ categoriaId: 1, ativo: 1 }`, pedido no TODO 1, atende às consultas por categoria e situação.

## 5. Backup e restauração

- **Comando de backup** (executado na pasta `template/`; a pasta `backup/` está no `.gitignore`):
  ```
  mongodump --uri="mongodb://127.0.0.1:27017/avaliacao_nosql_dsm" --out="./backup"
  ```
  Saída: `done dumping avaliacao_nosql_dsm.products (17 documents)` e `categories (4 documents)`. Foram gerados `products.bson`, `products.metadata.json`, `categories.bson`, `categories.metadata.json` e `prelude.json` em `backup/avaliacao_nosql_dsm/`. Ver [10](./evidencias/10-backup.png).
- **Comando de restauração** (em **outro** banco de teste, que não existia antes):
  ```
  mongorestore --uri="mongodb://127.0.0.1:27017/avaliacao_nosql_dsm_restore" ./backup/avaliacao_nosql_dsm
  ```
  Saída: `21 document(s) restored successfully. 0 document(s) failed to restore.` Ver [11](./evidencias/11-restauracao.png).
  *Observação:* o guia mostra o caminho `/backup/...`. O correto, relativo à pasta do projeto, é `./backup/...`. A ferramenta emite um aviso de depreciação sugerindo `--nsInclude`, mas a restauração funciona normalmente.
- **Como confirmou a restauração:**
  - Antes de restaurar, confirmei que `avaliacao_nosql_dsm_restore` não existia.
  - Depois, no mongosh:

    | Coleção | Origem | Restaurado |
    |---|---|---|
    | categories | 4 | 4 ✔ |
    | products | 17 | 17 ✔ |

  - Os índices `categoriaId_1_ativo_1` e `ativo_1_preco_1` também foram recriados.
  - O produto de teste aparece no banco restaurado com os valores finais (`preco 950`, `estoque 13`, `ativo false`).
  - Nenhum banco com dados reais foi sobrescrito.
