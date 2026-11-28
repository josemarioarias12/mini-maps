import type { Calle, Grafo } from './tipos';

/** ¿Se puede ir de `de` a `a` por esta calle? Las de doble sentido sirven en ambos; las de una vía, solo de a hacia b. */
export const permite = (c: Calle, de: string, a: string): boolean => (c.a === de && c.b === a) || (!c.unaVia && c.a === a && c.b === de);

/** La calle por la que se puede ir de `de` a `a` (respetando el sentido de vía), si existe. */
export function calleEntre(g: Grafo, de: string, a: string): Calle | undefined {
  return g.calles.find((c) => permite(c, de, a));
}
