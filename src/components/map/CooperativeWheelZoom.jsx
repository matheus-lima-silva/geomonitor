// Zoom pela roda do mouse sem sequestrar a rolagem (Fase 9 do plano de erosao):
// dentro de modais e paginas rolaveis, a roda sozinha rola a pagina e Ctrl (ou
// Cmd) + roda aproxima o mapa, com um aviso rapido sobre o mapa. Pinca no
// trackpad (o navegador manda ctrlKey) e no toque continuam funcionando.
import { useEffect } from 'react';
import { useMap } from 'react-leaflet';

export const WHEEL_HINT = 'Use Ctrl + roda do mouse para aproximar o mapa';
const HINT_MS = 1500;

export default function CooperativeWheelZoom() {
  const map = useMap();
  useEffect(() => {
    if (!map || typeof map.getContainer !== 'function') return undefined;
    const container = map.getContainer();
    if (!container) return undefined;
    map.scrollWheelZoom?.disable?.();

    const hint = document.createElement('div');
    hint.setAttribute('role', 'status');
    hint.setAttribute('data-testid', 'map-wheel-hint');
    hint.className = 'pointer-events-none absolute inset-0 z-[1000] flex items-center justify-center bg-slate-900/40 text-sm font-semibold text-white opacity-0 transition-opacity duration-200';
    hint.textContent = WHEEL_HINT;
    container.appendChild(hint);
    let timer = null;

    const onWheel = (event) => {
      if (!(event.ctrlKey || event.metaKey)) {
        hint.classList.remove('opacity-0');
        clearTimeout(timer);
        timer = setTimeout(() => hint.classList.add('opacity-0'), HINT_MS);
        return; // a pagina rola normalmente
      }
      event.preventDefault();
      hint.classList.add('opacity-0');
      const delta = event.deltaY < 0 ? 1 : -1;
      const point = typeof map.mouseEventToContainerPoint === 'function' ? map.mouseEventToContainerPoint(event) : null;
      const zoom = map.getZoom() + delta;
      if (point && typeof map.setZoomAround === 'function') map.setZoomAround(point, zoom);
      else map.setZoom(zoom);
    };

    container.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      clearTimeout(timer);
      container.removeEventListener('wheel', onWheel);
      hint.remove();
    };
  }, [map]);
  return null;
}
