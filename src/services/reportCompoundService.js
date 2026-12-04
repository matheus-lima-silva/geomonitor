import { API_BASE_URL, createCrudService, getAuthToken } from '../utils/serviceFactory';
import { resolveLink, resourceId } from '../utils/apiClient';

const service = createCrudService({
  resourcePath: 'report-compounds',
  itemName: 'Relatorio Composto',
  defaultIdGenerator: (payload) => String(payload?.id || `RC-${Date.now()}`).trim(),
});

export function subscribeReportCompounds(onData, onError) {
  return service.subscribe(onData, onError);
}

export async function listReportCompounds() {
  const result = await service.list();
  return Array.isArray(result?.data) ? result.data : [];
}

export function createReportCompound(payload, meta = {}) {
  return service.create(payload, meta, (item) => String(item?.id || `RC-${Date.now()}`).trim());
}

async function requestCompound(url, options = {}) {
  const token = await getAuthToken();
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData?.message || 'Erro ao operar relatorio composto.');
  }

  return response.json();
}

// `compound` aceita o relatorio composto (com `_links`) ou so o id; sem o link,
// cai na URL montada.
function compoundLink(compound, rel, suffix, method) {
  const fallback = `${API_BASE_URL}/report-compounds/${encodeURIComponent(resourceId(compound))}${suffix}`;
  return resolveLink(compound, rel, fallback, method, API_BASE_URL);
}

export async function addWorkspaceToReportCompound(compound, workspaceId, meta = {}) {
  const link = compoundLink(compound, 'addWorkspace', '/add-workspace', 'POST');
  return requestCompound(link.href, {
    method: link.method,
    body: JSON.stringify({ data: { workspaceId }, meta }),
  });
}

export async function trashReportCompound(compound) {
  const link = compoundLink(compound, 'trash', '/trash', 'POST');
  return requestCompound(link.href, {
    method: link.method,
    body: JSON.stringify({}),
  });
}

export async function restoreReportCompound(compound) {
  const link = compoundLink(compound, 'restore', '/restore', 'POST');
  return requestCompound(link.href, {
    method: link.method,
    body: JSON.stringify({}),
  });
}

export async function deleteReportCompound(compound) {
  const link = compoundLink(compound, 'delete', '', 'DELETE');
  return requestCompound(link.href, {
    method: link.method,
  });
}

export async function removeWorkspaceFromReportCompound(compound, workspaceId, meta = {}) {
  const link = compoundLink(compound, 'removeWorkspace', '/remove-workspace', 'POST');
  return requestCompound(link.href, {
    method: link.method,
    body: JSON.stringify({ data: { workspaceId }, meta }),
  });
}

export async function reorderReportCompound(compound, orderJson, meta = {}) {
  const link = compoundLink(compound, 'reorder', '/reorder', 'POST');
  return requestCompound(link.href, {
    method: link.method,
    body: JSON.stringify({ data: { orderJson }, meta }),
  });
}

export async function runReportCompoundPreflight(compound) {
  const link = compoundLink(compound, 'preflight', '/preflight', 'POST');
  return requestCompound(link.href, {
    method: link.method,
  });
}

export async function updateReportCompound(compound, data, meta = {}) {
  const link = compoundLink(compound, 'update', '', 'PUT');
  return requestCompound(link.href, {
    method: link.method,
    body: JSON.stringify({ data, meta }),
  });
}

export async function generateReportCompound(compound, options = {}) {
  const body = {};
  if (options.ensureTowerCoordinates) {
    body.ensureTowerCoordinates = true;
  }
  if (options.towerCoordinateFormat) {
    body.towerCoordinateFormat = String(options.towerCoordinateFormat);
  }
  const hasBody = Object.keys(body).length > 0;
  const link = compoundLink(compound, 'generate', '/generate', 'POST');
  return requestCompound(link.href, {
    method: link.method,
    ...(hasBody ? { body: JSON.stringify(body) } : {}),
  });
}
