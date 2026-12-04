import { API_BASE_URL, getAuthToken } from '../utils/serviceFactory';
import { resolveLink, resourceId } from '../utils/apiClient';

async function requestAdmin(url, options = {}) {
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
    throw new Error(errorData?.message || 'Erro ao operar signatario do usuario.');
  }

  if (response.status === 204) return null;
  return response.json();
}

export async function listUserSignatarios(userId) {
  const result = await requestAdmin(
    `${API_BASE_URL}/users/${encodeURIComponent(userId)}/signatarios`,
    { method: 'GET' },
  );
  return result?.data || [];
}

export async function createSignatarioForUser(userId, payload) {
  const result = await requestAdmin(
    `${API_BASE_URL}/users/${encodeURIComponent(userId)}/signatarios`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return result?.data || null;
}

// `signatory` aceita o signatario listado (com `_links`) ou so o id.
function signatoryLink(userId, signatory, rel, method) {
  const fallback = `${API_BASE_URL}/users/${encodeURIComponent(userId)}/signatarios/${encodeURIComponent(resourceId(signatory))}`;
  return resolveLink(signatory, rel, fallback, method, API_BASE_URL);
}

export async function updateSignatarioForUser(userId, signatory, payload) {
  const link = signatoryLink(userId, signatory, 'update', 'PUT');
  const result = await requestAdmin(link.href, { method: link.method, body: JSON.stringify(payload) });
  return result?.data || null;
}

export async function deleteSignatarioForUser(userId, signatory) {
  const link = signatoryLink(userId, signatory, 'delete', 'DELETE');
  await requestAdmin(link.href, { method: link.method });
}
