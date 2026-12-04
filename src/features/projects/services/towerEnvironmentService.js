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

/** Indexa por numero da torre (texto). */
export function indexByTower(items = []) {
  const map = new Map();
  items.forEach((item) => {
    const key = String(item?.towerNumber ?? '').trim();
    if (key) map.set(key, item);
  });
  return map;
}
