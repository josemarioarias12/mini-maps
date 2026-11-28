import { describe, expect, it } from 'vitest';
import { accesibilidad } from '../lib/accesibilidad';
import { indicaciones } from '../lib/indicaciones';
import { crearMatriz, identidad, multiplicar, potencia, sumar } from '../lib/matrices';
import { esLugar, lugaresVisibles } from '../lib/lugares';
import { grafoDesdeReal } from '../data/real';
import type { DatosReales } from '../data/real';
import type { Grafo, Matriz } from '../lib/tipos';

/** Producto de matrices «de libro» (fila por columna), como referencia. */
function productoDeLibro(A: Matriz, B: Matriz): Matriz {
  const n = A.length;
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => A[i].reduce((s, a, k) => s + a * B[k][j], 0)));
}

/** Grafo disperso al azar (como una red vial: cada vértice con pocas calles), con semilla fija. */
function adyacenciaDispersa(n: number, semilla = 7): Matriz {
  let x = semilla;
  const azar = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  const M = crearMatriz(n, 0);
  for (let i = 1; i < n; i++) {
    const j = Math.floor(azar() * i);
    M[i][j] = M[j][i] = 1;
  }
  for (let e = 0; e < n / 2; e++) {
    const [i, j] = [Math.floor(azar() * n), Math.floor(azar() * n)];
    if (i !== j) M[i][j] = M[j][i] = 1;
  }
  return M;
}

describe('Matrices con muchos vértices (red vial con intersecciones)', () => {
  it('el producto da lo mismo que el producto de libro', () => {
    const M = adyacenciaDispersa(25);
    const P = productoDeLibro(M, M);
    expect(multiplicar(M, P)).toEqual(productoDeLibro(M, P));
  });

  it('R = I + M + M² + … + Mⁿ⁻¹ da lo mismo que sumando las potencias de libro', () => {
    const M = adyacenciaDispersa(20);
    let R = identidad(20);
    let P = identidad(20);
    for (let k = 1; k <= 19; k++) {
      P = productoDeLibro(P, M);
      R = sumar(R, P);
    }
    expect(accesibilidad(M)).toEqual(R);
  });

  it('Mᵏ da lo mismo que multiplicar k veces', () => {
    const M = adyacenciaDispersa(15);
    expect(potencia(M, 4)).toEqual(productoDeLibro(productoDeLibro(productoDeLibro(M, M), M), M));
  });
});

describe('Lugares e intersecciones', () => {
  it('un vértice es lugar salvo que sea una intersección (los datos viejos y los del editor no traen tipo)', () => {
    expect(esLugar({ id: 'A', nombre: 'A', x: 0, y: 0 })).toBe(true);
    expect(esLugar({ id: 'A', nombre: 'A', x: 0, y: 0, tipo: 'lugar' })).toBe(true);
    expect(esLugar({ id: 'I01', nombre: 'Cruce', x: 0, y: 0, tipo: 'interseccion' })).toBe(false);
  });

  it('las listas para elegir origen y destino solo muestran lugares', () => {
    const g: Grafo = {
      lugares: [
        { id: 'P', nombre: 'P', x: 0, y: 0, tipo: 'lugar' },
        { id: 'I01', nombre: 'Cruce', x: 0, y: 0, tipo: 'interseccion' },
        { id: 'Q', nombre: 'Q', x: 0, y: 0 },
      ],
      calles: [],
    };
    expect(lugaresVisibles(g).map((l) => l.id)).toEqual(['P', 'Q']);
  });

  it('los datos reales conservan el acceso de cada lugar (donde entra el carro)', () => {
    const real = {
      meta: { generado: '', fuentes: [], avisos: [], formulaE: '' },
      lugares: [{ id: 'P', nombre: 'P', lat: 9.9, lng: -84.1, tipo: 'lugar', acceso: [-84.101, 9.901] }],
      calles: [],
    } as unknown as DatosReales;
    expect(grafoDesdeReal(real).lugares[0].acceso).toEqual([-84.101, 9.901]);
  });

  it('los datos reales conservan el tipo de cada vértice', () => {
    const real = {
      meta: { generado: '', fuentes: [], avisos: [], formulaE: '' },
      lugares: [
        { id: 'P', nombre: 'P', lat: 9.9, lng: -84.1, tipo: 'lugar' },
        { id: 'I01', nombre: 'Cruce Ruta 27', lat: 9.92, lng: -84.05, tipo: 'interseccion' },
      ],
      calles: [{ a: 'P', b: 'I01', d: 6, t: 8, e: 3, ascenso: 0, descenso: 0, geometria: [[-84.1, 9.9], [-84.05, 9.92]] }],
    } as DatosReales;
    expect(grafoDesdeReal(real).lugares.map((l) => l.tipo)).toEqual(['lugar', 'interseccion']);
  });
});

