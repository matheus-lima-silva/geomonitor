import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CircleMarker, LayersControl, MapContainer, Polyline, Popup, TileLayer, useMap,
} from 'react-leaflet';
import AppIcon from '../../../components/AppIcon';
import {
  Badge, Button, EmptyState, Modal, RangeSlider, Select, Skeleton,
} from '../../../components/ui';
import { useOptionalToast } from '../../../context/ToastContext';
import { triggerBlobDownload } from '../../reports/utils/reportUtils';
import { listRainAlerts, listTowerEnvironment, listTowerRisk } from '../services/towerEnvironmentService';
import EnvironmentProfileChart from './EnvironmentProfileChart';
import {
  INDICATORS, buildProfileRows, classColor, coverage, erosionsByTower, lineSegments, rankByRisk, soilColor, soilSegments, summarizeBySoil,
} from '../utils/environmentProfile';
import { buildFigureSvg, figureFileName, svgToPngBlob } from '../utils/environmentFigure';

const SOURCES = 'Fontes: Embrapa Solos 2024 (erodibilidade, CC BY-NC), IBGE Pedologia 1:250.000, Copernicus DEM GLO-30, MapBiomas Col. 11, REDB-BR, ANA BHO 6. Índices relativos, para priorizar vistorias.';

const TIPO_LABELS = {
  laminar: 'laminar', sulco: 'sulco', ravina: 'ravina', vocoroca: 'voçoroca', movimento_massa: 'movimento de massa',
};

function formatDate(iso) {
  if (!iso) return '';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR');
}

/** Data de referencia da chuva, para o texto do modal e o rodape da figura. */
export function rainNote(rain) {
  if (!rain?.hoje) return '';
  const atualizado = rain.atualizadoEm
    ? ` (atualizada em ${formatDate(rain.atualizadoEm)} ${new Date(rain.atualizadoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })})`
    : '';
  return `Chuva observada até ${formatDate(rain.hoje)} e previsão de 3 dias, Open-Meteo${atualizado}.`;
}

function FitToRows({ rows, fitKey }) {
  const map = useMap();
  const last = useRef(null);
  useEffect(() => {
    if (!map || !rows.length || last.current === fitKey) return;
    last.current = fitKey;
    map.fitBounds(rows.map((r) => [r.latitude, r.longitude]), { padding: [20, 20], animate: false });
  }, [map, rows, fitKey]);
  return null;
}

function FocusTower({ focus }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !focus) return;
    map.setView([focus.latitude, focus.longitude], 16, { animate: true });
  }, [map, focus]);
  return null;
}

const pct = (v) => (v === null ? '—' : `${Math.round(v * 100)}%`);

const RISK_TONES = { baixa: 'ok', moderada: 'warning', alta: 'danger', muito_alta: 'critical' };

const auc = (v) => (typeof v === 'number' ? v.toFixed(2).replace('.', ',') : '—');

function modelSummary(model) {
  if (!model) return '';
  const m = model.metrics || {};
  const base = `Calibrado em ${m.torres ?? '?'} torres vistoriadas (${m.comErosao ?? '?'} com erosão, ${m.empreendimentos ?? '?'} linhas), validado deixando cada linha de fora.`;
  if (model.escolhido === 'completo') {
    return `Modelo completo (RUSLE, relevo, solo, uso e drenagem). ${base} AUC ${auc(m.completo?.aucGeral)}; dentro da linha ${auc(m.completo?.aucDentroDoEmpreendimento)}.`;
  }
  return `Modelo só com o índice RUSLE: o modelo com todos os atributos ainda não ganhou dele (dentro da linha ${auc(m.completo?.aucDentroDoEmpreendimento)} contra ${auc(m.rusle?.aucDentroDoEmpreendimento)}). ${base} Treinar de novo quando entrarem vistorias.`;
}

/**
 * Meio fisico ao longo da linha (cadastro do empreendimento): mapa e perfil com
 * erodibilidade (K), suscetibilidade (RUSLE), risco de solapamento de margem e
 * declividade por torre, e as erosoes cadastradas. Somente leitura.
 */
