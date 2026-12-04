import { API_BASE_URL, getAuthToken } from '../utils/serviceFactory';
import { resolveLink, resourceId } from '../utils/apiClient';

async function requestTemplates(url, options = {}) {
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
    throw new Error(errorData?.message || 'Erro ao operar templates de relatorio.');
  }

  return response.json();
}

export async function listReportTemplates() {
  const result = await requestTemplates(`${API_BASE_URL}/report-templates`, {
    method: 'GET',
  });
  return Array.isArray(result?.data) ? result.data : [];
}

export async function createReportTemplate(payload, meta = {}) {
  return requestTemplates(`${API_BASE_URL}/report-templates`, {
    method: 'POST',
    body: JSON.stringify({ data: payload, meta }),
  });
}

// `template` aceita o template (com `_links`) ou so o id.
function templateLink(template, rel, suffix, method) {
  const fallback = `${API_BASE_URL}/report-templates/${encodeURIComponent(resourceId(template))}${suffix}`;
  return resolveLink(template, rel, fallback, method, API_BASE_URL);
}

export async function updateReportTemplate(template, payload, meta = {}) {
  const link = templateLink(template, 'update', '', 'PUT');
  return requestTemplates(link.href, {
    method: link.method,
    body: JSON.stringify({ data: payload, meta }),
  });
}

export async function deleteReportTemplate(template) {
  const link = templateLink(template, 'delete', '', 'DELETE');
  return requestTemplates(link.href, { method: link.method });
}

export async function activateReportTemplate(template) {
  const link = templateLink(template, 'activate', '/activate', 'POST');
  return requestTemplates(link.href, { method: link.method });
}
