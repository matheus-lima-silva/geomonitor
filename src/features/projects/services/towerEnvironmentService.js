// Meio fisico por torre (Fases 3-5): relevo (Copernicus DEM), cobertura (MapBiomas,
// com WorldCover de reserva). Colecao descoberta pelo projeto; somente leitura.
import { API_BASE_URL } from '../../../utils/serviceFactory';
import { fetchWithHateoas } from '../../../utils/apiClient';

export async function listTowerEnvironment(projectId) {
  const result = await fetchWithHateoas({
    href: `${API_BASE_URL}/projects/${encodeURIComponent(projectId)}/tower-environment`,
    method: 'GET',
  });
  return Array.isArray(result?.data) ? result.data : [];
}

/**
 * Risco de erosao por torre (Fase 7): probabilidade do modelo ativo, classe,
 * percentil na linha e motivos, mais o resumo do modelo (escolhido e validacao).
 */
export async function listTowerRisk(projectId) {
  const result = await fetchWithHateoas({
    href: `${API_BASE_URL}/projects/${encodeURIComponent(projectId)}/tower-risk`,
    method: 'GET',
  });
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
