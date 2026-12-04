// Figura do meio fisico para relatorio: compoe o perfil (SVG do grafico) com
// titulo, trecho, legenda e fontes num SVG unico, e converte para PNG. Sem
// dependencia nova: SVG montado como texto e rasterizado num <canvas>.

const FIG_W = 1000;
const PAD = 16;
const TITLE_H = 46;
const LEGEND_ROW_H = 18;
const FONT = 'Inter, Segoe UI, Arial, sans-serif';

export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Largura aproximada de um texto (px) para quebrar a legenda em linhas. */
function textWidth(text, fontSize) {
  return String(text).length * fontSize * 0.56;
}

/**
 * Distribui os itens da legenda em linhas ({ x, row }) dentro da largura util.
 * Grupos (`{ heading }`) entram como texto em negrito antes dos seus itens.
 */
export function layoutLegend(items, width = FIG_W - 2 * PAD) {
  const placed = [];
  let x = 0;
  let row = 0;
  items.forEach((item) => {
    const w = item.heading
      ? textWidth(item.heading, 11) + 8
      : 14 + 6 + textWidth(item.label, 11) + 14;
    if (x > 0 && x + w > width) {
      x = 0;
      row += 1;
    }
    placed.push({ ...item, x, row });
    x += w;
  });
  return { items: placed, rows: placed.length ? row + 1 : 0 };
}

/**
 * SVG completo da figura.
 * @param {object} p
 * @param {string} p.title         ex.: "Meio fisico — LT ARAPCA"
 * @param {string} p.subtitle      ex.: "Trecho T1 a T120 · Indicador: Risco de erosao"
 * @param {string} p.chartViewBox  viewBox do grafico do perfil ("0 0 1000 380")
 * @param {string} p.chartMarkup   innerHTML do <svg> do perfil
 * @param {Array}  p.legend        [{ heading } | { color, label, shape?: 'triangle' }]
 * @param {string[]} p.notes       linhas de rodape (fontes, nota do indicador)
 */
export function buildFigureSvg({ title, subtitle, chartViewBox, chartMarkup, legend = [], notes = [] }) {
  const [, , vbW, vbH] = String(chartViewBox || '0 0 1000 380').split(/\s+/).map(Number);
  const chartW = FIG_W - 2 * PAD;
  const chartH = Math.round((chartW * (vbH || 380)) / (vbW || 1000));
  const chartTop = PAD + TITLE_H;
  const legendTop = chartTop + chartH + 14;
  const legendLayout = layoutLegend(legend, chartW);
  const notesTop = legendTop + legendLayout.rows * LEGEND_ROW_H + 10;
  const height = notesTop + notes.length * 15 + PAD;

  const legendMarkup = legendLayout.items.map((item) => {
    const x = PAD + item.x;
    const y = legendTop + item.row * LEGEND_ROW_H;
    if (item.heading) {
      return `<text x="${x}" y="${y + 11}" font-size="11" font-weight="600" fill="#334155">${escapeXml(item.heading)}</text>`;
    }
    const swatch = item.shape === 'triangle'
      ? `<path d="M${x + 7},${y} L${x + 14},${y + 13} L${x},${y + 13} Z" fill="${escapeXml(item.color)}"/>`
      : `<rect x="${x}" y="${y}" width="14" height="14" rx="3" fill="${escapeXml(item.color)}"/>`;
    return `${swatch}<text x="${x + 20}" y="${y + 11}" font-size="11" fill="#475569">${escapeXml(item.label)}</text>`;
  }).join('');

  const notesMarkup = notes.map((line, i) => (
    `<text x="${PAD}" y="${notesTop + i * 15 + 10}" font-size="10" fill="#64748b">${escapeXml(line)}</text>`
  )).join('');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${FIG_W}" height="${height}" viewBox="0 0 ${FIG_W} ${height}" font-family="${FONT}">`,
    `<rect width="${FIG_W}" height="${height}" fill="#ffffff"/>`,
    `<text x="${PAD}" y="${PAD + 16}" font-size="17" font-weight="700" fill="#0f172a">${escapeXml(title)}</text>`,
    `<text x="${PAD}" y="${PAD + 36}" font-size="12" fill="#475569">${escapeXml(subtitle)}</text>`,
    `<svg x="${PAD}" y="${chartTop}" width="${chartW}" height="${chartH}" viewBox="${escapeXml(chartViewBox)}">${chartMarkup}</svg>`,
    legendMarkup,
    notesMarkup,
    '</svg>',
  ].join('');
}

/** Nome de arquivo seguro: "meio-fisico_ARAPCA_T1-T120_risco". */
export function figureFileName({ projectId, from, to, indicatorKey }, ext) {
  const safe = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  const trecho = from && to ? `_T${safe(from)}-T${safe(to)}` : '';
  return `meio-fisico_${safe(projectId) || 'linha'}${trecho}_${safe(indicatorKey)}.${ext}`;
}

/**
 * Rasteriza o SVG num PNG (escala 2x para impressao). Usa so APIs do navegador
 * (Image + canvas), entao nao roda em jsdom: os testes mockam esta funcao.
 */
export function svgToPngBlob(svg, { scale = 2 } = {}) {
  return new Promise((resolve, reject) => {
    const width = Number(/width="(\d+)"/.exec(svg)?.[1]) || FIG_W;
    const height = Number(/height="(\d+)"/.exec(svg)?.[1]) || 600;
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width * scale;
        canvas.height = height * scale;
        const ctx = canvas.getContext('2d');
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Falha ao gerar o PNG.'))), 'image/png');
      } catch (error) {
        reject(error);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Falha ao desenhar a figura.'));
    };
    img.src = url;
  });
}
