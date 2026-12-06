// Meio fisico por torre (Fases 3-5): relevo (Copernicus DEM), cobertura (MapBiomas,
// com WorldCover de reserva). Colecao descoberta pelo projeto; somente leitura.
import { API_BASE_URL } from '../../../utils/serviceFactory';
import { fetchWithHateoas, resolveLink, resourceId } from '../../../utils/apiClient';

// `project` aceita o empreendimento (com `_links.towerEnvironment`) ou so o id.
export async function listTowerEnvironment(project) {
  const fallback = `${API_BASE_URL}/projects/${encodeURIComponent(resourceId(project))}/tower-environment`;
  const result = await fetchWithHateoas(resolveLink(project, 'towerEnvironment', fallback, 'GET', API_BASE_URL));
  return Array.isArray(result?.data) ? result.data : [];
}

/**
 * Risco de erosao por torre (Fase 7): probabilidade do modelo ativo, classe,
 * percentil na linha e motivos, mais o resumo do modelo (escolhido e validacao).
 * `project` aceita o empreendimento (com `_links.towerRisk`) ou so o id.
 */
export async function listTowerRisk(project) {
  const fallback = `${API_BASE_URL}/projects/${encodeURIComponent(resourceId(project))}/tower-risk`;
  const result = await fetchWithHateoas(resolveLink(project, 'towerRisk', fallback, 'GET', API_BASE_URL));
  return {
    items: Array.isArray(result?.data) ? result.data : [],
    model: result?.model || null,
  };
}

/** Indexa por numero da torre (texto). */
export function indexByTower(items = []) {
  const map = new Map();
  items.forEach((item) => {
    const key = String(item?.towerNumber ?? '').trim();
    if (key) map.set(key, item);
  });
  return map;
}

/**
 * Risco de todas as linhas (Fase 6): resumo por empreendimento, torres de maior
 * probabilidade e pontos compactos para o mapa do Dashboard. Ponto de entrada
 * global (sem recurso pai); os itens trazem `_links` para o empreendimento.
 */
export async function listTowerRiskOverview() {
  const result = await fetchWithHateoas({
    href: `${API_BASE_URL}/tower-risk/overview`,
    method: 'GET',
  });
  const data = result?.data || {};
  return {
    projects: Array.isArray(data.projects) ? data.projects : [],
    top: Array.isArray(data.top) ? data.top : [],
    points: Array.isArray(data.points) ? data.points : [],
    model: result?.model || null,
  };
}

/**
 * Risco dinamico (Fase 8): chuva recente x risco da torre. Sem projeto, os alertas
 * de todas as linhas (ponto de entrada global); com projeto, todas as torres
 * daquela linha (ilustracao). `project` aceita o empreendimento (com
 * `_links.rainAlerts`) ou so o id.
 */
export async function listRainAlerts(project) {
  const projectId = resourceId(project);
  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  const fallback = `${API_BASE_URL}/tower-risk/rain-alerts${query}`;
  const result = await fetchWithHateoas(resolveLink(project, 'rainAlerts', fallback, 'GET', API_BASE_URL));
  const data = result?.data || {};
  return {
    hoje: data.hoje || null,
    atualizadoEm: data.atualizadoEm || null,
    atualizando: Boolean(data.atualizando),
    erro: data.erro || null,
    regra: data.regra || null,
    resumo: data.resumo || { vistoriar: 0, atencao: 0, previstos: 0, semChuva: 0 },
    projects: Array.isArray(data.projects) ? data.projects : [],
    towers: Array.isArray(data.towers) ? data.towers : [],
    totalTowers: Number(data.totalTowers) || 0,
  };
}
