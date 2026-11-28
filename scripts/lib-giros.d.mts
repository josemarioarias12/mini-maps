import type { AristaRed, VerticeRed } from './lib-red.mjs';

export interface GiroProhibido {
  vertice: string;
  de: string;
  a: string;
}

type Red = { vertices: VerticeRed[]; aristas: AristaRed[] };

export function separarGiros<R extends Red>(red: R, prohibidos: GiroProhibido[]): R;
export function comoTerminales<R extends Red>(red: R, opciones?: { accesosExtra?: Map<string, [number, number][]> }): R;
export function soloLoQueSirve<R extends Red>(red: R): R;
export function quitarSentidos<R extends Red>(red: R, sentidos: { a: string; b: string }[]): R;
