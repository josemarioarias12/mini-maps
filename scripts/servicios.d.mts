import type { Punto } from './lib-datos.mjs';

export interface Servicios {
  consultarRutas(A: { id: string; lng: number; lat: number }, B: { id: string; lng: number; lat: number }): Promise<unknown[]>;
  consultarAltitudes(puntos: Punto[]): Promise<{ alturas: number[]; fuente: string }>;
  verificarRecorrido(puntos: { punto: Punto; rumbo: number | null }[], opciones?: { radioM?: number }): Promise<unknown>;
  consultarVias(punto: Punto, radioM: number): Promise<unknown[]>;
}

export function crearServicios(opciones: { cacheDir: string | null; offline?: boolean }): Servicios;