export default function ProjectEnvironmentModal({ project, erosions = [], onClose }) {
  const [state, setState] = useState({ status: 'idle', items: [], risk: [], rain: null, model: null, error: '' });
  const [indicatorKey, setIndicatorKey] = useState('risco');
  const [focus, setFocus] = useState(null);
  const [range, setRange] = useState(null);
  const mapBoxRef = useRef(null);
  const chartBoxRef = useRef(null);
  const { show } = useOptionalToast();
  const focusTower = (r) => {
    setFocus({ latitude: r.latitude, longitude: r.longitude, numero: r.numero });
    mapBoxRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  };
  const projectId = project?.id;

  const load = () => {
    if (!projectId) return;
    setState({ status: 'loading', items: [], risk: [], rain: null, model: null, error: '' });
    setFocus(null);
    setRange(null);
    // risco e chuva sao opcionais: sem eles a ilustracao continua com os outros indicadores
    const risk = listTowerRisk(projectId).catch(() => ({ items: [], model: null }));
    const rain = listRainAlerts(projectId).catch(() => null);
    Promise.all([listTowerEnvironment(projectId), risk, rain])
      .then(([items, r, chuva]) => setState({ status: 'ready', items, risk: r.items, rain: chuva, model: r.model, error: '' }))
      .catch((error) => setState({ status: 'error', items: [], risk: [], rain: null, model: null, error: error?.message || 'Falha ao carregar o meio físico.' }));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [projectId]);

  const allRows = useMemo(
    () => buildProfileRows(project, state.items, state.risk, state.rain?.towers || []),
    [project, state.items, state.risk, state.rain],
  );
  // Recorte por trecho (indices na ordem da linha). Sem recorte = linha inteira.
  const lastIdx = Math.max(0, allRows.length - 1);
  const [from, to] = range && range[1] <= lastIdx ? range : [0, lastIdx];
  const isCropped = from > 0 || to < lastIdx;
  const rows = useMemo(() => allRows.slice(from, to + 1), [allRows, from, to]);
  const erosionMap = useMemo(() => erosionsByTower(erosions, projectId), [erosions, projectId]);
  const segments = useMemo(() => soilSegments(rows), [rows]);
  const resumo = useMemo(() => summarizeBySoil(rows, erosionMap), [rows, erosionMap]);
  const cov = useMemo(() => coverage(allRows), [allRows]);
  const ranking = useMemo(() => rankByRisk(rows, 15), [rows]);
  const segmentPairs = useMemo(() => lineSegments(rows), [rows]);
  const indicatorKeys = Object.keys(INDICATORS).filter((key) => (
    (key !== 'risco' || cov.comRisco > 0) && (key !== 'chuva' || cov.comChuva > 0)
  ));
  const activeKey = indicatorKeys.includes(indicatorKey) ? indicatorKey : 'erodibilidade';
  const indicator = INDICATORS[activeKey];

  if (!project) return null;

  const erosionPoints = rows.filter((r) => erosionMap.has(r.numero));
  const presentClasses = indicator.classes.filter((c) => rows.some((r) => indicator.classOf(r) === c));
  const presentSoils = [...new Set(rows.map((r) => r.soloOrdem).filter(Boolean))];
  const soilName = (s) => resumo.find((r) => r.ordem === s)?.label || s;
  const trechoLabel = rows.length ? `Trecho T${rows[0].numero} a T${rows[rows.length - 1].numero}` : '';

  // Figura para relatorio: perfil + titulo + trecho + legenda + fontes.
  const buildFigure = () => {
    const chart = chartBoxRef.current?.querySelector('svg');
    if (!chart) return null;
    return buildFigureSvg({
      title: `Meio físico — ${project.nome || projectId}`,
      subtitle: `${isCropped ? trechoLabel : `Linha inteira (${rows.length} torres)`} · Indicador: ${indicator.label}`,
      chartViewBox: chart.getAttribute('viewBox'),
      chartMarkup: chart.innerHTML,
      legend: [
        { heading: `${indicator.label}:` },
        ...presentClasses.map((c) => ({ color: classColor(c), label: indicator.classLabels[c] })),
        { heading: 'Solo:' },
        ...presentSoils.map((s) => ({ color: soilColor(s), label: soilName(s) })),
        { color: '#0f172a', label: 'erosão cadastrada', shape: 'triangle' },
      ],
      notes: [indicator.nota, activeKey === 'chuva' ? rainNote(state.rain) : null, SOURCES].filter(Boolean),
    });
  };
  const fileMeta = {
    projectId, from: isCropped ? rows[0]?.numero : null, to: isCropped ? rows[rows.length - 1]?.numero : null, indicatorKey: activeKey,
  };
  const exportSvg = () => {
    const svg = buildFigure();
    if (!svg) return;
    triggerBlobDownload(figureFileName(fileMeta, 'svg'), new Blob([svg], { type: 'image/svg+xml' }));
  };
  const exportPng = async () => {
    const svg = buildFigure();
    if (!svg) return;
    try {
      triggerBlobDownload(figureFileName(fileMeta, 'png'), await svgToPngBlob(svg));
    } catch (error) {
      show(error?.message || 'Falha ao gerar a imagem.', 'error');
    }
  };

  return (
    <Modal
      open={Boolean(project)}
      onClose={onClose}
      title={`Meio físico — ${project.nome || projectId}`}
      subtitle="Erodibilidade, suscetibilidade à erosão e drenagem por torre, ao longo da linha."
      icon="mountain"
      size="2xl"
      footer={<Button variant="secondary" onClick={onClose}>Fechar</Button>}
    >
      {state.status === 'loading' || state.status === 'idle' ? (
        <div className="flex flex-col gap-3" data-testid="environment-loading">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : null}

      {state.status === 'error' ? (
        <EmptyState
          icon="alert"
          title="Não foi possível carregar o meio físico"
          description={state.error}
          action={<Button size="sm" variant="primary" onClick={load}><AppIcon name="refresh" />Tentar de novo</Button>}
        />
      ) : null}

      {state.status === 'ready' && cov.comMeioFisico === 0 ? (
        <EmptyState
          icon="mountain"
          title="Meio físico ainda não calculado"
          description="As torres deste empreendimento ainda não têm relevo, solo e drenagem calculados. Rode o cálculo do meio físico (scripts computeTower*) para ver a ilustração."
        />
      ) : null}

      {state.status === 'ready' && cov.comMeioFisico > 0 ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-72">
              <Select id="environment-indicator" label="Indicador" value={activeKey} onChange={(e) => setIndicatorKey(e.target.value)}>
                {indicatorKeys.map((key) => <option key={key} value={key}>{INDICATORS[key].label}</option>)}
              </Select>
            </div>
            <div className="flex flex-wrap gap-2 pb-1" data-testid="environment-coverage">
              <Badge tone="neutral">{`${cov.torres} torres`}</Badge>
              <Badge tone={cov.comK === cov.torres ? 'ok' : 'warning'}>{`K em ${cov.comK}`}</Badge>
              <Badge tone={cov.comRusle === cov.torres ? 'ok' : 'warning'}>{`RUSLE em ${cov.comRusle}`}</Badge>
              <Badge tone={cov.comDrenagem === cov.torres ? 'ok' : 'warning'}>{`Drenagem em ${cov.comDrenagem}`}</Badge>
              <Badge tone={cov.comRisco === cov.torres ? 'ok' : 'warning'}>{`Risco em ${cov.comRisco}`}</Badge>
              <Badge tone="neutral">{`${erosionPoints.length} torre(s) com erosão cadastrada${isCropped ? ' no trecho' : ''}`}</Badge>
            </div>
            <div className="ml-auto flex gap-2 pb-1">
              <Button size="sm" variant="outline" onClick={exportPng}>
                <AppIcon name="download" className="w-4 h-4" aria-hidden="true" />
                Baixar PNG
              </Button>
              <Button size="sm" variant="ghost" onClick={exportSvg}>
                <AppIcon name="download" className="w-4 h-4" aria-hidden="true" />
                SVG
              </Button>
            </div>
          </div>
          {allRows.length > 2 ? (
            <div className="flex flex-col gap-1" data-testid="environment-range">
              <RangeSlider
                label="Trecho (de/até torre)"
                ariaLabel="Trecho da linha"
                min={0}
                max={lastIdx}
                value={[from, to]}
                onChange={setRange}
                formatLabel={(i) => `T${allRows[i]?.numero ?? ''}`}
              />
              {isCropped ? (
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <span data-testid="environment-range-label">{`${trechoLabel} (${rows.length} de ${allRows.length} torres)`}</span>
                  <Button size="sm" variant="ghost" onClick={() => setRange(null)}>Linha inteira</Button>
                </div>
              ) : null}
            </div>
          ) : null}
          {cov.comRusle < cov.torres && (activeKey === 'rusle' || activeKey === 'risco') ? (
            <p className="m-0 text-xs text-warning" data-testid="environment-rusle-warning">
              {`A RUSLE ainda falta em ${cov.torres - cov.comRusle} torre(s): ela depende do uso do solo do MapBiomas, importado pelo Earth Engine.`}
            </p>
          ) : null}

          <div ref={mapBoxRef} className="h-80 w-full overflow-hidden rounded-xl border border-slate-200" data-testid="environment-map">
            <MapContainer center={[rows[0].latitude, rows[0].longitude]} zoom={9} className="h-full w-full" scrollWheelZoom>
              <LayersControl position="topright">
                <LayersControl.BaseLayer checked name="Topográfico">
                  <TileLayer
                    attribution="Esri, HERE, Garmin, USGS, colaboradores do OpenStreetMap"
                    url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"
                    maxZoom={18}
                  />
                </LayersControl.BaseLayer>
                <LayersControl.BaseLayer name="Satélite">
                  <TileLayer
                    attribution="Imagens: Esri, Maxar, Earthstar Geographics"
                    url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                    maxZoom={19}
                    maxNativeZoom={18}
                  />
                </LayersControl.BaseLayer>
              </LayersControl>
              <FitToRows rows={rows} fitKey={`${projectId}:${from}-${to}`} />
              <FocusTower focus={focus} />
              {segmentPairs.map(([a, b]) => (
                <Polyline
                  key={`seg-${a.numero}-${b.numero}`}
                  positions={[[a.latitude, a.longitude], [b.latitude, b.longitude]]}
                  pathOptions={{ color: classColor(indicator.classOf(a)), weight: 6, opacity: 0.95 }}
                />
              ))}
              {erosionPoints.map((r) => (
                <CircleMarker key={`er-${r.numero}`} center={[r.latitude, r.longitude]} radius={7} pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#0f172a', fillOpacity: 1 }}>
                  <Popup>
                    <strong>{`Torre ${r.numero}`}</strong>
                    {(erosionMap.get(r.numero) || []).map((e) => (
                      <div key={e.id}>
                        {`${e.id || 'Erosão'}: ${(Array.isArray(e.tiposFeicao) ? e.tiposFeicao : []).map((t) => TIPO_LABELS[t] || t).join(', ') || 'tipo não informado'}`}
                      </div>
                    ))}
                  </Popup>
                </CircleMarker>
              ))}
            </MapContainer>
          </div>

          <div ref={chartBoxRef} className="rounded-xl border border-slate-200 bg-white p-3">
            <EnvironmentProfileChart rows={rows} indicatorKey={activeKey} erosionMap={erosionMap} segments={segments} />
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600" data-testid="environment-legend">
            <span className="font-semibold text-slate-700">{indicator.label}:</span>
            {presentClasses.map((c) => (
              <span key={c} className="inline-flex items-center gap-1.5">
                <svg width="14" height="14" aria-hidden="true"><rect width="14" height="14" rx="3" fill={classColor(c)} /></svg>
                {indicator.classLabels[c]}
              </span>
            ))}
            <span className="font-semibold text-slate-700 ml-2">Solo:</span>
            {presentSoils.map((s) => (
              <span key={s} className="inline-flex items-center gap-1.5">
                <svg width="14" height="14" aria-hidden="true"><rect width="14" height="14" rx="3" fill={soilColor(s)} /></svg>
                {soilName(s)}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <svg width="14" height="14" aria-hidden="true"><path d="M7,1 L13,13 L1,13 Z" fill="#0f172a" /></svg>
              erosão cadastrada
            </span>
          </div>
          <p className="m-0 text-xs text-slate-500">{indicator.nota}</p>
          {activeKey === 'chuva' && rainNote(state.rain) ? (
            <p className="m-0 text-xs text-slate-500" data-testid="environment-rain-note">{rainNote(state.rain)}</p>
          ) : null}

          {ranking.length ? (
            <div className="flex flex-col gap-2" data-testid="environment-risk-ranking">
              <h3 className="m-0 text-sm font-semibold text-slate-800">Torres prioritárias para vistoria</h3>
              <p className="m-0 text-xs text-slate-500" data-testid="environment-risk-model">{modelSummary(state.model)}</p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-slate-200">
                      <th className="py-2 pr-3">Torre</th>
                      <th className="py-2 pr-3">Chance de erosão</th>
                      <th className="py-2 pr-3">Classe</th>
                      <th className="py-2 pr-3">Na linha</th>
                      <th className="py-2 pr-3">Motivos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ranking.map((r) => (
                      <tr key={`rk-${r.numero}`} className="border-b border-slate-100 align-top">
                        <td className="py-1.5 pr-3">
                          <Button size="sm" variant="ghost" onClick={() => focusTower(r)} aria-label={`Ver a torre ${r.numero} no mapa`}>
                            <AppIcon name="map-pin" className="w-4 h-4" aria-hidden="true" />
                            {`T${r.numero}`}
                          </Button>
                        </td>
                        <td className="py-2 pr-3">{`${Math.round(r.riscoProbabilidade * 100)}%`}</td>
                        <td className="py-2 pr-3"><Badge tone={RISK_TONES[r.riscoClasse] || 'neutral'}>{INDICATORS.risco.classLabels[r.riscoClasse] || '—'}</Badge></td>
                        <td className="py-2 pr-3">{r.riscoPercentil === null ? '—' : `top ${Math.max(1, 100 - r.riscoPercentil)}%`}</td>
                        <td className="py-2 pr-3 text-xs text-slate-600">{r.riscoMotivos.length ? r.riscoMotivos.join('; ') : 'índice RUSLE alto no conjunto, sem fator isolado'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="environment-soil-summary">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-slate-200">
                  <th className="py-2 pr-3">Solo</th>
                  <th className="py-2 pr-3">Torres</th>
                  <th className="py-2 pr-3">K mediano</th>
                  <th className="py-2 pr-3">K alto ou muito alto</th>
                  <th className="py-2 pr-3">Declividade média</th>
                  <th className="py-2 pr-3">RUSLE alta ou muito alta</th>
                  <th className="py-2 pr-3">Erosões cadastradas</th>
                </tr>
              </thead>
              <tbody>
                {resumo.map((r) => (
                  <tr key={r.ordem} className="border-b border-slate-100">
                    <td className="py-2 pr-3">
                      <span className="inline-flex items-center gap-2">
                        <svg width="10" height="10" aria-hidden="true"><rect width="10" height="10" rx="2" fill={soilColor(r.ordem)} /></svg>
                        {r.label}
                      </span>
                    </td>
                    <td className="py-2 pr-3">{r.torres}</td>
                    <td className="py-2 pr-3">{r.kMediano === null ? '—' : r.kMediano.toFixed(3)}</td>
                    <td className="py-2 pr-3">{pct(r.pctKAlto)}</td>
                    <td className="py-2 pr-3">{r.declividadeMedia === null ? '—' : `${r.declividadeMedia.toFixed(1)}°`}</td>
                    <td className="py-2 pr-3">{pct(r.pctRusleAlta)}</td>
                    <td className="py-2 pr-3">{r.erosoes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="m-0 text-[11px] text-slate-400">{SOURCES}</p>
        </div>
      ) : null}
    </Modal>
  );
}
