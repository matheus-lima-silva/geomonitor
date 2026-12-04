// Risco dinamico (Fase 8): torres de risco alto que pegaram chuva forte nos
// ultimos 7 dias ("vistoriar apos evento") ou com evento previsto nos proximos 3.
// Fica dentro do card de risco do Dashboard (LineRiskOverview).
import { Badge, Button } from '../../../components/ui';
import { INDICATORS } from '../utils/environmentProfile';

const RISK_LABELS = INDICATORS.risco.classLabels;
const RISK_TONE = { baixa: 'ok', moderada: 'warning', alta: 'danger', muito_alta: 'critical' };
const ALERT = {
  vistoriar: { label: 'Vistoriar', tone: 'critical' },
  atencao: { label: 'Atenção', tone: 'warning' },
};
const TOP_TOWERS = 10;

const mm = (v) => `${Math.round(Number(v) || 0)} mm`;

export function formatDay(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}` : '';
}

function updatedLabel(rain) {
  if (!rain?.atualizadoEm) return 'Open-Meteo';
  const d = new Date(rain.atualizadoEm);
  if (Number.isNaN(d.getTime())) return 'Open-Meteo';
  return `Open-Meteo, atualizado em ${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

function AlertBadge({ nivel, previsto }) {
  if (nivel) return <Badge tone={ALERT[nivel].tone}>{ALERT[nivel].label}</Badge>;
  if (previsto) return <Badge tone="info">Previsto</Badge>;
  return null;
}

export default function RainAlertsPanel({ rain, selected = '', onSelectProject }) {
  if (!rain) return null;
  const { resumo = {} } = rain;
  const total = (resumo.vistoriar || 0) + (resumo.atencao || 0) + (resumo.previstos || 0);

  if (rain.erro && !rain.atualizadoEm) {
    return (
      <p className="m-0 mb-3 text-xs text-slate-500" data-testid="rain-alerts-unavailable">
        Chuva recente indisponível no momento (Open-Meteo). O alerta de vistoria após evento volta quando a busca funcionar.
      </p>
    );
  }

  if (!total) {
    return (
      <p className="m-0 mb-3 rounded-lg bg-app-surfaceMuted px-3 py-2 text-xs text-slate-600" data-testid="rain-alerts-none">
        Sem evento de chuva relevante nas torres de risco nos últimos 7 dias, nem previsto para os próximos 3 ({updatedLabel(rain)}).
      </p>
    );
  }

  const projects = rain.projects || [];
  const towers = (selected ? rain.towers.filter((t) => t.projectId === selected) : rain.towers).slice(0, TOP_TOWERS);

  return (
    <div className="mb-4 rounded-lg border border-warning-border bg-warning-light p-3" data-testid="rain-alerts">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="m-0 text-sm font-bold text-slate-800">Vistoriar após evento de chuva</h4>
        <div className="flex flex-wrap gap-1.5" data-testid="rain-alerts-summary">
          {resumo.vistoriar ? <Badge tone="critical">{resumo.vistoriar} para vistoriar</Badge> : null}
          {resumo.atencao ? <Badge tone="warning">{resumo.atencao} em atenção</Badge> : null}
          {resumo.previstos ? <Badge tone="info">{resumo.previstos} com evento previsto</Badge> : null}
        </div>
      </div>
      <p className="m-0 mb-2 text-xs text-slate-600">
        Torres de risco alto ou muito alto que pegaram chuva forte (50 mm em 1 dia ou 80 mm em 3 dias; moderada: 30 ou 50 mm)
        nos últimos 7 dias, e as com evento previsto para os próximos 3. Limiares provisórios. {updatedLabel(rain)}.
        {rain.atualizando ? ' Atualizando a chuva…' : ''}
      </p>
      <div className="grid gap-3 xl:grid-cols-2">
        <div className="overflow-auto rounded-lg border border-slate-200 bg-app-surface">
          <table className="w-full text-xs" data-testid="rain-alerts-lines">
            <thead className="bg-app-surfaceMuted text-left text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Linha</th>
                <th className="px-3 py-2 text-right font-semibold">Vistoriar</th>
                <th className="px-3 py-2 text-right font-semibold">Atenção</th>
                <th className="px-3 py-2 text-right font-semibold">Previsto</th>
                <th className="px-3 py-2 text-right font-semibold">Maior chuva em 3 dias</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => {
                const isSelected = p.projectId === selected;
                return (
                  <tr key={p.projectId} className={`border-t border-slate-100 ${isSelected ? 'bg-brand-50' : ''}`}>
                    <td className="px-3 py-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="!min-h-0 !px-1 !py-0.5"
                        aria-pressed={isSelected ? 'true' : 'false'}
                        title={p.nome}
                        onClick={() => onSelectProject?.(isSelected ? '' : p.projectId)}
                      >
                        <span className="font-semibold text-slate-800">{p.projectId}</span>
                      </Button>
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{p.vistoriar || '—'}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{p.atencao || '—'}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{p.previstos || '—'}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {mm(p.maxChuva72h)}
                      {p.dataEvento ? <span className="text-slate-400"> até {formatDay(p.dataEvento)}</span> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="overflow-auto rounded-lg border border-slate-200 bg-app-surface">
          <table className="w-full text-xs" data-testid="rain-alerts-towers">
            <thead className="bg-app-surfaceMuted text-left text-slate-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Torre</th>
                <th className="px-3 py-2 font-semibold">Risco</th>
                <th className="px-3 py-2 text-right font-semibold">Chuva 3 dias</th>
                <th className="px-3 py-2 text-right font-semibold">Previsão</th>
                <th className="px-3 py-2 font-semibold">Alerta</th>
              </tr>
            </thead>
            <tbody>
              {towers.map((t) => (
                <tr key={`${t.projectId}-${t.towerNumber}`} className="border-t border-slate-100">
                  <td className="px-3 py-1.5 font-semibold text-slate-800">{t.projectId} T{t.towerNumber}</td>
                  <td className="px-3 py-1.5">
                    <Badge tone={RISK_TONE[t.classe] || 'neutral'}>{RISK_LABELS[t.classe] || '—'}</Badge>
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{t.chuva ? mm(t.chuva.max72h) : '—'}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{t.chuva ? mm(t.chuva.previsao72h) : '—'}</td>
                  <td className="px-3 py-1.5"><AlertBadge nivel={t.nivel} previsto={t.previsto} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
