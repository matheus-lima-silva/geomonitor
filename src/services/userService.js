import { API_BASE_URL, createCrudService, getAuthToken } from '../utils/serviceFactory';
import { resolveLink, resourceId } from '../utils/apiClient';

const service = createCrudService({
  resourcePath: 'users',
  itemName: 'Utilizador'
});

export function subscribeUsers(onData, onError) {
  return service.subscribe(onData, onError);
}

export function saveUser(id, payload, meta = {}) {
  return service.save(id, { ...payload, id }, { ...meta, merge: true });
}

export function deleteUser(id) {
  return service.remove(id);
}

async function requestUser(url, options = {}) {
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
    throw new Error(errorData?.message || 'Erro ao operar perfil do utilizador.');
  }

  return response.json();
}

export async function getCurrentUserProfile() {
  const result = await requestUser(`${API_BASE_URL}/users/me`, { method: 'GET' });
  return result?.data || null;
}

export async function bootstrapCurrentUserProfile(payload, meta = {}) {
  const result = await requestUser(`${API_BASE_URL}/users/bootstrap`, {
    method: 'POST',
    body: JSON.stringify({ data: payload, meta }),
  });
  return result?.data || null;
}

export async function sendUserResetEmail(id) {
  await requestUser(`${API_BASE_URL}/users/${encodeURIComponent(id)}/send-reset`, {
    method: 'POST',
  });
}

// --- Profissoes ---

export async function listProfissoes() {
  const result = await requestUser(`${API_BASE_URL}/profissoes`, { method: 'GET' });
  return result?.data || [];
}

// --- Signatarios ---

export async function listSignatarios() {
  const result = await requestUser(`${API_BASE_URL}/users/me/signatarios`, { method: 'GET' });
  return result?.data || [];
}

export async function createSignatario(payload) {
  const result = await requestUser(`${API_BASE_URL}/users/me/signatarios`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return result?.data || null;
}

// `signatory` aceita o signatario listado (com `_links`) ou so o id.
function mySignatoryLink(signatory, rel, method) {
  const fallback = `${API_BASE_URL}/users/me/signatarios/${encodeURIComponent(resourceId(signatory))}`;
  return resolveLink(signatory, rel, fallback, method, API_BASE_URL);
}

export async function updateSignatario(signatory, payload) {
  const link = mySignatoryLink(signatory, 'update', 'PUT');
  const result = await requestUser(link.href, {
    method: link.method,
    body: JSON.stringify(payload),
  });
  return result?.data || null;
}

export async function deleteSignatario(signatory) {
  const link = mySignatoryLink(signatory, 'delete', 'DELETE');
  await requestUser(link.href, { method: link.method });
}
