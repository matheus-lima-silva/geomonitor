import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CircleMarker, LayersControl, MapContainer, Polyline, Popup, TileLayer, useMap,
} from 'react-leaflet';
import AppIcon from '../../../components/AppIcon';
import {
  Badge, Button, EmptyState, Modal, Select, Skeleton,
} from '../../../components/ui';
import { listTowerEnvironment } from '../services/towerEnvironmentService';
import EnvironmentProfileChart from './EnvironmentProfileChart';
import {
  INDICATORS, buildProfileRows, classColor, coverage, erosionsByTower, soilColor, soilSegments, summarizeBySoil,
} from '../utils/environmentProfile';

const TIPO_LABELS = {
  laminar: 'laminar', sulco: 'sulco', ravina: 'ravina', vocoroca: 'voçoroca', movimento_massa: 'movimento de massa',
};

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

const pct = (v) => (v === null ? '—' : `${Math.round(v * 100)}%`);

/**
 * Meio fisico ao longo da linha (cadastro do empreendimento): mapa e perfil com
 * erodibilidade (K), suscetibilidade (RUSLE), risco de solapamento de margem e
 * declividade por torre, e as erosoes cadastradas. Somente leitura.
 */
export default function ProjectEnvironmentModal({ project, erosions = [], onClose }) {
  const [state, setState] = useState({ status: 'idle', items: [], error: '' });
  const [indicatorKey, setIndicatorKey] = useState('erodibilidade');
  const projectId = project?.id;

  const load = () => {
    if (!projectId) return;
    setState({ status: 'loading', items: [], error: '' });
    listTowerEnvironment(projectId)
      .then((items) => setState({ status: 'ready', items, error: '' }))
      .catch((error) => setState({ status: 'error', items: [], error: error?.message || 'Falha ao carregar o meio físico.' }));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [projectId]);

  const rows = useMemo(() => buildProfileRows(project, state.items), [project, state.items]);
  const erosionMap = useMemo(() => erosionsByTower(erosions, projectId), [erosions, projectId]);
  const segments = useMemo(() => soilSegments(rows), [rows]);
  const resumo = useMemo(() => summarizeBySoil(rows, erosionMap), [rows, erosionMap]);
  const cov = useMemo(() => coverage(rows), [rows]);
  const indicator = INDICATORS[indicatorKey];

  if (!project) return null;

  const erosionPoints = rows.filter((r) => erosionMap.has(r.numero));
  const presentClasses = indicator.classes.filter((c) => rows.some((r) => indicator.classOf(r) === c));
  const presentSoils = [...new Set(rows.map((r) => r.soloOrdem).filter(Boolean))];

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
              <Select id="environment-indicator" label="Indicador" value={indicatorKey} onChange={(e) => setIndicatorKey(e.target.value)}>
                {Object.entries(INDICATORS).map(([key, ind]) => <option key={key} value={key}>{ind.label}</option>)}
              </Select>
            </div>
            <div className="flex flex-wrap gap-2 pb-1" data-testid="environment-coverage">
              <Badge tone="neutral">{`${cov.torres} torres`}</Badge>
              <Badge tone={cov.comK === cov.torres ? 'ok' : 'warning'}>{`K em ${cov.comK}`}</Badge>
              <Badge tone={cov.comRusle === cov.torres ? 'ok' : 'warning'}>{`RUSLE em ${cov.comRusle}`}</Badge>
              <Badge tone={cov.comDrenagem === cov.torres ? 'ok' : 'warning'}>{`Drenagem em ${cov.comDrenagem}`}</Badge>
              <Badge tone="neutral">{`${erosionPoints.length} torre(s) com erosão cadastrada`}</Badge>
            </div>
          </div>
          {cov.comRusle < cov.torres && indicatorKey === 'rusle' ? (
            <p className="m-0 text-xs text-warning" data-testid="environment-rusle-warning">
              {`A RUSLE ainda falta em ${cov.torres - cov.comRusle} torre(s): ela depende do uso do solo do MapBiomas, importado pelo Earth Engine.`}
            </p>
          ) : null}

          <div className="h-80 w-full overflow-hidden rounded-xl border border-slate-200" data-testid="environment-map">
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
              <FitToRows rows={rows} fitKey={projectId} />
              {rows.slice(1).map((r, i) => (
                <Polyline
                  key={`seg-${rows[i].numero}-${r.numero}`}
                  positions={[[rows[i].latitude, rows[i].longitude], [r.latitude, r.longitude]]}
                  pathOptions={{ color: classColor(indicator.classOf(rows[i])), weight: 6, opacity: 0.95 }}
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

          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <EnvironmentProfileChart rows={rows} indicatorKey={indicatorKey} erosionMap={erosionMap} segments={segments} />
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
                {resumo.find((r) => r.ordem === s)?.label || s}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <svg width="14" height="14" aria-hidden="true"><path d="M7,1 L13,13 L1,13 Z" fill="#0f172a" /></svg>
              erosão cadastrada
            </span>
          </div>
          <p className="m-0 text-xs text-slate-500">{indicator.nota}</p>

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
          <p className="m-0 text-[11px] text-slate-400">
            Fontes: Embrapa Solos 2024 (erodibilidade, CC BY-NC), IBGE Pedologia 1:250.000, Copernicus DEM GLO-30, MapBiomas Col. 11, REDB-BR, ANA BHO 6. Índices relativos, para priorizar vistorias.
          </p>
        </div>
      ) : null}
    </Modal>
  );
}
