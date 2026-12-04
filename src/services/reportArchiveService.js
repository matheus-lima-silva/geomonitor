import { API_BASE_URL, getAuthToken } from '../utils/serviceFactory';
import { resolveLink, resourceId } from '../utils/apiClient';

async function requestArchive(url, options = {}) {
  const token = await getAuthToken();
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const error = new Error(errorData?.message || 'Erro ao operar entrega.');
    error.status = response.status;
    error.code = errorData?.code || '';
    throw error;
  }

  return response.json();
}

export async function listArchives(compoundId) {
  const query = compoundId ? `?compoundId=${encodeURIComponent(compoundId)}` : '';
  const result = await requestArchive(`${API_BASE_URL}/report-archives${query}`, { method: 'GET' });
  return Array.isArray(result?.data) ? result.data : [];
}

// `archive`/`compound` aceitam o recurso (com `_links`) ou so o id.
export async function getArchive(archive) {
  const fallback = `${API_BASE_URL}/report-archives/${encodeURIComponent(resourceId(archive))}`;
  const link = resolveLink(archive, 'self', fallback, 'GET', API_BASE_URL);
  const result = await requestArchive(link.href, { method: link.method });
  return result?.data || null;
}

export async function createCompoundDelivery(compound, { notes } = {}, meta = {}) {
  const fallback = `${API_BASE_URL}/report-compounds/${encodeURIComponent(resourceId(compound))}/deliver`;
  const link = resolveLink(compound, 'deliver', fallback, 'POST', API_BASE_URL);
  const result = await requestArchive(
    link.href,
    {
      method: link.method,
      body: JSON.stringify({ data: { notes: notes || '' }, meta }),
    },
  );
  return result?.data || null;
}

export async function attachDeliveredMedia(archive, { mediaId, sha256, notes } = {}, meta = {}) {
  const fallback = `${API_BASE_URL}/report-archives/${encodeURIComponent(resourceId(archive))}/attach-delivered`;
  const link = resolveLink(archive, 'attachDelivered', fallback, 'POST', API_BASE_URL);
  const result = await requestArchive(
    link.href,
    {
      method: link.method,
      body: JSON.stringify({ data: { mediaId, sha256, notes: notes || '' }, meta }),
    },
  );
  return result?.data || null;
}

export async function computeFileSha256(file) {
  if (!file || typeof file.arrayBuffer !== 'function') {
    throw new Error('Arquivo invalido para calculo de sha256.');
  }
  if (!globalThis.crypto || !globalThis.crypto.subtle) {
    throw new Error('Web Crypto API indisponivel.');
  }
  const buffer = await file.arrayBuffer();
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
