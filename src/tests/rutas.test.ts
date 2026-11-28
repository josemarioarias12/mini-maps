import { describe, expect, it } from 'vitest';
import { rutasIguales } from '../lib/modelo';
import type { RutaCalculada, Rutas } from '../lib/modelo';
import { listaNatural } from '../lib/texto';

const r = (ruta: number[] | null): RutaCalculada => ({ ruta, costo: 0, totales: null, pasos: [] });

describe('Rutas iguales a la personalizada', () => {
  it('lista todas las alternativas con el mismo recorrido, no solo la primera', () => {
    const rutas: Rutas = { personalizada: r([0, 1, 2]), tiempo: r([0, 1, 2]), distancia: r([0, 1, 2]), esfuerzo: r([0, 3, 2]) };
    expect(rutasIguales(rutas, 'personalizada')).toEqual(['tiempo', 'distancia']);
  });

  it('sin recorrido no hay alternativas iguales', () => {
    const rutas: Rutas = { personalizada: r(null), tiempo: r(null), distancia: r(null), esfuerzo: r(null) };
    expect(rutasIguales(rutas, 'personalizada')).toEqual([]);
  });
});

describe('listaNatural', () => {
  it('une con comas y «y» al final', () => {
    expect(listaNatural([])).toBe('');
    expect(listaNatural(['a'])).toBe('a');
    expect(listaNatural(['a', 'b'])).toBe('a y b');
    expect(listaNatural(['a', 'b', 'c'])).toBe('a, b y c');
  });
});
