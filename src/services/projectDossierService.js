import { API_BASE_URL, getAuthToken } from '../utils/serviceFactory';
import { resolveLink, resourceId } from '../utils/apiClient';

async function requestProject(url, options = {}) {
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
    throw new Error(errorData?.message || 'Erro ao operar dossie do empreendimento.');
  }

  return response.json();
}

// URL de fallback: so vale quando o chamador passa ids em vez dos recursos.
function dossiersHref(project, suffix = '') {
  return `${API_BASE_URL}/projects/${encodeURIComponent(resourceId(project))}/dossiers${suffix}`;
}

function dossierHref(project, dossier, suffix = '') {
  return dossiersHref(project, `/${encodeURIComponent(resourceId(dossier))}${suffix}`);
}

function requestLink(resource, rel, fallbackHref, fallbackMethod, body) {
  const link = resolveLink(resource, rel, fallbackHref, fallbackMethod, API_BASE_URL);
  const options = { method: link.method };
  if (body !== undefined) options.body = JSON.stringify(body);
  return requestProject(link.href, options);
}

// `project` e `dossier` aceitam o recurso (com `_links`) ou so o id.
export async function listProjectDossiers(project) {
  const result = await requestLink(project, 'dossiers', dossiersHref(project), 'GET');
  return Array.isArray(result?.data) ? result.data : [];
}

export async function createProjectDossier(project, payload, meta = {}) {
  return requestLink(project, 'createDossier', dossiersHref(project), 'POST', { data: payload, meta });
}

export async function runProjectDossierPreflight(project, dossier) {
  return requestLink(dossier, 'preflight', dossierHref(project, dossier, '/preflight'), 'POST');
}

export async function generateProjectDossier(project, dossier) {
  return requestLink(dossier, 'generate', dossierHref(project, dossier, '/generate'), 'POST');
}

export async function trashProjectDossier(project, dossier) {
  return requestLink(dossier, 'trash', dossierHref(project, dossier, '/trash'), 'POST', {});
}

export async function restoreProjectDossier(project, dossier) {
  return requestLink(dossier, 'restore', dossierHref(project, dossier, '/restore'), 'POST', {});
}

export async function deleteProjectDossier(project, dossier) {
  return requestLink(dossier, 'delete', dossierHref(project, dossier), 'DELETE');
}
