// Executado com: mongosh avaliacao_nosql_dsm --file explain.js
const filtro = { ativo: true, preco: { $gte: 100, $lte: 1000 } };

function stages(plan) {
  const out = [];
  let p = plan;
  while (p) {
    out.push(p.stage + (p.indexName ? ` (${p.indexName})` : ''));
    p = p.inputStage;
  }
  return out.join(' <- ');
}
function resumo(titulo, exp) {
  const s = exp.executionStats;
  print(`\n===== ${titulo} =====`);
  print(`winningPlan ............: ${stages(exp.queryPlanner.winningPlan.queryPlan ?? exp.queryPlanner.winningPlan)}`);
  print(`rejectedPlans ..........: ${exp.queryPlanner.rejectedPlans.length}`);
  print(`nReturned ..............: ${s.nReturned}`);
  print(`executionTimeMillis ....: ${s.executionTimeMillis}`);
  print(`totalKeysExamined ......: ${s.totalKeysExamined}`);
  print(`totalDocsExamined ......: ${s.totalDocsExamined}`);
}

print('> db.products.getIndexes()');
db.products.getIndexes().forEach((i) => print(`  ${i.name}: ${JSON.stringify(i.key)}`));
print(`> db.products.countDocuments() = ${db.products.countDocuments()}`);

print('\n> db.products.find({ ativo: true, preco: { $gte: 100, $lte: 1000 } }).explain("executionStats")');
const comIndice = db.products.find(filtro).explain('executionStats');
resumo('Plano escolhido pelo MongoDB (com índice ativo_1_preco_1)', comIndice);

print('\n> db.products.find({ ativo: true, preco: { $gte: 100, $lte: 1000 } }).hint({ $natural: 1 }).explain("executionStats")');
const semIndice = db.products.find(filtro).hint({ $natural: 1 }).explain('executionStats');
resumo('Comparação: varredura forçada da coleção (sem índice)', semIndice);

print('\n----- executionStats bruto (consulta original) -----');
const s = comIndice.executionStats;
printjson({
  executionSuccess: s.executionSuccess,
  nReturned: s.nReturned,
  executionTimeMillis: s.executionTimeMillis,
  totalKeysExamined: s.totalKeysExamined,
  totalDocsExamined: s.totalDocsExamined,
  executionStages: {
    stage: s.executionStages.stage,
    nReturned: s.executionStages.nReturned,
    docsExamined: s.executionStages.docsExamined,
    inputStage: s.executionStages.inputStage && {
      stage: s.executionStages.inputStage.stage,
      indexName: s.executionStages.inputStage.indexName,
      keyPattern: s.executionStages.inputStage.keyPattern,
      indexBounds: s.executionStages.inputStage.indexBounds,
      keysExamined: s.executionStages.inputStage.keysExamined,
    },
  },
});
