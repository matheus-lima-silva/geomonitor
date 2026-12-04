import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const leafletMap = vi.hoisted(() => ({ current: null }));

vi.mock('react-leaflet', () => ({
  TileLayer: ({ url, maxNativeZoom }) => <span data-testid="tile" data-url={url} data-native={maxNativeZoom} />,
  LayersControl: Object.assign(({ children }) => <div data-testid="layers">{children}</div>, {
    BaseLayer: ({ children, name, checked }) => <div data-testid="base-layer" data-name={name} data-checked={checked ? '1' : '0'}>{children}</div>,
  }),
  useMap: () => leafletMap.current,
}));

import MapBaseLayers, { BASE_LAYERS } from '../MapBaseLayers';
import CooperativeWheelZoom, { WHEEL_HINT } from '../CooperativeWheelZoom';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('MapBaseLayers', () => {
  it('oferece as quatro camadas padrao na ordem, com a primeira marcada', () => {
    act(() => root.render(<MapBaseLayers />));
    const layers = [...container.querySelectorAll('[data-testid="base-layer"]')];
    expect(layers.map((l) => l.dataset.name)).toEqual(['Satélite', 'Topográfico', 'Relevo', 'Mapa (OSM)']);
    expect(layers.map((l) => l.dataset.checked)).toEqual(['1', '0', '0', '0']);
    expect(container.querySelector('[data-testid="tile"]').dataset.native).toBe('18');
  });

  it('respeita a escolha e a camada padrao', () => {
    act(() => root.render(<MapBaseLayers layers={['osm', 'relevo', 'xx']} defaultLayer="relevo" />));
    const layers = [...container.querySelectorAll('[data-testid="base-layer"]')];
    expect(layers.map((l) => [l.dataset.name, l.dataset.checked])).toEqual([['Mapa (OSM)', '0'], ['Relevo', '1']]);
  });

  it('com uma camada so desenha o fundo sem seletor', () => {
    act(() => root.render(<MapBaseLayers layers={['relevo']} />));
    expect(container.querySelector('[data-testid="layers"]')).toBeNull();
    expect(container.querySelector('[data-testid="tile"]').dataset.url).toBe(BASE_LAYERS.relevo.url);
  });
});

describe('CooperativeWheelZoom', () => {
  function makeMap() {
    const el = document.createElement('div');
    document.body.appendChild(el);
    return {
      el,
      getContainer: () => el,
      scrollWheelZoom: { disable: vi.fn() },
      getZoom: () => 10,
      mouseEventToContainerPoint: vi.fn(() => ({ x: 5, y: 5 })),
      setZoomAround: vi.fn(),
      setZoom: vi.fn(),
    };
  }

  it('roda sozinha rola a pagina e mostra o aviso; Ctrl + roda aproxima', () => {
    vi.useFakeTimers();
    const map = makeMap();
    leafletMap.current = map;
    act(() => root.render(<CooperativeWheelZoom />));
    expect(map.scrollWheelZoom.disable).toHaveBeenCalled();
    const hint = map.el.querySelector('[data-testid="map-wheel-hint"]');
    expect(hint.textContent).toBe(WHEEL_HINT);
    expect(hint.classList.contains('opacity-0')).toBe(true);

    const plain = new WheelEvent('wheel', { deltaY: -100, cancelable: true });
    map.el.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
    expect(map.setZoomAround).not.toHaveBeenCalled();
    expect(hint.classList.contains('opacity-0')).toBe(false);
    act(() => vi.advanceTimersByTime(1600));
    expect(hint.classList.contains('opacity-0')).toBe(true);

    const withCtrl = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, cancelable: true });
    map.el.dispatchEvent(withCtrl);
    expect(withCtrl.defaultPrevented).toBe(true);
    expect(map.setZoomAround).toHaveBeenCalledWith({ x: 5, y: 5 }, 11);

    map.el.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, metaKey: true, cancelable: true }));
    expect(map.setZoomAround).toHaveBeenLastCalledWith({ x: 5, y: 5 }, 9);

    act(() => root.unmount());
    expect(map.el.querySelector('[data-testid="map-wheel-hint"]')).toBeNull();
    root = createRoot(container);
    map.el.remove();
  });

  it('sem mapa (mock de teste) nao faz nada', () => {
    leafletMap.current = null;
    expect(() => act(() => root.render(<CooperativeWheelZoom />))).not.toThrow();
  });
});
