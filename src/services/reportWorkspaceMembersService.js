import { API_BASE_URL, getAuthToken } from '../utils/serviceFactory';
import { resolveLink } from '../utils/apiClient';

/**
 * Service de membros de report-workspace. Expoe as tres operacoes do
 * backend em rotas REST sob /report-workspaces/:id/members.
 *
 * Sem polling/subscription — o modal de UI chama uma vez ao abrir e
 * rebusca apos cada mutacao. Para detalhes de autorizacao, ver o
 * middleware workspaceAccess no backend: apenas owner/editor locais
 * ou superusers globais podem mutar a lista.
 */

async function requestMembers(url, options = {}) {
  const token = await getAuthToken();
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });

  if (response.status === 204) {
    return null;
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const error = new Error(errorData?.message || 'Erro na operacao de membros do workspace.');
    error.status = response.status;
    throw error;
  }

  return response.json();
}

export async function listWorkspaceMembers(workspaceId) {
  const encoded = encodeURIComponent(workspaceId);
  const result = await requestMembers(`${API_BASE_URL}/report-workspaces/${encoded}/members`, {
    method: 'GET',
  });
  // Backend devolve { status, data: [...members], _links }. Retornamos a
  // lista + os links do envelope (a UI usa _links.add para decidir se
  // mostra o formulario de adicao).
  return {
    members: Array.isArray(result?.data) ? result.data : [],
    links: result?._links || {},
  };
}

export async function addWorkspaceMember(workspaceId, { userId, role }) {
  const encoded = encodeURIComponent(workspaceId);
  const result = await requestMembers(`${API_BASE_URL}/report-workspaces/${encoded}/members`, {
    method: 'POST',
    body: JSON.stringify({ userId, role }),
  });
  return result?.data || null;
}

// `member` aceita o membro listado (com `_links.delete`) ou so o userId.
export async function removeWorkspaceMember(workspaceId, member) {
  const userId = member && typeof member === 'object' ? member.userId : member;
  const fallback = `${API_BASE_URL}/report-workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`;
  const link = resolveLink(member, 'delete', fallback, 'DELETE', API_BASE_URL);
  await requestMembers(link.href, { method: link.method });
  return true;
}
