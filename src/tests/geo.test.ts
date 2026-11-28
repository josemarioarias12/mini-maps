import { describe, expect, it } from 'vitest';
import { GRAFO_EJEMPLO } from '../data/ejemplo';
import { cascoConvexo, distanciaKm, geometriaOrientada, interpolar, limites, poligonoIsocrona, tieneCoordenadas, trazarRuta, trozoHasta } from '../lib/geo';
import type { LngLat, Zona } from '../lib/geo';
import { indicaciones } from '../lib/indicaciones';
import { EJERCICIOS } from '../data/ejercicios';
import { construirModelo } from '../lib/modelo';
import { isocrona } from '../lib/isocronas';
import { indiceDe } from '../lib/matrices';
import type { Grafo } from '../lib/tipos';
import { DATASET, DATOS_REALES } from '../data/datasetActivo';
import { esLugar, lugaresVisibles } from '../lib/lugares';

/** Punto dentro de un anillo (ray casting). */
function enAnillo(anillo: LngLat[], p: LngLat): boolean {
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i];
    const [xj, yj] = anillo[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

const enZona = (zona: Zona, p: LngLat): boolean =>
  zona.some(([exterior, ...huecos]) => enAnillo(exterior, p) && !huecos.some((h) => enAnillo(h, p)));


const g: Grafo = {
  lugares: [
    { id: 'A', nombre: 'A', x: 0, y: 0, lat: 9.9, lng: -84.1 },
    { id: 'B', nombre: 'B', x: 0, y: 0, lat: 9.95, lng: -84.05 },
    { id: 'C', nombre: 'C', x: 0, y: 0, lat: 9.9, lng: -84.0 },
  ],
  calles: [
    { a: 'A', b: 'B', d: 7, t: 10, e: 3, corredor: 'Ruta 1', geometria: [[-84.1, 9.9], [-84.08, 9.93], [-84.05, 9.95]] },
    { a: 'C', b: 'B', d: 7, t: 12, e: 4, geometria: [[-84.0, 9.9], [-84.05, 9.95]] },
  ],
};

describe('Geometría del mapa', () => {
  it('el dataset ilustrativo tiene coordenadas; los ejercicios A–D no', () => {
    expect(tieneCoordenadas(GRAFO_EJEMPLO)).toBe(true);
    expect(tieneCoordenadas(EJERCICIOS[0].grafo)).toBe(false);
  });

  it('orienta el trazado real según el lugar de salida', () => {
    const ida = geometriaOrientada(g, g.calles[0], 'A');
    const vuelta = geometriaOrientada(g, g.calles[0], 'B');
    expect(ida[0]).toEqual([-84.1, 9.9]);
    expect(vuelta[0]).toEqual([-84.05, 9.95]);
    expect(vuelta).toHaveLength(ida.length);
  });

  it('orienta la calle desde el ACCESO del lugar, aunque el centro quede más cerca del otro extremo', () => {
    // Parque grande: el centro (marcador) está a 1.2 km de su acceso, más cerca del final de la calle.
    const conAcceso: Grafo = {
      lugares: [
        { id: 'S', nombre: 'Parque', x: 0, y: 0, lat: 9.914, lng: -84.1, acceso: [-84.1, 9.9] },
        { id: 'T', nombre: 'Otro', x: 0, y: 0, lat: 9.92, lng: -84.1 },
      ],
      calles: [{ a: 'S', b: 'T', d: 2.3, t: 4, e: 2, geometria: [[-84.1, 9.9], [-84.11, 9.91], [-84.1, 9.92]] }],
    };
    expect(geometriaOrientada(conAcceso, conAcceso.calles[0], 'S')[0]).toEqual([-84.1, 9.9]);
  });

  it('sin trazado real, la calle es una recta entre los dos lugares', () => {
    expect(geometriaOrientada(g, { a: 'A', b: 'C', d: 1, t: 1, e: 1 }, 'A')).toEqual([[-84.1, 9.9], [-84.0, 9.9]]);
  });

  it('trazarRuta une los tramos sin repetir el punto de empalme', () => {
    const r = trazarRuta(g, [0, 1, 2]);
    expect(r[0]).toEqual([-84.1, 9.9]);
    expect(r[r.length - 1]).toEqual([-84.0, 9.9]);
    expect(r).toHaveLength(3 + 2 - 1);
  });

  it('interpolar y trozoHasta recorren la ruta de 0 a 1', () => {
    const ruta: LngLat[] = [[-84.1, 9.9], [-84.0, 9.9]];
    expect(interpolar(ruta, 0)).toEqual(ruta[0]);
    expect(interpolar(ruta, 1)).toEqual(ruta[1]);
    expect(interpolar(ruta, 0.5)[0]).toBeCloseTo(-84.05, 6);
    expect(trozoHasta(ruta, 1)).toEqual(ruta);
    const mitad = trozoHasta(ruta, 0.5);
    expect(mitad[mitad.length - 1][0]).toBeCloseTo(-84.05, 6);
  });

  it('distanciaKm: 1° de latitud ≈ 111 km', () => {
    expect(distanciaKm([0, 0], [0, 1])).toBeCloseTo(111.2, 0);
  });

  it('limites devuelve [oeste, sur, este, norte]', () => {
    expect(limites([[-84.1, 9.9], [-84.0, 9.95]])).toEqual([-84.1, 9.9, -84.0, 9.95]);
    expect(limites([])).toBeNull();
  });

  it('el casco convexo ignora los puntos interiores', () => {
    const c = cascoConvexo([[0, 0], [2, 0], [2, 2], [0, 2], [1, 1]]);
    expect(c).toHaveLength(4);
  });
});

describe('Isócrona en el mapa', () => {
  const modelo = construirModelo(GRAFO_EJEMPLO, { alfa: 0, beta: 1, gamma: 0 });
  const oi = indiceDe(GRAFO_EJEMPLO, 'CEN');

  it('devuelve una zona de anillos cerrados alrededor de los lugares alcanzables', () => {
    const zona = poligonoIsocrona(GRAFO_EJEMPLO, isocrona(modelo.T, oi, 30), 30);
    expect(zona).not.toBeNull();
    for (const anillo of zona!.flat()) expect(anillo[0]).toEqual(anillo[anillo.length - 1]);
    expect(enZona(zona!, [-84.075, 9.936])).toBe(true); // el origen (CENFOTEC) queda dentro
  });

  it('con tiempo 0 solo rodea al origen (un lugar → zona pequeña)', () => {
    const grande = poligonoIsocrona(GRAFO_EJEMPLO, isocrona(modelo.T, oi, 40), 40)!;
    const cero = poligonoIsocrona(GRAFO_EJEMPLO, isocrona(modelo.T, oi, 0), 0)!;
    const ancho = (z: Zona) => {
      const xs = z.flat(2).map((q) => q[0]);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(cero).toHaveLength(1);
    expect(ancho(cero)).toBeLessThan(ancho(grande));
  });

  it('la zona sigue las calles: la parte recorrida de una calle queda cubierta', () => {
    // A–B tarda 10 min: con 5 min desde A se cubre el punto medio del trazado, pero no B.
    const tiempos = isocrona(construirModelo(g, { alfa: 0, beta: 1, gamma: 0 }).T, 0, 5);
    const zona = poligonoIsocrona(g, tiempos, 5)!;
    const medio = interpolar(g.calles[0].geometria as LngLat[], 0.4);
    expect(enZona(zona, medio)).toBe(true);
    expect(enZona(zona, [-84.05, 9.95])).toBe(false);
  });
});

describe('Trazado de la ruta: sin idas y vueltas dentro de un cruce', () => {
  it('si el trazo entra al centro del cruce y vuelve al mismo punto de la calle, ese gancho no se dibuja', () => {
    // La calle baja por x = 0; el centro del cruce (I) está 15 m al este: el trazo va 0,0 → I → 0,0 y sigue.
    const m: [number, number] = [-84.1, 9.9];
    const centro: [number, number] = [-84.09986, 9.9];
    const conGancho: Grafo = {
      lugares: [
        { id: 'A', nombre: 'A', x: 0, y: 0, lat: 9.91, lng: -84.1 },
        { id: 'I', nombre: 'Cruce', x: 0, y: 0, lat: 9.9, lng: -84.09986, tipo: 'interseccion' },
        { id: 'B', nombre: 'B', x: 0, y: 0, lat: 9.89, lng: -84.1 },
      ],
      calles: [
        { a: 'A', b: 'I', d: 1.1, t: 2, e: 1, geometria: [[-84.1, 9.91], m, centro] },
        { a: 'I', b: 'B', d: 1.1, t: 2, e: 1, geometria: [centro, m, [-84.1, 9.89]] },
      ],
    };
    expect(trazarRuta(conGancho, [0, 1, 2])).toEqual([[-84.1, 9.91], m, [-84.1, 9.89]]);
  });

  it('una ida y vuelta que se aleja más que un cruce (60 m) es parte del viaje y se dibuja', () => {
    const m: [number, number] = [-84.1, 9.9];
    const lejos: [number, number] = [-84.09945, 9.9]; // 60 m al este
    const g: Grafo = {
      lugares: [
        { id: 'A', nombre: 'A', x: 0, y: 0, lat: 9.91, lng: -84.1 },
        { id: 'I', nombre: 'Cruce', x: 0, y: 0, lat: 9.9, lng: -84.09945, tipo: 'interseccion' },
        { id: 'B', nombre: 'B', x: 0, y: 0, lat: 9.89, lng: -84.1 },
      ],
      calles: [
        { a: 'A', b: 'I', d: 1.2, t: 2, e: 1, geometria: [[-84.1, 9.91], m, lejos] },
        { a: 'I', b: 'B', d: 1.2, t: 2, e: 1, geometria: [lejos, m, [-84.1, 9.89]] },
      ],
    };
    expect(trazarRuta(g, [0, 1, 2])).toHaveLength(5);
  });

  it('una vuelta dentro de una misma calle (p. ej. una rotonda) no se toca', () => {
    const m: [number, number] = [-84.1, 9.9];
    const vuelta: LngLat[] = [[-84.1, 9.91], m, [-84.09985, 9.90005], [-84.09985, 9.89995], [-84.100005, 9.9], [-84.1, 9.89]];
    const g: Grafo = {
      lugares: [
        { id: 'A', nombre: 'A', x: 0, y: 0, lat: 9.91, lng: -84.1 },
        { id: 'B', nombre: 'B', x: 0, y: 0, lat: 9.89, lng: -84.1 },
      ],
      calles: [{ a: 'A', b: 'B', d: 2.2, t: 4, e: 1, geometria: vuelta }],
    };
    expect(trazarRuta(g, [0, 1])).toEqual(vuelta);
  });
});

describe('Isócrona: un lugar al que no se llega a tiempo no queda sombreado', () => {
  it('aunque una calle alcanzable pase cerca, la zona deja un hueco alrededor del lugar', () => {
    // A (origen) y, a 300 m, el lugar L: solo se llega a L por una calle larga (20 min), así que en 5 min no.
    const cerca: Grafo = {
      lugares: [
        { id: 'A', nombre: 'A', x: 0, y: 0, lat: 9.9, lng: -84.1 },
        { id: 'L', nombre: 'L', x: 0, y: 0, lat: 9.9027, lng: -84.1 },
      ],
      calles: [{ a: 'A', b: 'L', d: 10, t: 20, e: 2, geometria: [[-84.1, 9.9], [-84.05, 9.9], [-84.05, 9.95], [-84.1, 9.9027]] }],
    };
    const tiempos = isocrona(construirModelo(cerca, { alfa: 0, beta: 1, gamma: 0 }).T, 0, 5);
    const zona = poligonoIsocrona(cerca, tiempos, 5)!;
    expect(enZona(zona, [-84.1, 9.9])).toBe(true); // el origen sí
    expect(enZona(zona, [-84.1, 9.9027])).toBe(false); // L no, aunque esté dentro del círculo del origen
  });
});

describe('Isócrona: la zona sombreada no miente', () => {
  // Solo con datos reales: en el dataset ilustrativo las calles son rectas y alguna pasa
  // (geométricamente) por encima de otro lugar, así que la franja de la calle lo cubre con razón.
  const grafo = DATASET;
  const lugares = lugaresVisibles(grafo); // las intersecciones no son origen ni destino de nadie
  const casos = lugares.flatMap((origen) => [15, 30, 45].map((tMax) => ({ origen: origen.id, tMax })));

  it.skipIf(!DATOS_REALES)('ningún lugar al que no se llega a tiempo queda dentro de la zona', () => {
    const errores: string[] = [];
    for (const { origen, tMax } of casos) {
      const T = construirModelo(grafo, { alfa: 0, beta: 1, gamma: 0 }).T;
      const alcanzables = isocrona(T, indiceDe(grafo, origen), tMax);
      const zona = poligonoIsocrona(grafo, alcanzables, tMax);
      if (!zona) continue;
      const tiempos = isocrona(T, indiceDe(grafo, origen), Infinity);
      for (const { indice, tiempo } of tiempos) {
        const l = grafo.lugares[indice];
        if (!esLugar(l)) continue;
        // margen de 3 min: un lugar justo en el borde puede caer en el contorno
        if (tiempo > tMax + 3 && enZona(zona, [l.lng as number, l.lat as number])) errores.push(`${origen}→${l.id} (${tMax} min)`);
      }
    }
    expect(errores).toEqual([]);
  });
});

describe('Indicaciones paso a paso', () => {
  it('salida, un paso por calle y llegada, con km, min y corredor', () => {
    const pasos = indicaciones(g, [0, 1, 2]);
    expect(pasos).toHaveLength(4);
    expect(pasos[0].texto).toBe('Salga de A');
    expect(pasos[1]).toEqual({ texto: 'Continúe hacia B', detalle: '7 km · 10 min · por Ruta 1' });
    expect(pasos[3].texto).toBe('Llegó a C');
  });

  it('una ruta de un solo lugar no genera indicaciones', () => {
    expect(indicaciones(g, [0])).toEqual([]);
  });
});
