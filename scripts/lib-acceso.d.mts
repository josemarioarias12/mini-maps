import type { Punto } from './lib-datos.mjs';

/** Una vía tal como la devuelve Overpass con `out tags geom`. */
export interface ViaOSM {
  type: string;
  tags?: Record<string, string>;
  geometry?: { lon: number; lat: number }[];
}

export interface Segmento {
  desde: Punto;
  hasta: Punto;
  corredor: string;
}

export function segmentosPublicos(vias: ViaOSM[], opciones?: { excluir?: string[] }): Segmento[];
export function elegirAcceso(
  centro: Punto,
  segmentos: Segmento[],
  opciones?: { radioMaxM?: number },
): { punto: Punto; distanciaM: number; corredor: string } | null;
