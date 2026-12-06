import { createCrudService } from '../utils/serviceFactory';
import { API_BASE_URL, getAuthToken } from '../utils/serviceFactory';
import { resolveLink, resourceId } from '../utils/apiClient';

const service = createCrudService({
  resourcePath: 'report-workspaces',
  itemName: 'Workspace de Relatorio',
  defaultIdGenerator: (payload) => String(payload?.id || `RW-${Date.now()}`).trim(),
});

export function subscribeReportWorkspaces(onData, onError) {
  return service.subscribe(onData, onError);
}

export function createReportWorkspace(payload, meta = {}) {
  return service.create(payload, meta, (item) => String(item?.id || `RW-${Date.now()}`).trim());
}

export function updateReportWorkspace(id, payload, meta = {}, options = {}) {
  return service.update(id, payload, meta, options);
}

async function requestWorkspace(url, options = {}) {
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
    const error = new Error(errorData?.message || 'Erro ao operar workspace de relatorio.');
    error.status = response.status;
    throw error;
  }

  return response.json();
}

// URLs de fallback: so usadas quando o chamador passa o id em vez do recurso
// (ou o recurso veio sem o link). Com o recurso em maos, vale o `_links`.
function workspaceHref(workspace, suffix = '') {
  return `${API_BASE_URL}/report-workspaces/${encodeURIComponent(resourceId(workspace))}${suffix}`;
}

function photoHref(workspace, photo, suffix = '') {
  return workspaceHref(workspace, `/photos/${encodeURIComponent(resourceId(photo))}${suffix}`);
}

function requestLink(resource, rel, fallbackHref, fallbackMethod, body) {
  const link = resolveLink(resource, rel, fallbackHref, fallbackMethod, API_BASE_URL);
  const options = { method: link.method };
  if (body !== undefined) options.body = JSON.stringify(body);
  return requestWorkspace(link.href, options);
}

function listData(result) {
  return Array.isArray(result?.data) ? result.data : [];
}

// Os parametros `workspace`/`photo`/`project` aceitam o recurso (com `_links`)
// ou so o id.
export async function trashReportWorkspace(workspace) {
  return requestLink(workspace, 'trash', workspaceHref(workspace, '/trash'), 'POST', {});
}

export async function restoreReportWorkspace(workspace) {
  return requestLink(workspace, 'restore', workspaceHref(workspace, '/restore'), 'POST', {});
}

export async function deleteReportWorkspace(workspace) {
  return requestLink(workspace, 'delete', workspaceHref(workspace), 'DELETE');
}

export async function importReportWorkspace(workspace, payload, meta = {}) {
  return requestLink(workspace, 'import', workspaceHref(workspace, '/import'), 'POST', { data: payload, meta });
}

export async function listReportWorkspacePhotos(workspace) {
  return listData(await requestLink(workspace, 'photos', workspaceHref(workspace, '/photos'), 'GET'));
}

/**
 * Fotos do workspace mais perto de torre de outro empreendimento (circuito
 * paralelo em torres distintas, linha vizinha) do que das torres do proprio.
 */
export async function checkWorkspacePhotoCircuits(workspace) {
  const result = await requestLink(workspace, 'circuitCheck', workspaceHref(workspace, '/photos/circuit-check'), 'GET');
  const data = result?.data || {};
  return {
    regra: data.regra || null,
    total: Number(data.total) || 0,
    projects: Array.isArray(data.projects) ? data.projects : [],
    photos: Array.isArray(data.photos) ? data.photos : [],
  };
}

export async function saveReportWorkspacePhoto(workspace, photo, payload, meta = {}) {
  return requestLink(photo, 'update', photoHref(workspace, photo), 'PUT', {
    data: { ...payload, id: resourceId(photo) },
    meta,
  });
}

export async function deleteReportWorkspacePhoto(workspace, photo) {
  return requestLink(photo, 'delete', photoHref(workspace, photo), 'DELETE');
}

export async function trashWorkspacePhoto(workspace, photo) {
  return requestLink(photo, 'trash', photoHref(workspace, photo, '/trash'), 'POST', {});
}

