#!/usr/bin/env node
// Recalcula as distancias (eixo e torre) e os flags de faixa/raio das fotos de um
// empreendimento contra a geometria atual (project_geometries). O save do
// empreendimento pela API ja faz isso quando o tracado muda; este script cobre o
// tracado refeito direto no banco (carga por SQL) e a conferencia em lote.
// Respeita manual_override e pula foto sem GPS.
//
// Uso (no homelab roda dentro do container da API):
//   node scripts/recomputePhotoDistances.js --all                 # dry-run (quantas mudariam)
//   node scripts/recomputePhotoDistances.js --projects=ADRITU,ADRITU2
//   node scripts/recomputePhotoDistances.js --projects=ADRITU --apply
//   node scripts/recomputePhotoDistances.js --projects=ADRITU --rebuild-geometry --apply
//
// --rebuild-geometry reconstroi antes a geometria materializada a partir do
// payload do empreendimento (necessario quando as torres foram trocadas por SQL).

function argValue(argv, name) {
    const arg = argv.find((a) => a.startsWith(`--${name}=`));
    return arg ? arg.split('=').slice(1).join('=') : '';
}

async function run(argv, deps, log = console.log) {
    const { projectRepository, projectGeometryRepository, reportPhotoRepository, reportDefaultsRepository } = deps;
    const apply = argv.includes('--apply');
    const rebuild = argv.includes('--rebuild-geometry');
    const all = argv.includes('--all');
    const wanted = argValue(argv, 'projects').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (!all && wanted.length === 0) throw new Error('Informe --projects=A,B ou --all.');
    if (rebuild && !apply) throw new Error('--rebuild-geometry grava no banco: use junto com --apply.');

    const ids = (await projectRepository.list())
        .map((p) => String(p.id).toUpperCase())
        .filter((id) => all || wanted.includes(id))
        .sort();
    const missing = wanted.filter((id) => !ids.includes(id));
    if (missing.length > 0) throw new Error(`Empreendimento(s) nao encontrado(s): ${missing.join(', ')}`);

    let total = 0;
    for (const id of ids) {
        if (rebuild) await projectGeometryRepository.upsertFromProject(id);
        const defaults = await reportDefaultsRepository.getByProjectId(id);
        const { updated } = await reportPhotoRepository.recomputeDistancesByProject(id, {
            faixaBufferM: defaults?.faixaBufferMetersSide,
            towerRadiusM: defaults?.baseTowerRadiusMeters,
            dryRun: !apply,
        });
        total += updated;
        if (updated > 0) log(`${id}: ${updated} foto(s) ${apply ? 'atualizada(s)' : 'mudariam'}`);
    }
    log(apply
        ? `ok: ${total} foto(s) atualizada(s) em ${ids.length} empreendimento(s)`
        : `dry-run: ${total} foto(s) mudariam em ${ids.length} empreendimento(s); rode com --apply para gravar`);
    return { total, projects: ids.length };
}

if (require.main === module) {
    /* eslint-disable global-require */
    const path = require('path');
    // Script em lote: consultas espaciais mais longas que o limite padrao da API.
    process.env.POSTGRES_STATEMENT_TIMEOUT_MS = process.env.POSTGRES_STATEMENT_TIMEOUT_MS_SCRIPTS || '120000';
    require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
    run(process.argv.slice(2), require('../repositories'))
        .then(() => process.exit(0))
        .catch((error) => { console.error('ERRO', error.message || error); process.exit(1); });
}

module.exports = { run };
