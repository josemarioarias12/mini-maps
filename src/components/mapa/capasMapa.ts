import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import type { LngLat, Zona } from '../../lib/geo';
import { geometriaOrientada } from '../../lib/geo';
import type { Grafo } from '../../lib/tipos';

type CapaMapa = Parameters<MLMap['addLayer']>[0];
type ColeccionGeoJSON = { type: 'FeatureCollection'; features: unknown[] };

const FUENTES = ['calles', 'alt', 'ruta', 'progreso', 'iso', 'accesos'] as const;
export type FuenteMapa = (typeof FUENTES)[number];

const VACIO: ColeccionGeoJSON = { type: 'FeatureCollection', features: [] };
const REDONDO = { 'line-cap': 'round', 'line-join': 'round' } as const;
const IMAGEN_FLECHA = 'flecha-sentido';
const ZOOM_FLECHAS = 12.5; // más lejos, las flechas de las calles de una vía serían ruido
const DESPLAZAMIENTO_FLECHA_PX = 5;

/**
 * Flecha «›» que apunta en el sentido de la línea (a la derecha): se dibuja píxel a píxel para no depender de
 * las fuentes del estilo base. 24 px a densidad 2 (se ve de 12 px y nítida en pantallas de alta densidad).
 */
function imagenFlecha([r, g, b]: [number, number, number]): { width: number; height: number; data: Uint8Array } {
  const LADO = 24;
  const GROSOR = 2.6;
  const tramos: [number, number, number, number][] = [[7, 3, 16.5, 12], [16.5, 12, 7, 21]];
  const distancia = (x: number, y: number, [ax, ay, bx, by]: [number, number, number, number]) => {
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    return Math.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay)));
  };
  const data = new Uint8Array(LADO * LADO * 4);
  for (let y = 0; y < LADO; y++) {
    for (let x = 0; x < LADO; x++) {
      const d = Math.min(...tramos.map((t) => distancia(x + 0.5, y + 0.5, t)));
      const alfa = Math.max(0, Math.min(1, GROSOR - d)); // borde suavizado de 1 px
      data.set([r, g, b, Math.round(alfa * 255)], (y * LADO + x) * 4);
    }
  }
  return { width: LADO, height: LADO, data };
}
/** Capas propias en orden de dibujo (de abajo hacia arriba). */
const capas = (oscuro: boolean): CapaMapa[] => [
  { id: 'iso-relleno', type: 'fill', source: 'iso', paint: { 'fill-color': '#f59e0b', 'fill-opacity': 0.22 } },
  { id: 'iso-borde', type: 'line', source: 'iso', paint: { 'line-color': '#f59e0b', 'line-width': 2.5, 'line-dasharray': [2, 2] } },
  { id: 'calles-linea', type: 'line', source: 'calles', layout: REDONDO, paint: { 'line-color': oscuro ? '#64748b' : '#94a3b8', 'line-width': 3, 'line-opacity': 0.85 } },
  // Calles de una sola vía (datos reales): flechas en el sentido permitido (la geometría va de A hacia B).
  {
    id: 'calles-sentido',
    type: 'symbol',
    source: 'calles',
    minzoom: ZOOM_FLECHAS,
    filter: ['==', ['get', 'unaVia'], true],
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 90,
      'icon-image': IMAGEN_FLECHA,
      'icon-rotation-alignment': 'map',
      'icon-offset': [0, DESPLAZAMIENTO_FLECHA_PX], // a la derecha del sentido: las dos calzadas de una vía dividida no se tapan
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
    paint: { 'icon-opacity': 0.9 },
  },
  { id: 'alt-linea', type: 'line', source: 'alt', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#64748b', 'line-width': 4, 'line-dasharray': [1.5, 2], 'line-opacity': 0.8 } },
  { id: 'ruta-casing', type: 'line', source: 'ruta', layout: REDONDO, paint: { 'line-color': '#ffffff', 'line-width': 10 } },
  { id: 'ruta-base', type: 'line', source: 'ruta', layout: REDONDO, paint: { 'line-color': '#93c5fd', 'line-width': 6 } },
  { id: 'ruta-progreso', type: 'line', source: 'progreso', layout: REDONDO, paint: { 'line-color': '#2563eb', 'line-width': 6 } },
  // Del marcador (centro del lugar) a su acceso en carro: el último tramo se hace a pie.
  { id: 'accesos-linea', type: 'line', source: 'accesos', layout: { 'line-cap': 'round' }, paint: { 'line-color': oscuro ? '#cbd5e1' : '#475569', 'line-width': 2, 'line-dasharray': [1, 2] } },
];

/**
 * Agrega las fuentes y capas propias si faltan. Se llama en cada 'style.load':
 * al cambiar el estilo base (tema o plan B raster) MapLibre descarta todo lo que no es del estilo.
 */
export function instalarCapas(mapa: MLMap, oscuro: boolean): void {
  FUENTES.forEach((f) => !mapa.getSource(f) && mapa.addSource(f, { type: 'geojson', data: VACIO as never }));
  if (!mapa.hasImage(IMAGEN_FLECHA)) mapa.addImage(IMAGEN_FLECHA, imagenFlecha(oscuro ? [203, 213, 225] : [71, 85, 105]), { pixelRatio: 2 });
  capas(oscuro).forEach((c) => !mapa.getLayer(c.id) && mapa.addLayer(c));
}

export function fijarDatos(mapa: MLMap, fuente: FuenteMapa, datos: ColeccionGeoJSON): void {
  (mapa.getSource(fuente) as GeoJSONSource | undefined)?.setData(datos as never);
}

const lineas = (trazos: LngLat[][]): ColeccionGeoJSON => ({
  type: 'FeatureCollection',
  features: trazos.filter((c) => c.length > 1).map((coordinates) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } })),
});

export const lineaGeoJSON = (coords: LngLat[] | null): ColeccionGeoJSON => lineas(coords ? [coords] : []);
export const lineasGeoJSON = lineas;

/** Todas las calles, orientadas de A hacia B; `unaVia` marca las de un solo sentido (llevan flechas). */
export const callesGeoJSON = (g: Grafo): ColeccionGeoJSON => ({
  type: 'FeatureCollection',
  features: g.calles
    .map((c) => ({ c, coordinates: geometriaOrientada(g, c, c.a) }))
    .filter(({ coordinates }) => coordinates.length > 1)
    .map(({ c, coordinates }) => ({ type: 'Feature', properties: { unaVia: Boolean(c.unaVia) }, geometry: { type: 'LineString', coordinates } })),
});

export const zonaGeoJSON = (zona: Zona | null): ColeccionGeoJSON => ({
  type: 'FeatureCollection',
  features: zona && zona.length > 0 ? [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: zona } }] : [],
});
