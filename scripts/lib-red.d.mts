import type { Punto } from './lib-datos.mjs';

export interface PasoOSRM {
  name?: string;
  ref?: string;
  geometry: { coordinates: Punto[] };
}

export interface RutaOSRM {
  duration?: number;
  geometry: { coordinates: Punto[] };
  legs: { annotation: { nodes?: number[]; distance: number[]; duration: number[] }; steps?: PasoOSRM[] }[];
}

export interface Tramo {
  de: string;
  a: string;
  desde: Punto;
  hasta: Punto;
  distanciaM: number;
  duracionS: number;
  corredor: string;
}

export interface VerticeRed {
  id: string;
  tipo: 'lugar' | 'interseccion';
  nombre?: string;
  lng: number;
  lat: number;
}

export interface AristaRed {
  a: string;
  b: string;
  coords: Punto[];
  distanciaM: number;
  duracionS: number;
  corredor: string;
  unaVia: boolean; // true: solo de a hacia b
  conector?: boolean; // une un lugar con su acceso separado (lib-giros.mjs)
}

export function tramosDeRuta(ruta: RutaOSRM, origen: string, destino: string): Tramo[];
export function construirRed(
  listasDeTramos: Tramo[][],
  lugares: { id: string; nombre?: string; lng: number; lat: number }[],
  opciones?: { radioM?: number; costoConectores?: boolean; dobleSentido?: Punto[][] },
): { vertices: VerticeRed[]; aristas: AristaRed[] };
