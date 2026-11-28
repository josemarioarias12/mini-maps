import type { Punto } from './lib-datos.mjs';

export interface PuntoDeControl {
  punto: Punto;
  rumbo: number | null;
}

export interface CalleReal {
  a: string;
  b: string;
  unaVia?: boolean;
  conector?: boolean; // une un lugar con su acceso (lib-giros): se revisa salir y llegar, no pasar a través
  d: number;
  t: number;
  e: number;
  geometria: Punto[];
}

export interface VerticeReal {
  id: string;
  nombre: string;
  tipo?: string;
  lat: number;
  lng: number;
  acceso?: Punto;
}

export interface LadoDeGiro {
  calle: CalleReal;
  de: string;
  a: string;
  linea: Punto[];
}

export interface Giro {
  vertice: string;
  entrada: LadoDeGiro;
  salida: LadoDeGiro;
}

export function giros(red: { lugares: VerticeReal[]; calles: CalleReal[] }): Giro[];
export function controlDeGiro(giro: Giro): { puntos: PuntoDeControl[]; esperadoM: number };
export function controlDeCalle(linea: Punto[]): { puntos: PuntoDeControl[]; esperadosM: number[] } | null;
export function controlDeVuelta(linea: Punto[]): { puntos: PuntoDeControl[]; esperadosM: number[] } | null;
export function esDesvio(esperadoM: number, osrmM: number): boolean;
