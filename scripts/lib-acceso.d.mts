import type { Punto } from './lib-datos.mjs';

/** Una vía tal como la devuelve Overpass con `out tags geom`. */
export interface ViaOSM {
  type: string;
  id?: number;
  tags?: Record<string, string>;
  geometry?: { lon: number; lat: number }[];
}

export interface Segmento {
  desde: Punto;
  hasta: Punto;
  corredor: string;
  via?: number;
  inicio?: boolean; // primer segmento de su vía
  fin?: boolean; // último segmento de su vía
}

export interface Acceso {
  punto: Punto;
  distanciaM: number;
  corredor: string;
}

export function segmentosPublicos(vias: ViaOSM[]): Segmento[];
export function elegirAccesos(centro: Punto, segmentos: Segmento[], opciones?: { radioMaxM?: number }): Acceso[];
