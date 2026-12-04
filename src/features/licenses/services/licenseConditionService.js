import { API_BASE_URL, getAuthToken } from '../../../utils/serviceFactory';
import { resolveLink, resourceId } from '../../../utils/apiClient';

// Service de condicionantes de LO. Segue os `_links` da licenca (conditions,
// createCondition, replaceConditions) e da condicionante (update, delete) via
// resolveLink, que reescreve o href para API_BASE_URL — um href relativo
// resolvido contra o dominio do frontend devolvia o index.html do SPA. Sem o
// link (chamador so com o id), cai na URL montada.

async function request(url, options = {}) {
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
    const data = await response.json().catch(() => ({}));
    const err = new Error(data?.message || 'Erro na API de condicionantes da LO.');
    err.status = response.status;
    err.code = data?.code;
    throw err;
  }
  if (response.status === 204) return null;
  return response.json();
}

function licenseConditionsHref(id) {
  return `${API_BASE_URL}/licenses/${encodeURIComponent(id)}/conditions`;
}

// `license` aceita a licenca (com `_links`) ou so o id.
export async function listConditions(license) {
  const id = String(resourceId(license) || '').trim();
  if (!id) return [];
  const link = resolveLink(license, 'conditions', licenseConditionsHref(id), 'GET', API_BASE_URL);
  const res = await request(link.href, { method: link.method });
  return Array.isArray(res?.data) ? res.data : [];
}

export async function createCondition(license, data) {
  const id = String(resourceId(license) || '').trim();
  if (!id) throw new Error('licenseId obrigatorio.');
  const link = resolveLink(license, 'createCondition', licenseConditionsHref(id), 'POST', API_BASE_URL);
  const res = await request(link.href, {
    method: link.method,
    body: JSON.stringify({ data }),
  });
  return res?.data || null;
}

export async function bulkReplaceConditions(license, items) {
  const id = String(resourceId(license) || '').trim();
  if (!id) throw new Error('licenseId obrigatorio.');
  const link = resolveLink(license, 'replaceConditions', licenseConditionsHref(id), 'PUT', API_BASE_URL);
  const res = await request(link.href, {
    method: link.method,
    body: JSON.stringify({ data: Array.isArray(items) ? items : [] }),
  });
  return Array.isArray(res?.data) ? res.data : [];
}

export async function updateCondition(condition, patch) {
  const condId = String(condition?.id || '').trim();
  if (!condId) throw new Error('condition.id obrigatorio.');
  const link = resolveLink(condition, 'update', `${API_BASE_URL}/license-conditions/${encodeURIComponent(condId)}`, 'PUT', API_BASE_URL);
  const res = await request(link.href, {
    method: link.method,
    body: JSON.stringify({ data: patch }),
  });
  return res?.data || null;
}

export async function deleteCondition(condition) {
  const condId = String(condition?.id || '').trim();
  if (!condId) throw new Error('condition.id obrigatorio.');
  const link = resolveLink(condition, 'delete', `${API_BASE_URL}/license-conditions/${encodeURIComponent(condId)}`, 'DELETE', API_BASE_URL);
  await request(link.href, { method: link.method });
}
