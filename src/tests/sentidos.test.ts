import { describe, expect, it } from 'vitest';
import { calleEntre } from '../lib/calles';
import { INF, matrizAdyacencia, matrizPonderada } from '../lib/matrices';
import { rutaMinima, totalesRuta } from '../lib/dijkstra';
import { accesibilidad, componentes, esConexo, lugaresAislados } from '../lib/accesibilidad';
import { distanciaKm, poligonoIsocrona, trazarRuta } from '../lib/geo';
import type { Grafo } from '../lib/tipos';

// Datos reales: A → B es de una sola vía (corta); B ↔ C y C ↔ A son de doble sentido.
const g: Grafo = {
  lugares: [
    { id: 'A', nombre: 'A', x: 0, y: 0, lat: 9.9, lng: -84.1 },
    { id: 'B', nombre: 'B', x: 0, y: 0, lat: 9.9, lng: -84.09 },
    { id: 'C', nombre: 'C', x: 0, y: 0, lat: 9.91, lng: -84.095 },
  ],
  calles: [
    { a: 'A', b: 'B', d: 1, t: 2, e: 2, unaVia: true, geometria: [[-84.1, 9.9], [-84.09, 9.9]] },
    { a: 'B', b: 'C', d: 2, t: 3, e: 2, geometria: [[-84.09, 9.9], [-84.095, 9.91]] },
    { a: 'C', b: 'A', d: 2, t: 3, e: 2, geometria: [[-84.095, 9.91], [-84.1, 9.9]] },
  ],
};

describe('Calles de una sola vía (datos reales: el grafo es dirigido donde hace falta)', () => {
  it('calleEntre solo devuelve una calle de una vía en su sentido; las de doble sentido, en ambos', () => {
    expect(calleEntre(g, 'A', 'B')?.d).toBe(1);
    expect(calleEntre(g, 'B', 'A')).toBeUndefined();
    expect(calleEntre(g, 'C', 'B')?.d).toBe(2);
  });

  it('M y las matrices de pesos solo tienen la entrada del sentido permitido', () => {
    const M = matrizAdyacencia(g);
    expect(M[0][1]).toBe(1); // A → B
    expect(M[1][0]).toBe(0); // B → A: contravía
    expect(M[1][2]).toBe(M[2][1]); // B ↔ C
    const D = matrizPonderada(g, 'd');
    expect(D[0][1]).toBe(1);
    expect(D[1][0]).toBe(INF);
  });

  it('Dijkstra no usa una calle en contravía aunque sea más corta', () => {
    const D = matrizPonderada(g, 'd');
    expect(rutaMinima(D, 0, 1).ruta).toEqual([0, 1]); // A → B directo
    expect(rutaMinima(D, 1, 0).ruta).toEqual([1, 2, 0]); // B → C → A (da la vuelta)
    expect(totalesRuta(g, [1, 2, 0])).toEqual({ d: 4, t: 6, e: 4 });
  });

  it('el trazado de la ruta sigue cada calle en el sentido del viaje', () => {
    const trazo = trazarRuta(g, [1, 2, 0]);
    expect(trazo[0]).toEqual([-84.09, 9.9]);
    expect(trazo[trazo.length - 1]).toEqual([-84.1, 9.9]);
  });

  it('las zonas son grupos de vértices que se alcanzan mutuamente', () => {
    const soloIda: Grafo = { lugares: g.lugares, calles: [g.calles[0], g.calles[1]] }; // A → B ↔ C: de B no se vuelve a A
    const R = accesibilidad(matrizAdyacencia(soloIda));
    expect(esConexo(R)).toBe(false);
    expect(componentes(R).map((z) => [...z].sort())).toEqual([[0], [1, 2]]);
  });

  it('un vértice al que solo llegan calles no está aislado', () => {
    const soloLlegada: Grafo = { lugares: g.lugares, calles: [g.calles[0]] }; // A → B; C sin calles
    expect(lugaresAislados(matrizAdyacencia(soloLlegada))).toEqual([2]);
  });

  it('la zona alcanzable no avanza por una calle de una vía en contravía', () => {
    // B → A (una vía, 5 km): desde A no se puede salir por ella.
    const entrada: Grafo = {
      lugares: [
        { id: 'A', nombre: 'A', x: 0, y: 0, lat: 9.9, lng: -84.1 },
        { id: 'B', nombre: 'B', x: 0, y: 0, lat: 9.9, lng: -84.0545 },
      ],
      calles: [{ a: 'B', b: 'A', d: 5, t: 10, e: 2, unaVia: true }],
    };
    const zona = poligonoIsocrona(entrada, [{ indice: 0, tiempo: 0 }], 10)!;
    const lejania = Math.max(...zona.flat(2).map((p) => distanciaKm(p, [-84.1, 9.9])));
    expect(lejania).toBeLessThan(0.85); // solo el círculo alrededor de A
  });
});