describe('Indicaciones en una red con intersecciones', () => {
  // P ─Ruta 27─ I1 ─Ruta 27─ I2 ─Ruta 39─ Q
  const g: Grafo = {
    lugares: [
      { id: 'P', nombre: 'Santa Ana', x: 0, y: 0, tipo: 'lugar' },
      { id: 'I1', nombre: 'Cruce Ruta 27', x: 0, y: 0, tipo: 'interseccion' },
      { id: 'I2', nombre: 'Cruce Ruta 27 / Ruta 39', x: 0, y: 0, tipo: 'interseccion' },
      { id: 'Q', nombre: 'Curridabat', x: 0, y: 0, tipo: 'lugar' },
    ],
    calles: [
      { a: 'P', b: 'I1', d: 4, t: 4, e: 3, corredor: 'Ruta 27' },
      { a: 'I1', b: 'I2', d: 6, t: 5, e: 4, corredor: 'Ruta 27' },
      { a: 'I2', b: 'Q', d: 5, t: 7, e: 5, corredor: 'Ruta 39' },
    ],
  };

  it('agrupa las calles seguidas de una misma vía y no nombra intersecciones', () => {
    expect(indicaciones(g, [0, 1, 2, 3])).toEqual([
      { texto: 'Salga de Santa Ana' },
      { texto: 'Siga por Ruta 27', detalle: '10 km · 9 min' },
      { texto: 'Continúe hacia Curridabat', detalle: '5 km · 7 min · por Ruta 39' },
      { texto: 'Llegó a Curridabat' },
    ]);
  });

  it('los conectores cortos (rampas, una cuadra) se suman a la vía principal y no son un paso aparte', () => {
    const conConectores: Grafo = {
      lugares: [
        { id: 'P', nombre: 'Santa Ana', x: 0, y: 0, tipo: 'lugar' },
        { id: 'I1', nombre: 'Cruce', x: 0, y: 0, tipo: 'interseccion' },
        { id: 'I2', nombre: 'Cruce', x: 0, y: 0, tipo: 'interseccion' },
        { id: 'I3', nombre: 'Cruce', x: 0, y: 0, tipo: 'interseccion' },
        { id: 'Q', nombre: 'Curridabat', x: 0, y: 0, tipo: 'lugar' },
      ],
      calles: [
        { a: 'P', b: 'I1', d: 0.1, t: 0.3, e: 2, corredor: 'Avenida 1' },
        { a: 'I1', b: 'I2', d: 6, t: 5, e: 3, corredor: 'Ruta 27' },
        { a: 'I2', b: 'I3', d: 0.3, t: 0.4, e: 2, corredor: 'Entrada Vía 39' },
        { a: 'I3', b: 'Q', d: 5, t: 7, e: 4, corredor: 'Ruta 39' },
      ],
    };
    expect(indicaciones(conConectores, [0, 1, 2, 3, 4])).toEqual([
      { texto: 'Salga de Santa Ana' },
      { texto: 'Siga por Ruta 27', detalle: '6.1 km · 5.3 min' },
      { texto: 'Continúe hacia Curridabat', detalle: '5.3 km · 7.4 min · por Ruta 39' },
      { texto: 'Llegó a Curridabat' },
    ]);
  });
});
