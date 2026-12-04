import { useMemo } from 'react';
import {
  INDICATORS, classColor, soilColor, soilLabel,
} from '../utils/environmentProfile';

const W = 1000;
const LEFT = 52;
const RIGHT = 12;
const PW = W - LEFT - RIGHT;
const ELEV_TOP = 18;
const ELEV_H = 120;
const BAR_TOP = ELEV_TOP + ELEV_H + 30;
const BAR_H = 120;
const STRIP_TOP = BAR_TOP + BAR_H + 14;
const STRIP_H = 14;
const STRIP_GAP = 4;
const STRIPS = [
  { key: 'solo', label: 'Solo' },
  { key: 'rusle', label: 'RUSLE' },
  { key: 'solapamento', label: 'Margem' },
];
const AXIS_TOP = STRIP_TOP + STRIPS.length * (STRIP_H + STRIP_GAP) + 4;
const HEIGHT = AXIS_TOP + 26;

function niceMax(value) {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(value));
  const n = value / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
}

/**
 * Perfil do meio fisico ao longo da linha: elevacao (com os trechos de solo ao
 * fundo), barras do indicador escolhido por torre, faixas de solo, RUSLE e risco
 * de solapamento, e as erosoes cadastradas como linhas tracejadas.
 */
export default function EnvironmentProfileChart({ rows, indicatorKey, erosionMap, segments }) {
  const indicator = INDICATORS[indicatorKey];
  const n = rows.length;
  const step = n > 1 ? PW / n : PW;
  const xAt = (i) => LEFT + (i + 0.5) * step;

  const elev = useMemo(() => {
    const values = rows.map((r) => r.elevacaoM).filter((v) => v !== null);
    const max = niceMax(Math.max(...values, 1));
    const yOf = (v) => ELEV_TOP + ELEV_H - (v / max) * ELEV_H;
    const pts = rows.map((r, i) => (r.elevacaoM === null ? null : [xAt(i), yOf(r.elevacaoM)])).filter(Boolean);
    const path = pts.length
      ? `M${pts[0][0]},${ELEV_TOP + ELEV_H} ${pts.map(([x, y]) => `L${x},${y}`).join(' ')} L${pts[pts.length - 1][0]},${ELEV_TOP + ELEV_H} Z`
      : '';
    return { max, path, line: pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ') };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, step]);

  const bars = useMemo(() => {
    const values = rows.map((r) => indicator.valueOf(r)).filter((v) => v !== null);
    const max = niceMax(Math.max(...values, 0));
    return { max, values: rows.map((r) => indicator.valueOf(r)) };
  }, [rows, indicator]);

  const tickEvery = Math.max(1, Math.ceil(n / 12));
  const erosionIdx = rows.map((r, i) => (erosionMap.has(r.numero) ? i : -1)).filter((i) => i >= 0);

  const stripColor = (row, key) => {
    if (key === 'solo') return soilColor(row.soloOrdem);
    if (key === 'rusle') return classColor(row.rusleClasse);
    return classColor(row.solapamentoClasse);
  };

  return (
    <svg
      viewBox={`0 0 ${W} ${HEIGHT}`}
      width="100%"
      role="img"
      aria-label={`Perfil do meio físico ao longo da linha: elevação e ${indicator.label}`}
      className="block"
      data-testid="environment-profile-chart"
    >
      {/* trechos de solo ao fundo da elevacao */}
      {segments.map((s) => (
        <rect
          key={`seg-${s.de}`}
          x={LEFT + s.de * step}
          y={ELEV_TOP}
          width={(s.ate - s.de + 1) * step}
          height={ELEV_H}
          fill={soilColor(s.ordem)}
          opacity={0.12}
        />
      ))}
      <text x={LEFT} y={ELEV_TOP - 6} fontSize="11" fontWeight="600" fill="#334155">Elevação (m) — fundo colorido pelo tipo de solo</text>
      <text x={LEFT - 6} y={ELEV_TOP + 8} fontSize="9" fill="#64748b" textAnchor="end">{elev.max}</text>
      <text x={LEFT - 6} y={ELEV_TOP + ELEV_H} fontSize="9" fill="#64748b" textAnchor="end">0</text>
      {elev.path ? <path d={elev.path} fill="#d6c4aa" opacity={0.85} /> : null}
      {elev.line ? <path d={elev.line} fill="none" stroke="#735537" strokeWidth="1.2" /> : null}
      <rect x={LEFT} y={ELEV_TOP} width={PW} height={ELEV_H} fill="none" stroke="#cbd5e1" />

      <text x={LEFT} y={BAR_TOP - 6} fontSize="11" fontWeight="600" fill="#334155">{indicator.barLabel}</text>
      <text x={LEFT - 6} y={BAR_TOP + 8} fontSize="9" fill="#64748b" textAnchor="end">
        {indicatorKey === 'solapamento' ? '0 m' : indicator.format(bars.max)}
      </text>
      {rows.map((r, i) => {
        const v = bars.values[i];
        if (v === null) return null;
        const h = (v / bars.max) * BAR_H;
        const classe = indicator.classOf(r);
        return (
          <rect key={`b-${r.numero}`} x={LEFT + i * step} y={BAR_TOP + BAR_H - h} width={Math.max(step - 0.2, 0.4)} height={h} fill={classColor(classe)}>
            <title>{`T${r.numero}: ${indicator.classLabels[classe] || 'sem classe'} (${indicator.format(v)})`}</title>
          </rect>
        );
      })}
      <rect x={LEFT} y={BAR_TOP} width={PW} height={BAR_H} fill="none" stroke="#cbd5e1" />

      {/* erosoes cadastradas */}
      {erosionIdx.map((i) => (
        <g key={`e-${i}`}>
          <line x1={xAt(i)} x2={xAt(i)} y1={ELEV_TOP} y2={BAR_TOP + BAR_H} stroke="#0f172a" strokeWidth="0.8" strokeDasharray="3 3" />
          <path d={`M${xAt(i)},${ELEV_TOP + 2} l5,9 h-10 z`} fill="#0f172a">
            <title>{`Erosão cadastrada na T${rows[i].numero}`}</title>
          </path>
        </g>
      ))}

      {STRIPS.map((strip, s) => {
        const y = STRIP_TOP + s * (STRIP_H + STRIP_GAP);
        return (
          <g key={strip.key}>
            <text x={LEFT - 6} y={y + 10.5} fontSize="9" fill="#475569" textAnchor="end">{strip.label}</text>
            {rows.map((r, i) => (
              <rect key={`${strip.key}-${r.numero}`} x={LEFT + i * step} y={y} width={step + 0.3} height={STRIP_H} fill={stripColor(r, strip.key)} />
            ))}
          </g>
        );
      })}
      {segments.filter((s) => (s.ate - s.de + 1) * step > 70).map((s) => (
        <text
          key={`segl-${s.de}`}
          x={LEFT + ((s.de + s.ate + 1) / 2) * step}
          y={STRIP_TOP + 10.5}
          fontSize="9"
          fontWeight="600"
          fill="#ffffff"
          textAnchor="middle"
        >
          {s.ordem === 'AREA_URBANA' ? 'Área urbana' : soilLabel(s.ordem)}
        </text>
      ))}

      {rows.map((r, i) => (i % tickEvery === 0 || i === n - 1 ? (
        <g key={`t-${r.numero}`}>
          <line x1={xAt(i)} x2={xAt(i)} y1={AXIS_TOP} y2={AXIS_TOP + 4} stroke="#94a3b8" />
          <text x={xAt(i)} y={AXIS_TOP + 14} fontSize="9" fill="#64748b" textAnchor="middle">{`T${r.numero}`}</text>
        </g>
      ) : null))}
    </svg>
  );
}
