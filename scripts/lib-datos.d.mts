export type Punto = [number, number];
export const R_TIERRA_M: number;
export function acotar(x: number, min: number, max: number): number;
export function haversineM(a: Punto, b: Punto): number;
export function longitudM(coords: Punto[]): number;
export function remuestrear(coords: Punto[], pasoM?: number): Punto[];
export function simplificar(coords: Punto[], max?: number): Punto[];
export function perfilAltimetrico(alturas: number[]): { ascenso: number; descenso: number };
export function calcularEsfuerzo(p: {
  ascenso: number;
  descenso: number;
  distanciaM: number;
  lineaRectaM: number;
  congestion: number;
}): { valor: number; g: number; sinuosidad: number; ep: number; es: number; ec: number };
export interface TablaCongestion {
  corredores: Record<string, number>;
  porDefecto: number;
  centro: { lugar: string; radioKm: number; valor: number };
}
export function congestionDeCalle(calle: { corredor: string; puntoMedio: Punto }, tabla: TablaCongestion, posicionCentro: Punto): number;
export function esConexoLista(ids: string[], calles: { a: string; b: string; unaVia?: boolean }[]): boolean;
export function validar(datos: {
  lugares: { id: string; lat: number; lng: number; acceso?: Punto }[];
  calles: { a: string; b: string; d: number; t: number; e: number; unaVia?: boolean; conector?: boolean }[];
}): string[];
