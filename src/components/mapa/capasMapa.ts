import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import type { LngLat, Zona } from '../../lib/geo';
import { geometriaOrientada } from '../../lib/geo';
import type { Grafo } from '../../lib/tipos';

type CapaMapa = Parameters<MLMap['addLayer']>[0];
type ColeccionGeoJSON = { type: 'FeatureCollection'; features: unknown[] };

const FUENTES = ['calles', 'alt', 'ruta', 'progreso', 'iso'] as const;
export type FuenteMapa = (typeof FUENTES)[number];

const VACIO: ColeccionGeoJSON = { type: 'FeatureCollection', features: [] };
const REDONDO = { 'line-cap': 'round', 'line-join': 'round' } as const;

/** Capas propias en orden de dibujo (de abajo hacia arriba). */
const capas = (oscuro: boolean): CapaMapa[] => [
  { id: 'iso-relleno', type: 'fill', source: 'iso', paint: { 'fill-color': '#f59e0b', 'fill-opacity': 0.22 } },
  { id: 'iso-borde', type: 'line', source: 'iso', paint: { 'line-color': '#f59e0b', 'line-width': 2.5, 'line-dasharray': [2, 2] } },
  { id: 'calles-linea', type: 'line', source: 'calles', layout: REDONDO, paint: { 'line-color': oscuro ? '#64748b' : '#94a3b8', 'line-width': 3, 'line-opacity': 0.85 } },
  { id: 'alt-linea', type: 'line', source: 'alt', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#64748b', 'line-width': 4, 'line-dasharray': [1.5, 2], 'line-opacity': 0.8 } },
  { id: 'ruta-casing', type: 'line', source: 'ruta', layout: REDONDO, paint: { 'line-color': '#ffffff', 'line-width': 10 } },
  { id: 'ruta-base', type: 'line', source: 'ruta', layout: REDONDO, paint: { 'line-color': '#93c5fd', 'line-width': 6 } },
  { id: 'ruta-progreso', type: 'line', source: 'progreso', layout: REDONDO, paint: { 'line-color': '#2563eb', 'line-width': 6 } },
];

/**
 * Agrega las fuentes y capas propias si faltan. Se llama en cada 'style.load':
 * al cambiar el estilo base (tema o plan B raster) MapLibre descarta todo lo que no es del estilo.
 */
export function instalarCapas(mapa: MLMap, oscuro: boolean): void {
  FUENTES.forEach((f) => !mapa.getSource(f) && mapa.addSource(f, { type: 'geojson', data: VACIO as never }));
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

export const callesGeoJSON = (g: Grafo): ColeccionGeoJSON => lineas(g.calles.map((c) => geometriaOrientada(g, c, c.a)));

export const zonaGeoJSON = (zona: Zona | null): ColeccionGeoJSON => ({
  type: 'FeatureCollection',
  features: zona && zona.length > 0 ? [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: zona } }] : [],
});
