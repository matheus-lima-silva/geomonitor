// Risco de erosao de todas as linhas no Dashboard (Fase 6 do plano
// docs/plans/erosao-acessos-geodados.md): ranking por empreendimento, torres de
// maior probabilidade e mapa de todas as torres coloridas pela classe. O modelo
// e unico para todas as linhas (Fase 7), entao a probabilidade e comparavel
// entre elas. Mapa em canvas: sao dezenas de milhares de pontos.
import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { LayersControl, MapContainer, TileLayer, useMap } from 'react-leaflet';
import AppIcon from '../../../components/AppIcon';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../../components/ui';
import { listRainAlerts, listTowerRiskOverview } from '../services/towerEnvironmentService';
import RainAlertsPanel from './RainAlertsPanel';
import { FOUR_CLASSES, INDICATORS, classColor } from '../utils/environmentProfile';

const CLASS_LABELS = INDICATORS.risco.classLabels;
const CLASS_TONE = { baixa: 'ok', moderada: 'warning', alta: 'danger', muito_alta: 'critical' };
const CLASS_RADIUS = { baixa: 2.5, moderada: 3, alta: 4, muito_alta: 5 };
const TOP_VISIBLE = 15;

const pct = (value) => `${Math.round((Number(value) || 0) * 100)}%`;

/**
 * Pontos do mapa ([projeto, torre, lat, lon, prob, classe]) filtrados pela linha
 * selecionada e ordenados da menor para a maior probabilidade, para que as torres
 * de risco alto sejam desenhadas por cima.
 */
export function pointsForMap(points = [], selectedProjectId = '') {
  return points
    .filter((p) => Array.isArray(p) && Number.isFinite(p[2]) && Number.isFinite(p[3]))
    .filter((p) => !selectedProjectId || p[0] === selectedProjectId)
    .sort((a, b) => (a[4] || 0) - (b[4] || 0));
}

