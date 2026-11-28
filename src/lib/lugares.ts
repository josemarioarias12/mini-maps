import type { Grafo, Lugar } from './tipos';

/** ¿El vértice es un lugar (y no una intersección)? Los datos sin `tipo` (ejercicios, editor) son lugares. */
export const esLugar = (l: Lugar): boolean => l.tipo !== 'interseccion';

/** Lugares que la persona puede elegir y ver por nombre (las intersecciones son parte de la red, no destinos). */
export const lugaresVisibles = (g: Grafo): Lugar[] => g.lugares.filter(esLugar);

/**
 * Un cruce con giros prohibidos se representa con varias copias en el mismo punto (I018, I018~2…: lo hace el
 * generador, scripts/lib-giros.mjs). Esta es la sigla del cruce físico.
 */
export const cruceFisico = (id: string): string => id.split('~')[0];

/** ¿El vértice es un acceso de un lugar en la calle (SAB@1, SAB@2…) y no un cruce de calles? */
export const esAccesoDeLugar = (id: string): boolean => cruceFisico(id).includes('@');

/** Por vértice: ¿es un lugar terminal (una ruta no lo atraviesa)? Sin la marca (ejercicios, editor), ninguno lo es. */
export const terminales = (g: Grafo): boolean[] => g.lugares.map((l) => Boolean(l.terminal));
