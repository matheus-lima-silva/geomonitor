import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../utils/apiClient', async (importOriginal) => ({ ...(await importOriginal()), fetchWithHateoas: vi.fn() }));
vi.mock('../../../../utils/serviceFactory', () => ({ API_BASE_URL: 'http://api' }));

import { fetchWithHateoas } from '../../../../utils/apiClient';
import {
  indexByTower, listRainAlerts, listTowerEnvironment, listTowerRisk, listTowerRiskOverview,
} from '../towerEnvironmentService';

describe('towerEnvironmentService', () => {
  beforeEach(() => vi.mocked(fetchWithHateoas).mockReset());

  it('busca o meio fisico do projeto e indexa por torre', async () => {
    vi.mocked(fetchWithHateoas).mockResolvedValue({ data: [{ towerNumber: '104', elevacaoM: 659 }, { towerNumber: ' 105 ' }] });
    const items = await listTowerEnvironment('ARAPCA');
    expect(fetchWithHateoas).toHaveBeenCalledWith({ href: 'http://api/projects/ARAPCA/tower-environment', method: 'GET' });
    const index = indexByTower(items);
    expect(index.get('104').elevacaoM).toBe(659);
    expect(index.has('105')).toBe(true);
  });

  it('com o empreendimento em maos, segue _links.towerEnvironment', async () => {
    vi.mocked(fetchWithHateoas).mockResolvedValue({ data: [] });
    await listTowerEnvironment({
      id: 'ARAPCA',
      _links: { towerEnvironment: { href: 'http://interno:8080/api/projects/ARAPCA/tower-environment', method: 'GET' } },
    });
    expect(fetchWithHateoas).toHaveBeenCalledWith({ href: 'http://api/api/projects/ARAPCA/tower-environment', method: 'GET' });
  });

  it('resposta sem lista vira lista vazia', async () => {
    vi.mocked(fetchWithHateoas).mockResolvedValue({});
    expect(await listTowerEnvironment('X')).toEqual([]);
  });

  it('busca o risco por torre com o resumo do modelo', async () => {
    vi.mocked(fetchWithHateoas).mockResolvedValue({ data: [{ towerNumber: '104', probabilidade: 0.3 }], model: { escolhido: 'rusle' } });
    expect(await listTowerRisk('ARAPCA')).toEqual({ items: [{ towerNumber: '104', probabilidade: 0.3 }], model: { escolhido: 'rusle' } });
    expect(fetchWithHateoas).toHaveBeenCalledWith({ href: 'http://api/projects/ARAPCA/tower-risk', method: 'GET' });
    vi.mocked(fetchWithHateoas).mockResolvedValue({});
    expect(await listTowerRisk('X')).toEqual({ items: [], model: null });
  });
  it('com o empreendimento em maos, segue _links.towerRisk e _links.rainAlerts', async () => {
    const project = {
      id: 'ARAPCA',
      _links: {
        towerRisk: { href: 'http://interno:8080/api/projects/ARAPCA/tower-risk', method: 'GET' },
        rainAlerts: { href: 'http://interno:8080/api/tower-risk/rain-alerts?projectId=ARAPCA', method: 'GET' },
      },
    };
    vi.mocked(fetchWithHateoas).mockResolvedValue({ data: [] });
    await listTowerRisk(project);
    expect(fetchWithHateoas).toHaveBeenLastCalledWith({ href: 'http://api/api/projects/ARAPCA/tower-risk', method: 'GET' });
    vi.mocked(fetchWithHateoas).mockResolvedValue({ data: {} });
    await listRainAlerts(project);
    // a query do link (filtro do empreendimento) sobrevive a troca de host
    expect(fetchWithHateoas).toHaveBeenLastCalledWith({ href: 'http://api/api/tower-risk/rain-alerts?projectId=ARAPCA', method: 'GET' });
  });
  it('empreendimento sem os links cai na URL montada pelo id', async () => {
    vi.mocked(fetchWithHateoas).mockResolvedValue({});
    await listTowerRisk({ id: 'ARAPCA' });
    expect(fetchWithHateoas).toHaveBeenLastCalledWith({ href: 'http://api/projects/ARAPCA/tower-risk', method: 'GET' });
    await listRainAlerts({ id: 'ARAPCA' });
    expect(fetchWithHateoas).toHaveBeenLastCalledWith({ href: 'http://api/tower-risk/rain-alerts?projectId=ARAPCA', method: 'GET' });
  });
  it('busca o panorama de risco de todas as linhas', async () => {
    const data = { projects: [{ projectId: 'ARAPCA' }], top: [{ towerNumber: '12' }], points: [['ARAPCA', '12', -22, -44, 0.4, 'muito_alta']] };
    vi.mocked(fetchWithHateoas).mockResolvedValue({ data, model: { version: 'v1' } });
    expect(await listTowerRiskOverview()).toEqual({ ...data, model: { version: 'v1' } });
    expect(fetchWithHateoas).toHaveBeenCalledWith({ href: 'http://api/tower-risk/overview', method: 'GET' });
    vi.mocked(fetchWithHateoas).mockResolvedValue({});
    expect(await listTowerRiskOverview()).toEqual({ projects: [], top: [], points: [], model: null });
  });
  it('busca os alertas de chuva de todas as linhas ou de uma linha', async () => {
    vi.mocked(fetchWithHateoas).mockResolvedValue({ data: { hoje: '2026-12-04', resumo: { vistoriar: 2 }, projects: [{ projectId: 'ARAPCA' }], towers: [{ towerNumber: '12' }], totalTowers: 2 } });
    const all = await listRainAlerts();
    expect(fetchWithHateoas).toHaveBeenCalledWith({ href: 'http://api/tower-risk/rain-alerts', method: 'GET' });
    expect(all).toMatchObject({ hoje: '2026-12-04', resumo: { vistoriar: 2 }, totalTowers: 2, atualizando: false, erro: null });
    await listRainAlerts('ARAPCA');
    expect(fetchWithHateoas).toHaveBeenLastCalledWith({ href: 'http://api/tower-risk/rain-alerts?projectId=ARAPCA', method: 'GET' });
    vi.mocked(fetchWithHateoas).mockResolvedValue({});
    expect(await listRainAlerts()).toMatchObject({ projects: [], towers: [], resumo: { vistoriar: 0, atencao: 0 } });
  });
});