function RiskPointsLayer({ points, fitKey }) {
  const map = useMap();
  useEffect(() => {
    if (!map || typeof map.addLayer !== 'function' || !points.length) return undefined;
    const renderer = L.canvas({ padding: 0.5 });
    const group = L.layerGroup();
    points.forEach(([projectId, tower, lat, lon, prob, classe]) => {
      L.circleMarker([lat, lon], {
        renderer,
        radius: CLASS_RADIUS[classe] || 2.5,
        stroke: false,
        fillColor: classColor(classe),
        fillOpacity: 0.85,
      })
        .bindTooltip(`${projectId} · T${tower} · ${pct(prob)} (${CLASS_LABELS[classe] || 'sem classe'})`)
        .addTo(group);
    });
    group.addTo(map);
    return () => { map.removeLayer(group); };
  }, [map, points]);

  useEffect(() => {
    if (!map || typeof map.fitBounds !== 'function' || !points.length) return;
    map.fitBounds(points.map((p) => [p[2], p[3]]), { padding: [16, 16], animate: false });
    // fitKey muda so quando a selecao muda: nao recentraliza a cada render
  }, [map, fitKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function ClassBar({ porClasse = {}, total = 0 }) {
  if (!total) return null;
  return (
    <div className="flex h-2 w-full min-w-[80px] overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
      {FOUR_CLASSES.map((classe) => {
        const n = porClasse[classe] || 0;
        if (!n) return null;
        return <span key={classe} style={{ width: `${(n / total) * 100}%`, backgroundColor: classColor(classe) }} />;
      })}
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
      {FOUR_CLASSES.map((classe) => (
        <span key={classe} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: classColor(classe) }} />
          {CLASS_LABELS[classe]}
        </span>
      ))}
    </div>
  );
}

export default function LineRiskOverview({ loader = listTowerRiskOverview, rainLoader = listRainAlerts }) {
  const [state, setState] = useState({ status: 'loading', data: null });
  const [rain, setRain] = useState(null);
  const [selected, setSelected] = useState('');

  useEffect(() => {
    let active = true;
    loader()
      .then((data) => { if (active) setState({ status: 'ready', data }); })
      .catch(() => { if (active) setState({ status: 'error', data: null }); });
    return () => { active = false; };
  }, [loader]);

  // Chuva recente (Fase 8): opcional, falha so esconde o painel de alertas.
  useEffect(() => {
    let active = true;
    rainLoader()
      .then((data) => { if (active) setRain(data); })
      .catch(() => { if (active) setRain(null); });
    return () => { active = false; };
  }, [rainLoader]);

  const data = state.data;
  const mapPoints = useMemo(() => pointsForMap(data?.points, selected), [data, selected]);

  // Falha da rota nao derruba o Dashboard: o card some.
  if (state.status === 'error') return null;

  const header = (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="m-0 text-sm font-bold text-slate-800">Risco de erosão por linha (modelo)</h3>
        <p className="m-0 mt-1 text-xs text-slate-500">
          Chance de uma torre vistoriada ter erosão, estimada pelo modelo estatístico com relevo, solo e cobertura.
          Comparável entre linhas; serve para priorizar vistorias.
        </p>
      </div>
      {data?.model && (
        <Badge tone="neutral">
          Modelo {data.model.version}
          {data.model.trainedAt ? ` · ${new Date(data.model.trainedAt).toLocaleDateString('pt-BR')}` : ''}
        </Badge>
      )}
    </div>
  );

  if (state.status === 'loading') {
    return (
      <Card variant="nested" data-testid="line-risk-overview">
        {header}
        <Skeleton className="h-40 w-full" />
      </Card>
    );
  }

  if (!data.projects.length) {
    return (
      <Card variant="nested" data-testid="line-risk-overview">
        {header}
        <EmptyState
          icon="mountain"
          title="Risco ainda não calculado"
          description="O modelo de risco por torre ainda não foi aplicado às linhas. Depois do treino, o ranking e o mapa aparecem aqui."
          action={null}
        />
      </Card>
    );
  }

  const selectedProject = data.projects.find((p) => p.projectId === selected);
  const topRows = (selected ? data.top.filter((t) => t.projectId === selected) : data.top).slice(0, TOP_VISIBLE);

  return (
    <Card variant="nested" data-testid="line-risk-overview">
      {header}
      <RainAlertsPanel rain={rain} selected={selected} onSelectProject={setSelected} />
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-xs" data-testid="line-risk-table">
            <thead className="sticky top-0 bg-app-surfaceMuted text-left text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Linha</th>
                <th className="px-3 py-2 font-semibold text-right">Torres</th>
                <th className="px-3 py-2 font-semibold text-right">Alta + muito alta</th>
                <th className="px-3 py-2 font-semibold text-right">Média</th>
                <th className="px-3 py-2 font-semibold text-right">Máx.</th>
                <th className="px-3 py-2 font-semibold text-right">Erosões</th>
                <th className="px-3 py-2 font-semibold">Distribuição</th>
              </tr>
            </thead>
            <tbody>
              {data.projects.map((p) => {
                const isSelected = p.projectId === selected;
                return (
                  <tr
                    key={p.projectId}
                    className={`border-t border-slate-100 ${isSelected ? 'bg-brand-50' : 'hover:bg-slate-50'}`}
                    data-testid={`line-risk-row-${p.projectId}`}
                  >
                    <td className="px-3 py-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="!min-h-0 !px-1 !py-0.5 text-left"
                        aria-pressed={isSelected ? 'true' : 'false'}
                        title={p.nome}
                        onClick={() => setSelected(isSelected ? '' : p.projectId)}
                      >
                        <span className="font-semibold text-slate-800">{p.projectId}</span>
                      </Button>
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{p.comRisco}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {p.altas} <span className="text-slate-400">({pct(p.pctAltas)})</span>
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{pct(p.probMedia)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{pct(p.probMax)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{p.erosoes}</td>
                    <td className="px-3 py-1.5"><ClassBar porClasse={p.porClasse} total={p.comRisco} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-2">
          <div className="h-[360px] overflow-hidden rounded-lg border border-slate-200" data-testid="line-risk-map">
            <MapContainer center={[-22, -45]} zoom={6} scrollWheelZoom={false} preferCanvas className="h-full w-full">
              <LayersControl position="topright">
                <LayersControl.BaseLayer checked name="Mapa padrão">
                  <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                </LayersControl.BaseLayer>
                <LayersControl.BaseLayer name="Relevo">
                  <TileLayer
                    attribution="Map data: &copy; OpenTopoMap contributors, SRTM | &copy; OpenStreetMap contributors"
                    url="https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png"
                  />
                </LayersControl.BaseLayer>
              </LayersControl>
              <RiskPointsLayer points={mapPoints} fitKey={selected || 'all'} />
            </MapContainer>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Legend />
            <span className="text-xs text-slate-500" data-testid="line-risk-map-count">
              {mapPoints.length} torres{selectedProject ? ` em ${selectedProject.projectId}` : ''}
            </span>
          </div>
          {selectedProject && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-app-surfaceMuted px-3 py-2 text-xs text-slate-600">
              <span className="truncate">{selectedProject.nome}</span>
              <Button variant="outline" size="sm" onClick={() => setSelected('')}>
                <AppIcon name="close" className="h-4 w-4" aria-hidden="true" />
                Todas as linhas
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className="mt-4">
        <h4 className="m-0 mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
          Torres de maior risco{selectedProject ? ` em ${selectedProject.projectId}` : ''}
        </h4>
        {topRows.length ? (
          <div className="overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-xs" data-testid="line-risk-top">
              <thead className="bg-app-surfaceMuted text-left text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Linha</th>
                  <th className="px-3 py-2 font-semibold">Torre</th>
                  <th className="px-3 py-2 font-semibold text-right">Probabilidade</th>
                  <th className="px-3 py-2 font-semibold">Classe</th>
                  <th className="px-3 py-2 font-semibold">Por quê</th>
                </tr>
              </thead>
              <tbody>
                {topRows.map((t) => (
                  <tr key={`${t.projectId}-${t.towerNumber}`} className="border-t border-slate-100">
                    <td className="px-3 py-1.5 font-semibold text-slate-800">{t.projectId}</td>
                    <td className="px-3 py-1.5 tabular-nums">T{t.towerNumber}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{pct(t.probabilidade)}</td>
                    <td className="px-3 py-1.5">
                      <Badge tone={CLASS_TONE[t.classe] || 'neutral'}>{CLASS_LABELS[t.classe] || '—'}</Badge>
                    </td>
                    <td className="px-3 py-1.5 text-slate-600">
                      {(t.motivos || []).map((m) => m?.texto).filter(Boolean).slice(0, 2).join('; ') || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="m-0 text-xs text-slate-500">Nenhuma torre entre as de maior risco nesta linha.</p>
        )}
      </div>
    </Card>
  );
}
