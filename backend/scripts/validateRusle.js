#!/usr/bin/env node
// Valida o indice RUSLE por torre contra as torres vistoriadas (Fase 6,
// docs/plans/erosao-acessos-geodados.md). Torre com erosao = marcada "temErosao"
// numa vistoria ou com erosao cadastrada; sem erosao = vistoriada sem marcacao.
// So leitura: imprime AUC geral, AUC dentro do empreendimento e taxa por classe,
// para o indice e para cada fator. Rodar de novo quando entrarem vistorias.
//
// Uso (no homelab roda dentro do container da API):
//   node scripts/validateRusle.js

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const { towerEnvironmentRepository } = require('../repositories');
const { summarizeRusleValidation } = require('../utils/rusleValidation');

const fmt = (v) => (v === null ? '-' : v.toFixed(2));

async function main() {
    const resumo = summarizeRusleValidation(await towerEnvironmentRepository.listForRusleValidation());
    console.log(`${resumo.torres} torre(s) vistoriada(s) com indice RUSLE: ${resumo.comErosao} com erosao, ${resumo.torres - resumo.comErosao} sem`);
    resumo.medidas.forEach((m) => {
        console.log(`${m.nome.padEnd(26)} AUC geral ${fmt(m.aucGeral)}   dentro do empreendimento ${fmt(m.aucDentroDoEmpreendimento)} (${m.pares} pares)`);
    });
    console.log('Taxa de erosao por classe RUSLE:');
    resumo.taxaPorClasse.forEach(({ classe, comErosao: c, total, taxa }) => {
        console.log(`  ${classe.padEnd(11)} ${c}/${total}${taxa === null ? '' : ` = ${(taxa * 100).toFixed(1)}%`}`);
    });
}

main().then(() => process.exit(0)).catch((error) => {
    console.error('ERRO', error);
    process.exit(1);
});
