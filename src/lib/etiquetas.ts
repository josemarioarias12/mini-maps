/** Rectángulo en píxeles de pantalla de algo de un lugar (su punto o su nombre), con la importancia del lugar. */
export interface Obstaculo {
  id: string;
  izq: number;
  arriba: number;
  ancho: number;
  alto: number;
  prioridad: number; // mayor = más importante (origen, destino…)
}

export type CajaEtiqueta = Obstaculo;

const SEPARACION_PX = 2;

const seTocan = (a: Obstaculo, b: Obstaculo): boolean =>
  a.izq < b.izq + b.ancho + SEPARACION_PX &&
  b.izq < a.izq + a.ancho + SEPARACION_PX &&
  a.arriba < b.arriba + b.alto + SEPARACION_PX &&
  b.arriba < a.arriba + a.alto + SEPARACION_PX;

/**
 * Elige qué etiquetas mostrar para que se puedan leer: de mayor a menor prioridad
 * (a igual prioridad, en el orden recibido), se muestra cada una que no toque a una ya mostrada
 * ni al punto de otro lugar de igual o mayor importancia (los puntos siempre se dibujan).
 */
export function etiquetasVisibles(cajas: CajaEtiqueta[], obstaculos: Obstaculo[] = []): Set<string> {
  const ordenadas = cajas.map((c, i) => ({ c, i })).sort((x, y) => y.c.prioridad - x.c.prioridad || x.i - y.i);
  const puestas: CajaEtiqueta[] = [];
  for (const { c } of ordenadas) {
    const tapada = obstaculos.some((o) => o.id !== c.id && o.prioridad >= c.prioridad && seTocan(o, c));
    if (!tapada && !puestas.some((p) => seTocan(p, c))) puestas.push(c);
  }
  return new Set(puestas.map((c) => c.id));
}
