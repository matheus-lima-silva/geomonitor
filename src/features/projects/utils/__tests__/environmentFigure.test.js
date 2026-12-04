import { describe, expect, it } from 'vitest';
import {
  buildFigureSvg, escapeXml, figureFileName, layoutLegend,
} from '../environmentFigure';

describe('environmentFigure', () => {
  it('escapa texto para XML', () => {
    expect(escapeXml('A & B <C> "d"')).toBe('A &amp; B &lt;C&gt; &quot;d&quot;');
  });

  it('quebra a legenda em linhas quando passa da largura', () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ color: '#000', label: `classe numero ${i}` }));
    const { rows, items: placed } = layoutLegend(items, 400);
    expect(rows).toBeGreaterThan(1);
    expect(placed[0]).toMatchObject({ x: 0, row: 0 });
    expect(placed.every((p) => p.x + 10 <= 400)).toBe(true);
  });

  it('monta o SVG com titulo, perfil embutido, legenda e notas', () => {
    const svg = buildFigureSvg({
      title: 'Meio físico — LT <X>',
      subtitle: 'Trecho T1 a T9 · Indicador: RUSLE',
      chartViewBox: '0 0 1000 400',
      chartMarkup: '<rect id="grafico" width="10" height="10"/>',
      legend: [{ heading: 'RUSLE:' }, { color: '#f00', label: 'Alta' }, { color: '#000', label: 'erosão', shape: 'triangle' }],
      notes: ['Fontes: teste'],
    });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('LT &lt;X&gt;');
    expect(svg).toContain('viewBox="0 0 1000 400"><rect id="grafico"');
    expect(svg).toContain('>Alta</text>');
    expect(svg).toMatch(/<path d="M[\d.]+,[\d.]+ L/);
    expect(svg).toContain('Fontes: teste');
    const height = Number(/height="(\d+)"/.exec(svg)[1]);
    expect(height).toBeGreaterThan(400);
  });

  it('nome de arquivo sem acento nem espaco, com o trecho quando recortado', () => {
    expect(figureFileName({ projectId: 'LT São José', indicatorKey: 'risco' }, 'png')).toBe('meio-fisico_LT-Sao-Jose_risco.png');
    expect(figureFileName({ projectId: 'ARAPCA', from: '1', to: '0A', indicatorKey: 'rusle' }, 'svg')).toBe('meio-fisico_ARAPCA_T1-T0A_rusle.svg');
  });
});
