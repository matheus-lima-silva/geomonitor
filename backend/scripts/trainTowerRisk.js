#!/usr/bin/env node
// Treina o modelo de risco de erosao por torre (Fase 7,
// docs/plans/erosao-acessos-geodados.md) e, com --apply, grava o modelo como
// ativo e a probabilidade de todas as torres com indice RUSLE em tower_risk.
// Sem --apply so imprime a validacao (deixando um empreendimento de fora), o
// modelo escolhido e a distribuicao das classes. Rodar de novo quando entrarem
// vistorias ou quando a RUSLE de torres novas for calculada.
//
// Uso (no homelab roda dentro do container da API):
//   node scripts/trainTowerRisk.js            # so validacao
//   node scripts/trainTowerRisk.js --apply    # grava modelo e probabilidades

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const { towerRiskRepository } = require('../repositories');
const { trainTowerRisk, scoreTowers, RISK_CLASSES } = require('../utils/towerRisk');

const fmt = (v) => (v === null || v === undefined ? '-' : Number(v).toFixed(3));

async function main() {
    const apply = process.argv.includes('--apply');
    const training = await towerRiskRepository.listTrainingSet();
    const { escolhido, model, metrics } = trainTowerRisk(training);
    console.log(`Base: ${metrics.torres} torres vistoriadas com RUSLE, ${metrics.comErosao} com erosao, ${metrics.empreendimentos} empreendimentos`);
    console.log(`Validacao (${metrics.validacao}):`);
    console.log(`  rusle    AUC geral ${fmt(metrics.rusle.aucGeral)}  dentro do empreendimento ${fmt(metrics.rusle.aucDentroDoEmpreendimento)}`);
    console.log(`  completo AUC geral ${fmt(metrics.completo.aucGeral)}  dentro do empreendimento ${fmt(metrics.completo.aucDentroDoEmpreendimento)}`);
    console.log(`  bootstrap (completo - rusle, dentro): diferenca media ${fmt(metrics.bootstrapDentro.diferencaMedia)}, P(melhor) ${fmt(metrics.bootstrapDentro.probMelhor)}`);
    console.log(`Modelo escolhido: ${escolhido}`);

    const envRows = await towerRiskRepository.listEnvironmentForScoring();
    const cadastradas = await towerRiskRepository.listRegisteredErosionKeys();
    const scores = scoreTowers(model, envRows, { erosaoCadastrada: cadastradas });
    const porClasse = Object.fromEntries(RISK_CLASSES.map((c) => [c.classe, 0]));
    scores.forEach((s) => { porClasse[s.classe] += 1; });
    console.log(`Torres pontuadas: ${scores.length} de ${envRows.length} (sem RUSLE ficam de fora)`);
    console.log(`Por classe: ${Object.entries(porClasse).map(([k, v]) => `${k} ${v}`).join(', ')}`);

    if (!apply) {
        console.log('Simulacao: nada gravado (use --apply).');
        return;
    }
    const version = `${new Date().toISOString().slice(0, 10)}-${escolhido}-${metrics.torres}t`;
    const gravadas = await towerRiskRepository.saveModelAndScores({ version, escolhido, model, metrics }, scores);
    console.log(`Gravado: modelo ${version} ativo, ${gravadas} torres em tower_risk.`);
}

main().then(() => process.exit(0)).catch((error) => {
    console.error('ERRO', error);
    process.exit(1);
});
