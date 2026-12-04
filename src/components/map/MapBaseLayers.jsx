// Camadas de fundo padronizadas dos mapas Leaflet (Fase 9 do plano de erosao):
// um catalogo unico com nome, URL, atribuicao e zoom nativo, para que todo mapa
// ofereca as mesmas opcoes com os mesmos nomes. Hosts ja liberados na CSP.
import { LayersControl, TileLayer } from 'react-leaflet';

export const BASE_LAYERS = {
  satelite: {
    name: 'Satélite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagens: Esri, Maxar, Earthstar Geographics',
    maxNativeZoom: 18,
  },
  topografico: {
    name: 'Topográfico',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Esri, HERE, Garmin, USGS, colaboradores do OpenStreetMap',
    maxNativeZoom: 18,
  },
  relevo: {
    name: 'Relevo',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: 'Dados: colaboradores do OpenStreetMap, SRTM | Estilo: OpenTopoMap',
    maxNativeZoom: 17,
  },
  osm: {
    name: 'Mapa (OSM)',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; colaboradores do OpenStreetMap',
    maxNativeZoom: 19,
  },
};

export const STANDARD_LAYERS = ['satelite', 'topografico', 'relevo', 'osm'];
const MAX_ZOOM = 19;

function Tile({ layerKey }) {
  const layer = BASE_LAYERS[layerKey];
  return (
    <TileLayer
      url={layer.url}
      attribution={layer.attribution}
      maxZoom={MAX_ZOOM}
      maxNativeZoom={layer.maxNativeZoom}
    />
  );
}

/**
 * Camadas de fundo com seletor no canto. `layers` escolhe e ordena as opcoes
 * (padrao: satelite, topografico, relevo, OSM); `defaultLayer` e a marcada ao abrir.
 * Com uma camada so, sem seletor (mapas estaticos e miniaturas).
 */
export default function MapBaseLayers({ layers = STANDARD_LAYERS, defaultLayer, position = 'topright' }) {
  const keys = layers.filter((key) => BASE_LAYERS[key]);
  if (!keys.length) return null;
  if (keys.length === 1) return <Tile layerKey={keys[0]} />;
  const checked = keys.includes(defaultLayer) ? defaultLayer : keys[0];
  return (
    <LayersControl position={position}>
      {keys.map((key) => (
        <LayersControl.BaseLayer key={key} checked={key === checked} name={BASE_LAYERS[key].name}>
          <Tile layerKey={key} />
        </LayersControl.BaseLayer>
      ))}
    </LayersControl>
  );
}
