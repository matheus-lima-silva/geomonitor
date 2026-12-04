import { normalizeErosionStatus } from '../features/shared/statusUtils';
import { buildCriticalityInputFromErosion } from '../features/shared/viewUtils';
import { extractApiErrorMessage, isNetworkFailureError, normalizeRequestError, resolveLink } from '../utils/apiClient';
import { API_BASE_URL, createCrudService, getAuthToken } from '../utils/serviceFactory';

const erosionCrudService = createCrudService({
  resourcePath: 'erosions',
  itemName: 'Erosao',
  defaultIdGenerator: (payload) => String(payload?.id || '').trim(),
});

// ── Shared pure functions (single source of truth) ──────────────
import {
  normalizeText,
  normalizeFollowupHistory,
  normalizeNumeric,
  normalizeErosionInspectionIds,
  resolvePrimaryInspectionId,
  getInspectionDateScore,
  buildCriticalityTrend,
  normalizeCriticalityHistory,
  appendFollowupEvent,
  buildManualFollowupEvent,
  buildSituacaoFromStatus as _buildSituacaoFromStatus,
  buildCriticalityHistory as _buildCriticalityHistory,
} from '../../shared/erosionHelpers';

// Re-export shared functions for consumers that import from this file
export {
  buildManualFollowupEvent,
  appendFollowupEvent,
  buildCriticalityTrend,
  normalizeCriticalityHistory,
};

// ── Wrappers that inject normalizeErosionStatus dependency ──────

function buildSituacaoFromStatus(status) {
  return _buildSituacaoFromStatus(status, normalizeErosionStatus);
}

function buildCriticalityHistory(previous, nextData, criticalidade) {
  return _buildCriticalityHistory(previous, nextData, criticalidade, {
    normalizeStatusFn: normalizeErosionStatus,
  });
}

function normalizeCriticalityCalculationPayload(calculation) {
  if (!calculation || typeof calculation !== 'object') return null;
  if (calculation.breakdown && typeof calculation.breakdown === 'object') {
    return calculation.breakdown;
  }
  return calculation;
}

// ── Subscriptions ───────────────────────────────────────────────

export function subscribeErosions(onData, onError) {
  return erosionCrudService.subscribe(onData, onError);
}

// ── API calls ───────────────────────────────────────────────────

export async function postCalculoErosao(payload = {}, options = {}) {
  try {
    const token = await getAuthToken();
    const requestOptions = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ data: payload })
    };

    let result;
    try {
      const response = await fetch(`${API_BASE_URL}/erosions/simulate`, requestOptions);
      if (!response.ok) {
        const message = await extractApiErrorMessage(response, 'Erro ao simular calculo via API.');
        throw new Error(message);
      }
      result = await response.json();
    } catch (error) {
      if (isNetworkFailureError(error)) {
        throw normalizeRequestError(error, 'Erro ao simular calculo via API.');
      }
      throw error;
    }

    const calculation = result.data;

    return {
      campos_calculados: normalizeCriticalityCalculationPayload(calculation),
      alertas_validacao: calculation.alertas_validacao || [],
    };
  } catch (error) {
    throw normalizeRequestError(
      error,
      'Nao foi possivel conectar ao servidor. Verifique se o backend esta rodando e se a URL da API esta correta.',
    );
  }
}

export async function saveErosion(payload, meta = {}) {
  const result = await erosionCrudService.save(String(payload?.id || '').trim(), payload, meta);
  return result?.data?.id || String(payload?.id || '').trim();
}

export async function recalculateAndSaveErosion(erosion) {
  if (!erosion?.id) return null;
  const input = buildCriticalityInputFromErosion(erosion);
  const { campos_calculados } = await postCalculoErosao(input);
  if (!campos_calculados) return null;
  const previousCriticality = normalizeCriticalityCalculationPayload(
    erosion?.criticalidade
      || erosion?.criticalidadeV2
      || erosion?.criticidadeV2
      || erosion?.criticalityV2
      || erosion?.criticality
      || null,
  );
  const historicoCriticidade = normalizeCriticalityHistory(erosion.historicoCriticidade);
  if (previousCriticality) {
    historicoCriticidade.push({
      ...previousCriticality,
      data: new Date().toISOString(),
      motivo: 'recalculo_v3',
    });
  }
  await saveErosion({
    id: erosion.id,
    criticalidade: campos_calculados,
    historicoCriticidade,
  }, { merge: true });
  return campos_calculados;
}

export async function saveErosionManualFollowupEvent(erosion, eventData, meta = {}) {
  const source = erosion && typeof erosion === 'object' ? erosion : null;
  if (!source?.id) {
    throw new Error('Erosao invalida para registro de evento manual.');
  }

  const manualEvent = buildManualFollowupEvent(eventData, { updatedBy: meta?.updatedBy });
  if (!manualEvent) {
    throw new Error('Dados do evento invalidos.');
  }

  const etapa = String(manualEvent?.obraEtapa || '').trim().toLowerCase();
  const shouldStabilize = manualEvent?.tipoEvento === 'obra'
    && (etapa === 'concluida' || etapa === 'concluída');
  const nextStatus = shouldStabilize ? 'Estabilizado' : normalizeErosionStatus(source.status);
  const nextInspectionIds = normalizeErosionInspectionIds(source);
  const primaryInspectionId = resolvePrimaryInspectionId(nextInspectionIds, meta?.inspections);

  await saveErosion({
    ...source,
    status: nextStatus,
    vistoriaId: primaryInspectionId || '',
    vistoriaIds: nextInspectionIds,
    acompanhamentosResumo: appendFollowupEvent(source.acompanhamentosResumo, manualEvent),
  }, {
    updatedBy: meta?.updatedBy,
    merge: true,
    skipAutoFollowup: true,
  });

  return {
    manualEvent,
    nextStatus,
  };
}

export function deleteErosion(erosionOrId) {
  return erosionCrudService.remove(erosionOrId);
}

// ── Ficha de Cadastro (DOCX) ──────────────────────────────────

export async function generateFichaCadastroDocx({ projectId, erosionIds } = {}) {
  const token = await getAuthToken();
  const body = { projectId };
  if (Array.isArray(erosionIds) && erosionIds.length > 0) {
    body.erosionIds = erosionIds;
  }

  let result;
  try {
    const response = await fetch(`${API_BASE_URL}/erosions/fichas-cadastro/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const message = await extractApiErrorMessage(response, 'Erro ao gerar fichas de cadastro.');
      throw new Error(message);
    }
    result = await response.json();
  } catch (error) {
    if (isNetworkFailureError(error)) {
      throw normalizeRequestError(error, 'Erro ao gerar fichas de cadastro.');
    }
    throw error;
  }

  return result?.data || result;
}

// `job` aceita a resposta da geracao ({ jobId, _links.job }) ou so o id do job.
export async function getReportJobStatus(job) {
  const token = await getAuthToken();
  const jobId = job && typeof job === 'object' ? job.jobId : job;
  const link = resolveLink(job, 'job', `${API_BASE_URL}/report-jobs/${encodeURIComponent(jobId)}`, 'GET', API_BASE_URL);

  let result;
  try {
    const response = await fetch(link.href, {
      method: link.method,
      headers: { 'Authorization': `Bearer ${token}` },
    });
    if (!response.ok) {
      const message = await extractApiErrorMessage(response, 'Erro ao buscar status do job.');
      throw new Error(message);
    }
    result = await response.json();
  } catch (error) {
    if (isNetworkFailureError(error)) {
      throw normalizeRequestError(error, 'Erro ao buscar status do job.');
    }
    throw error;
  }

  return result?.data || result;
}
