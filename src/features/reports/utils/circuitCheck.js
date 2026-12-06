// Aviso de circuito vizinho (fase C dos circuitos): textos e indice a partir da
// resposta de GET /report-workspaces/:id/photos/circuit-check. Funcoes puras.

function meters(value) {
  // Number(null) e 0: distancia ausente nao pode virar "0 m".
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return n >= 1000 ? `${(n / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(n)} m`;
}

function projectLabel(project = {}) {
  const id = String(project.projectId || '').trim();
  const nome = String(project.nome || '').trim();
  return nome && nome !== id ? `${id} (${nome})` : id;
}

/** Map photoId -> item da verificacao (para a foto aberta no lightbox). */
export function indexCircuitCheckByPhoto(check) {
  const map = new Map();
  (check?.photos || []).forEach((item) => {
    if (item?.photoId) map.set(item.photoId, item);
  });
  return map;
}

/** Linha por empreendimento vizinho: "12 fotos perto das torres 207, 210 de ADRITU2 (nome)". */
export function describeCircuitCheckProjects(check, maxTowers = 8) {
  return (check?.projects || []).map((project) => {
    const torres = Array.isArray(project.torres) ? project.torres : [];
    const shown = torres.slice(0, maxTowers).join(', ');
    const extra = torres.length > maxTowers ? ` e mais ${torres.length - maxTowers}` : '';
    const fotos = Number(project.fotos) || 0;
    const torresTexto = torres.length === 0
      ? 'de torres'
      : `${torres.length === 1 ? 'da torre' : 'das torres'} ${shown}${extra}`;
    return {
      projectId: project.projectId,
      text: `${fotos} foto${fotos === 1 ? '' : 's'} perto ${torresTexto} de ${projectLabel(project)}`,
    };
  });
}

/** Frase curta para o toast depois do import; vazia quando nao ha o que avisar. */
export function summarizeCircuitCheck(check) {
  const total = Number(check?.total) || 0;
  if (total === 0) return '';
  const ids = (check?.projects || []).map((p) => p.projectId).filter(Boolean);
  const outros = ids.length > 0 ? ids.join(', ') : 'outro empreendimento';
  return total === 1
    ? `1 foto está mais perto de uma torre de ${outros} do que das torres deste empreendimento. Confira o circuito.`
    : `${total} fotos estão mais perto de torres de ${outros} do que das torres deste empreendimento. Confira o circuito.`;
}

/** Texto da foto aberta: torre vizinha, distancia ate ela e ate a torre do proprio. */
export function formatCircuitHint(item) {
  if (!item?.other?.projectId) return '';
  const torre = item.other.towerNumber ? `da torre ${item.other.towerNumber}` : 'de uma torre';
  const own = meters(item.ownDistanceM);
  const comparacao = own
    ? `; a torre mais próxima deste empreendimento está a ${own}`
    : '; este empreendimento não tem torres com coordenada';
  return `Foto a ${meters(item.other.distanceM)} ${torre} de ${projectLabel(item.other)}${comparacao}.`;
}