// Corte do rodape da marca d'agua (lightbox). `band` = { pixels } ou { percent }.
export async function cropWorkspacePhotoFooter(workspace, photo, band = {}, meta = {}) {
  return requestLink(photo, 'cropFooter', photoHref(workspace, photo, '/crop-footer'), 'POST', { data: band, meta });
}

// Corte do rodape em lote (ex.: todas as fotos de uma torre). `skipCropped`
// (padrao true no backend) pula fotos que ja tem cropHistory.
export async function cropWorkspacePhotoFooterBatch(workspace, { photoIds = [], pixels, percent, skipCropped } = {}, meta = {}) {
  const data = { photoIds: (Array.isArray(photoIds) ? photoIds : []).map((id) => String(id || '').trim()).filter(Boolean) };
  if (pixels !== undefined) data.pixels = pixels;
  if (percent !== undefined) data.percent = percent;
  if (skipCropped !== undefined) data.skipCropped = Boolean(skipCropped);
  return requestLink(workspace, 'cropFooterBatch', workspaceHref(workspace, '/photos/crop-footer-batch'), 'POST', { data, meta });
}

export async function undoWorkspacePhotoFooterCrop(workspace, photo, meta = {}) {
  return requestLink(photo, 'cropFooterUndo', photoHref(workspace, photo, '/crop-footer/undo'), 'POST', { meta });
}

export async function restoreWorkspacePhoto(workspace, photo) {
  return requestLink(photo, 'restore', photoHref(workspace, photo, '/restore'), 'POST', {});
}

export async function listTrashedWorkspacePhotos(workspace) {
  return listData(await requestLink(workspace, 'trashedPhotos', workspaceHref(workspace, '/photos/trash'), 'GET'));
}

export async function emptyWorkspacePhotoTrash(workspace) {
  return requestLink(workspace, 'emptyTrash', workspaceHref(workspace, '/photos/trash'), 'DELETE');
}

export async function archiveTrashedPhoto(workspace, photo) {
  return requestLink(photo, 'archive', photoHref(workspace, photo, '/archive'), 'POST', {});
}

export async function archiveTrashedPhotosOlderThan(workspace, days) {
  return requestLink(workspace, 'archiveTrashOlderThan', workspaceHref(workspace, '/photos/archive-trash-older-than'), 'POST', { data: { days } });
}

export async function archiveAllTrashedPhotos(workspace) {
  return requestLink(workspace, 'archiveAllTrash', workspaceHref(workspace, '/photos/archive-all-trash'), 'POST', {});
}

export async function unarchivePhotoToTrash(workspace, photo) {
  return requestLink(photo, 'unarchiveToTrash', photoHref(workspace, photo, '/unarchive-to-trash'), 'POST', {});
}

export async function listArchivedProjectPhotos(project) {
  const fallback = `${API_BASE_URL}/projects/${encodeURIComponent(resourceId(project))}/archived-photos`;
  return listData(await requestLink(project, 'archivedPhotos', fallback, 'GET'));
}

export async function reorderWorkspacePhotos(workspace, photoSortMode, meta = {}) {
  return requestLink(workspace, 'reorderPhotos', workspaceHref(workspace, '/photos/reorder'), 'POST', { data: { photoSortMode }, meta });
}

export async function reorderWorkspacePhotosManual(workspace, photoIds, meta = {}) {
  return requestLink(workspace, 'manualOrderPhotos', workspaceHref(workspace, '/photos/manual-order'), 'POST', { data: { photoIds }, meta });
}

export async function processWorkspaceKmz(workspace, data, meta = {}) {
  return requestWorkspace(workspaceHref(workspace, '/kmz/process'), {
    method: 'POST',
    body: JSON.stringify({ data, meta }),
  });
}

export async function requestWorkspaceKmz(workspace, meta = {}) {
  return requestLink(workspace, 'requestKmz', workspaceHref(workspace, '/kmz'), 'POST', { meta });
}

export async function getWorkspaceKmzRequest(workspace, token) {
  return requestWorkspace(workspaceHref(workspace, `/kmz/${encodeURIComponent(token)}`), { method: 'GET' });
}
