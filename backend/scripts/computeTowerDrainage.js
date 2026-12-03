#!/usr/bin/env node
// Drenagem por torre (Fase 3, docs/plans/erosao-acessos-geodados.md): distancia
// ao trecho de drenagem mais proximo da BHO 6 da ANA (tabela ana_drenagem), ordem
// de Strahler e area a montante dele, e densidade de drenagem num raio de 500 m.
// Grava em payload.drenagem, com o risco de solapamento de margem (utils/drainage.js).
//
// Uso (no homelab roda dentro do container da API):
//   node scripts/computeTowerDrainage.js --all            # dry-run (resumo)
//   node scripts/computeTowerDrainage.js --all --apply
//   node scripts/computeTowerDrainage.js --projects=ARAPCA --apply

const path = require('path');
// Script em lote: consultas espaciais mais longas que o limite padrao da API.
process.env.POSTGRES_STATEMENT_TIMEOUT_MS = process.env.POSTGRES_STATEMENT_TIMEOUT_MS_SCRIPTS || '120000';
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

const { projectRepository, towerEnvironmentRepository } = require('../repositories');
const { ANA_SOURCE, RAIO_DENSIDADE_M, summarizeDrainage } = require('../utils/drainage');

function argValue(name) {
    const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
    return arg ? arg.split('=').slice(1).join('=') : '';
}

async function main() {
    const apply = process.argv.includes('--apply');
    const wanted = argValue('projects').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (!process.argv.includes('--all') && wanted.length === 0) throw new Error('Informe --projects=A,B ou --all.');
    const projects = (await projectRepository.list())
        .filter((p) => process.argv.includes('--all') || wanted.includes(String(p.id).toUpperCase()));

    const out = [];
    const stats = { semDrenagem: 0, proximidade: {}, strahler: {}, solapamento: {} };
    // Um projeto por vez: a busca do vizinho mais proximo e da densidade e pesada.
    for (const project of projects) {
        const rows = await towerEnvironmentRepository.listForDrainage([project.id], RAIO_DENSIDADE_M);
        rows.forEach((row) => {
            const drenagem = summarizeDrainage(row);
            if (!drenagem) { stats.semDrenagem += 1; return; }
            stats.proximidade[drenagem.proximidade] = (stats.proximidade[drenagem.proximidade] || 0) + 1;
            stats.strahler[drenagem.strahler] = (stats.strahler[drenagem.strahler] || 0) + 1;
            const sol = drenagem.solapamento?.classe;
            if (sol) stats.solapamento[sol] = (stats.solapamento[sol] || 0) + 1;
            out.push({ projectId: row.project_id, towerNumber: row.tower_number, drenagem });
        });
    }
    console.log(`${out.length + stats.semDrenagem} torre(s); sem drenagem: ${stats.semDrenagem}`);
    console.log('proximidade:', JSON.stringify(stats.proximidade));
    console.log('Strahler da drenagem mais proxima:', JSON.stringify(stats.strahler));
    console.log('risco de solapamento de margem:', JSON.stringify(stats.solapamento));
    if (!apply) {
        console.log('dry-run: nada gravado (use --apply)');
        return;
    }
    const updated = await towerEnvironmentRepository.mergeDrainage(out, ANA_SOURCE);
    console.log(`ok: ${updated} torre(s) atualizada(s)`);
}

main().then(() => process.exit(0)).catch((error) => {
    console.error('ERRO', error);
    process.exit(1);
});
