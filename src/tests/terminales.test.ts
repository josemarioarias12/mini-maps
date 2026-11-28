import { describe, expect, it } from 'vitest';
import { rutaMinima } from '../lib/dijkstra';
import { isocrona } from '../lib/isocronas';
import { terminales } from '../lib/lugares';
import { calcularRutas, construirModelo } from '../lib/modelo';
import { grafoDesdeReal } from '../data/real';
import type { DatosReales } from '../data/real';
import type { Grafo } from '../lib/tipos';

// A ─1─ T ─1─ B, con T un lugar terminal, y el camino largo A ─5─ X ─5─ B.
const I = Infinity;
const W = [
  [0, 1, I, 5],
  [1, 0, 1, I],
  [I, 1, 0, 5],
  [5, I, 5, 0],
];
const TERMINALES = [true, true, true, false]; // A, T y B son lugares; X es un cruce

describe('Lugares terminales (datos reales): una ruta empieza o termina en un lugar, nunca lo atraviesa', () => {
  it('Dijkstra no pasa por un lugar terminal que no es el origen ni el destino', () => {
    expect(rutaMinima(W, 0, 2).ruta).toEqual([0, 1, 2]); // sin la regla, atraviesa T
    expect(rutaMinima(W, 0, 2, TERMINALES).ruta).toEqual([0, 3, 2]);
  });

  it('sí llega a un lugar terminal y sale de él cuando es el origen', () => {
    expect(rutaMinima(W, 0, 1, TERMINALES).ruta).toEqual([0, 1]);
    expect(rutaMinima(W, 1, 2, TERMINALES).ruta).toEqual([1, 2]);
  });

  it('la zona alcanzable tampoco atraviesa lugares terminales', () => {
    expect(isocrona(W, 0, 3, TERMINALES).map((a) => a.indice)).toEqual([0, 1]); // B queda a 10, no a 2
  });

  it('las rutas de la app usan la marca de los lugares', () => {
    const g: Grafo = {
      lugares: [
        { id: 'A', nombre: 'A', x: 0, y: 0, terminal: true },
        { id: 'T', nombre: 'T', x: 0, y: 0, terminal: true },
        { id: 'B', nombre: 'B', x: 0, y: 0, terminal: true },
        { id: 'X', nombre: 'Cruce', x: 0, y: 0, tipo: 'interseccion' },
      ],
      calles: [
        { a: 'A', b: 'T', d: 1, t: 1, e: 1 },
        { a: 'T', b: 'B', d: 1, t: 1, e: 1 },
        { a: 'A', b: 'X', d: 5, t: 5, e: 1 },
        { a: 'X', b: 'B', d: 5, t: 5, e: 1 },
      ],
    };
    expect(terminales(g)).toEqual(TERMINALES);
    const rutas = calcularRutas(g, construirModelo(g, { alfa: 1, beta: 0, gamma: 0 }), 0, 2);
    expect(rutas.distancia.ruta).toEqual([0, 3, 2]);
  });

  it('los datos reales conservan la marca de terminal', () => {
    const real = {
      meta: { generado: '', fuentes: [], avisos: [], formulaE: '' },
      lugares: [{ id: 'P', nombre: 'P', lat: 9.9, lng: -84.1, tipo: 'lugar', terminal: true }],
      calles: [],
    } as unknown as DatosReales;
    expect(grafoDesdeReal(real).lugares[0].terminal).toBe(true);
  });
});
