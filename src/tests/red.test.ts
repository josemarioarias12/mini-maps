import { describe, expect, it } from 'vitest';
import { construirRed, tramosDeRuta } from '../../scripts/lib-red.mjs';
import type { RutaOSRM, Tramo } from '../../scripts/lib-red.mjs';
import { haversineM } from '../../scripts/lib-datos.mjs';

type P = [number, number];
const VELOCIDAD_MS = 12; // ~43 km/h

/** Ruta con el formato de OSRM (overview=full, steps=true, annotations=nodes,distance,duration). */
function ruta(nodos: (number | string)[], coords: P[], pasos: { nombre: string; ref?: string; segmentos: number }[] = [], velocidad = VELOCIDAD_MS): RutaOSRM {
  const distance = coords.slice(1).map((c, i) => haversineM(coords[i], c));
  const steps = [];
  let i = 0;
  for (const p of pasos.length ? pasos : [{ nombre: 'Calle', segmentos: coords.length - 1 }]) {
    steps.push({ name: p.nombre, ref: p.ref, geometry: { coordinates: coords.slice(i, i + p.segmentos + 1) } });
    i += p.segmentos;
  }
  steps.push({ name: '', geometry: { coordinates: [coords[coords.length - 1], coords[coords.length - 1]] } }); // «llegada»
  return {
    geometry: { coordinates: coords },
    legs: [{ annotation: { nodes: nodos.map(Number), distance, duration: distance.map((d) => d / velocidad) }, steps }],
  };
}

/** Punto a `este` y `norte` metros de una referencia. */
const en = (este: number, norte: number): P => [-84 + este / 109_600, 9.9 + norte / 110_574];

const lugar = (id: string, p: P) => ({ id, lng: p[0], lat: p[1] });
const clave = (a: string, b: string) => [a, b].sort().join('|');
const aristas = (red: ReturnType<typeof construirRed>) => red.aristas.map((x) => clave(x.a, x.b)).sort();
/** Sentidos permitidos: «a>b» (una calle de doble sentido da los dos). */
const dirigidas = (red: ReturnType<typeof construirRed>) =>
  red.aristas.flatMap((x) => (x.unaVia ? [`${x.a}>${x.b}`] : [`${x.a}>${x.b}`, `${x.b}>${x.a}`])).sort();

describe('tramosDeRuta: una ruta de OSRM en tramos entre nodos', () => {
  it('reemplaza los extremos por los lugares y nombra cada tramo con su vía', () => {
    const r = ruta([1, 2, 3, 4], [en(0, 0), en(100, 0), en(200, 0), en(300, 0)], [
      { nombre: 'Avenida 1', segmentos: 1 },
      { nombre: 'Carretera Kennedy', ref: '121', segmentos: 2 },
    ]);
    const tramos: Tramo[] = tramosDeRuta(r, 'P', 'Q');
    expect(tramos[0].de).toBe('lugar:P');
    expect(tramos[2].a).toBe('lugar:Q');
    expect(tramos[0].a).toBe(tramos[1].de); // tramos encadenados
    expect(tramos[1].a).toBe(tramos[2].de);
    expect(tramos.map((t) => t.corredor)).toEqual(['Avenida 1', 'Ruta 121', 'Ruta 121']);
    expect(tramos[0].distanciaM).toBeCloseTo(100, -1);
  });
});

describe('tramosDeRuta: tiempos', () => {
  it('reparte en los tramos el tiempo de giros y semáforos que OSRM suma a la ruta completa', () => {
    const r = { ...ruta([1, 2, 3], [en(0, 0), en(600, 0), en(1200, 0)]), duration: 120 }; // tramos: 50 s + 50 s
    const tramos = tramosDeRuta(r, 'P', 'Q');
    expect(tramos.reduce((s, t) => s + t.duracionS, 0)).toBeCloseTo(120, 5);
    expect(tramos[0].duracionS).toBeCloseTo(tramos[1].duracionS, 5);
  });
});

describe('tramosDeRuta: identidad de los nodos', () => {
  it('un mismo punto de la vía es el mismo nodo aunque OSRM traiga los ids de nodo desalineados', () => {
    // En datos reales, annotation.nodes a veces viene corrido una posición respecto de las coordenadas.
    const L = [lugar('P', en(0, 0)), lugar('Q', en(4000, 0)), lugar('R', en(1000, 2000)), lugar('S', en(3000, -2000))];
    const r1 = ruta([0, 10, 11, 12, 13, 99], [en(0, 0), en(500, 0), en(1000, 0), en(2000, 0), en(3000, 0), en(4000, 0)]);
    const r2 = ruta([0, 11, 12, 20, 21, 99], [en(1000, 2000), en(1000, 1000), en(1000, 0), en(2000, 0), en(2500, -1000), en(3000, -2000)]); // ids corridos
    const red = construirRed([tramosDeRuta(r1, 'P', 'Q'), tramosDeRuta(r2, 'R', 'S')], L);
    expect(red.vertices.filter((v) => v.tipo === 'interseccion')).toHaveLength(2);
    const esperado = 4000 + 2000 + 2 * Math.hypot(500, 1000); // la vía P–Q más lo propio de R–S, sin repetir el tramo común
    const total = red.aristas.reduce((s, x) => s + x.distanciaM, 0);
    expect(Math.abs(total - esperado) / esperado).toBeLessThan(0.01);
  });
});

describe('construirRed: lugares e intersecciones a partir de rutas reales', () => {
  // P ─ 10 ─ 11 ─ 12 ─ 13 ─ Q   y   R ─ 11 ─ 12 ─ 20 ─ S : comparten el tramo 11–12
  const L = [lugar('P', en(0, 0)), lugar('Q', en(4000, 0)), lugar('R', en(1000, 2000)), lugar('S', en(3000, -2000))];
  const r1 = ruta([0, 10, 11, 12, 13, 99], [en(0, 0), en(500, 0), en(1000, 0), en(2000, 0), en(3000, 0), en(4000, 0)]);
  const r2 = ruta([0, 21, 11, 12, 20, 99], [en(1000, 2000), en(1000, 1000), en(1000, 0), en(2000, 0), en(2500, -1000), en(3000, -2000)]);
  const red = construirRed([tramosDeRuta(r1, 'P', 'Q'), tramosDeRuta(r2, 'R', 'S')], L);

  it('donde las vías se separan o se juntan hay una intersección; el resto de nodos desaparece', () => {
    expect(red.vertices.filter((v) => v.tipo === 'lugar').map((v) => v.id).sort()).toEqual(['P', 'Q', 'R', 'S']);
    expect(red.vertices.filter((v) => v.tipo === 'interseccion')).toHaveLength(2);
  });

  it('el tramo compartido aparece una sola vez y la ruta P→Q ya no pasa por R ni por S', () => {
    const [i1, i2] = red.vertices.filter((v) => v.tipo === 'interseccion').map((v) => v.id);
    expect(aristas(red)).toEqual([clave('P', i1), clave(i1, i2), clave(i2, 'Q'), clave('R', i1), clave(i2, 'S')].sort());
  });

  it('las distancias de las aristas suman lo mismo que la ruta original', () => {
    const total = (ids: string[]) =>
      ids.slice(1).reduce((s, b, k) => s + red.aristas.find((x) => clave(x.a, x.b) === clave(ids[k], b))!.distanciaM, 0);
    const [i1, i2] = red.vertices.filter((v) => v.tipo === 'interseccion').map((v) => v.id);
    expect(total(['P', i1, i2, 'Q'])).toBeCloseTo(4000, -1);
  });

  it('las intersecciones tienen ids estables (I01, I02…) de oeste a este', () => {
    expect(red.vertices.filter((v) => v.tipo === 'interseccion').map((v) => v.id)).toEqual(['I01', 'I02']);
  });
});

describe('construirRed: casos de vías reales', () => {
  it('una vía de dos calzadas da una arista por sentido (cada una por su calzada)', () => {
    const L = [lugar('P', en(0, 0)), lugar('Q', en(3000, 0))];
    const ida = ruta([0, 1, 2, 3, 99], [en(0, 0), en(1000, 0), en(2000, 0), en(3000, 0), en(3000, 0)]);
    const vuelta = ruta([0, 6, 5, 4, 99], [en(3000, 0), en(2000, 25), en(1000, 25), en(0, 25), en(0, 0)]);
    const red = construirRed([tramosDeRuta(ida, 'P', 'Q'), tramosDeRuta(vuelta, 'Q', 'P')], L);
    expect(dirigidas(red)).toEqual(['P>Q', 'Q>P']);
    expect(red.aristas.every((x) => x.unaVia)).toBe(true); // dos calzadas = dos calles de una vía
  });

  it('una calle de una sola vía solo existe en su sentido (no se puede recorrer en contravía)', () => {
    // P→Q por la avenida sur (una vía hacia el este); Q→P por la avenida norte (una vía hacia el oeste), 200 m aparte.
    const L = [lugar('P', en(0, 0)), lugar('Q', en(3000, 0))];
    const sur = ruta([0, 1, 2, 99], [en(0, 0), en(500, -100), en(2500, -100), en(3000, 0)]);
    const norte = ruta([0, 5, 6, 99], [en(3000, 0), en(2500, 100), en(500, 100), en(0, 0)]);
    const red = construirRed([tramosDeRuta(sur, 'P', 'Q'), tramosDeRuta(norte, 'Q', 'P')], L);
    const deQaP = red.aristas.filter((x) => x.a === 'Q' && x.b === 'P');
    expect(deQaP).toHaveLength(1);
    expect(deQaP[0].coords.some(([, lat]) => lat > 9.9)).toBe(true); // va por la avenida norte, nunca por la sur
  });

  it('una calle de doble sentido con un punto intermedio se contrae y conserva sus dos sentidos', () => {
    const L = [lugar('P', en(0, 0)), lugar('Q', en(2000, 0))];
    const ida = ruta([0, 1, 2, 99], [en(0, 0), en(700, 0), en(1300, 0), en(2000, 0)]);
    const vuelta = ruta([0, 2, 1, 99], [en(2000, 0), en(1300, 0), en(700, 0), en(0, 0)]);
    const red = construirRed([tramosDeRuta(ida, 'P', 'Q'), tramosDeRuta(vuelta, 'Q', 'P')], L);
    expect(red.aristas).toHaveLength(1); // una sola calle, de doble sentido
    expect(red.aristas[0].unaVia).toBe(false);
    expect(red.vertices.filter((v) => v.tipo === 'interseccion')).toHaveLength(0);
  });

  it('si solo una calzada tiene una salida, la otra calzada queda como la vuelta (no una arista paralela de más)', () => {
    // Ida P→Q por la calzada sur (con salida en el nodo 2 hacia S); vuelta Q→P por la calzada norte, sin salida.
    const L = [lugar('P', en(0, 0)), lugar('Q', en(4000, 0)), lugar('S', en(2000, -2000))];
    const ida = ruta([0, 1, 2, 3, 99], [en(0, 0), en(1000, 0), en(2000, 0), en(3000, 0), en(4000, 0)]);
    const vuelta = ruta([0, 7, 6, 5, 99], [en(4000, 0), en(3000, 30), en(2000, 30), en(1000, 30), en(0, 0)]);
    const salida = ruta([0, 1, 2, 8, 99], [en(0, 0), en(1000, 0), en(2000, 0), en(2000, -1000), en(2000, -2000)]);
    const red = construirRed([tramosDeRuta(ida, 'P', 'Q'), tramosDeRuta(vuelta, 'Q', 'P'), tramosDeRuta(salida, 'P', 'S')], L);
    const [i1] = red.vertices.filter((v) => v.tipo === 'interseccion').map((v) => v.id);
    // La calzada norte (sin salida) es la vuelta Q→P; la sur lleva P→I→Q y la salida I→S.
    expect(dirigidas(red)).toEqual([`${i1}>Q`, `${i1}>S`, `P>${i1}`, 'Q>P'].sort());
  });

  it('una autopista rápida no se reemplaza por la calle marginal paralela, que es más lenta', () => {
    // Autopista P→Q (rápida) y calle marginal a 30 m (lenta) con una salida hacia S.
    const L = [lugar('P', en(0, 0)), lugar('Q', en(4000, 0)), lugar('S', en(2000, 2000))];
    const autopista = ruta([0, 1, 2, 99], [en(0, 0), en(500, 0), en(3500, 0), en(4000, 0)], [], 25);
    const marginal = ruta([0, 1, 5, 6, 7, 2, 99], [en(0, 0), en(500, 0), en(1000, 30), en(2000, 30), en(3000, 30), en(3500, 0), en(4000, 0)], [], 8);
    const haciaS = ruta([0, 1, 5, 6, 8, 99], [en(0, 0), en(500, 0), en(1000, 30), en(2000, 30), en(2000, 1000), en(2000, 2000)], [], 8);
    const red = construirRed([tramosDeRuta(autopista, 'P', 'Q'), tramosDeRuta(marginal, 'P', 'Q'), tramosDeRuta(haciaS, 'P', 'S')], L);
    const rapida = red.aristas.find((x) => x.duracionS < 3000 / 20);
    expect(rapida).toBeDefined(); // el tramo de autopista (3 km a 25 m/s ≈ 120 s) sigue en la red
  });

  it('un tramo que recorren varias rutas tiene el tiempo promedio (no el de la primera que lo vio)', () => {
    // OSRM reparte giros y semáforos distinto en cada ruta: el mismo tramo llega con 100 s y con 140 s.
    const L = [lugar('P', en(0, 0)), lugar('Q', en(1200, 0))];
    const r1 = { ...ruta([0, 1, 99], [en(0, 0), en(600, 0), en(1200, 0)]), duration: 100 };
    const r2 = { ...ruta([0, 1, 99], [en(0, 0), en(600, 0), en(1200, 0)]), duration: 140 };
    const red = construirRed([tramosDeRuta(r1, 'P', 'Q'), tramosDeRuta(r2, 'P', 'Q')], L);
    expect(red.aristas).toHaveLength(1);
    expect(red.aristas[0].duracionS).toBeCloseTo(120, 5);
  });

  it('una calzada un 10 % más rápida no se descarta por la otra calzada (partida por una salida)', () => {
    // Calzada rápida P→Q sin salidas (una sola calle); calzada lenta Q→P con una salida hacia S (dos calles).
    const L = [lugar('P', en(0, 0)), lugar('Q', en(3000, 0)), lugar('S', en(1500, -2000))];
    const rapida = ruta([0, 1, 2, 99], [en(0, 0), en(1000, 0), en(2000, 0), en(3000, 0)], [], 22);
    const lenta = ruta([0, 6, 5, 99], [en(3000, 0), en(1500, 25), en(500, 25), en(0, 0)], [], 20);
    const salida = ruta([0, 5, 8, 99], [en(1500, 25), en(1500, 25), en(1500, -1000), en(1500, -2000)], [], 20);
    const red = construirRed([tramosDeRuta(rapida, 'P', 'Q'), tramosDeRuta(lenta, 'Q', 'P'), tramosDeRuta({ ...salida }, 'Q', 'S')], L);
    // tiempo mínimo P→Q en la red (Dijkstra sencillo)
    const dist = new Map(red.vertices.map((v) => [v.id, Infinity]));
    const hecho = new Set<string>();
    dist.set('P', 0);
    for (;;) {
      const u = [...dist].filter(([id, d]) => !hecho.has(id) && d < Infinity).sort((a, b) => a[1] - b[1])[0]?.[0];
      if (u === undefined) break;
      hecho.add(u);
      for (const x of red.aristas.filter((z) => z.a === u || z.b === u)) {
        const w = x.a === u ? x.b : x.a;
        dist.set(w, Math.min(dist.get(w)!, dist.get(u)! + x.duracionS));
      }
    }
    expect(dist.get('Q')!).toBeLessThan((3000 / 22) * 1.02); // sigue la calzada rápida (≈ 136 s), no la lenta (≈ 150 s)
  });

  it('al separar dos vías paralelas ninguna calle queda de largo cero (aunque un tramo domine el trazado)', () => {
    // La carretera vieja tiene un solo tramo largo: el punto medio no puede caer en un extremo.
    const L = [lugar('P', en(0, 0)), lugar('Q', en(4000, 0))];
    const autopista = ruta([0, 1, 2, 99], [en(0, 0), en(1000, 0), en(3000, 0), en(4000, 0)]);
    const vieja = ruta([0, 1, 5, 2, 99], [en(0, 0), en(1000, 0), en(1100, 1500), en(3000, 0), en(4000, 0)]);
    const red = construirRed([tramosDeRuta(autopista, 'P', 'Q'), tramosDeRuta(vieja, 'P', 'Q')], L);
    for (const x of red.aristas) {
      expect(x.distanciaM).toBeGreaterThan(1);
      expect(x.coords.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('dos vías distintas entre los mismos puntos se conservan las dos (una con un punto intermedio)', () => {
    // Autopista recta y carretera vieja que se aleja 1.5 km: son alternativas reales.
    const L = [lugar('P', en(0, 0)), lugar('Q', en(4000, 0))];
    const autopista = ruta([0, 1, 2, 99], [en(0, 0), en(1000, 0), en(3000, 0), en(4000, 0)]);
    const vieja = ruta([0, 1, 5, 6, 2, 99], [en(0, 0), en(1000, 0), en(1500, 1500), en(2500, 1500), en(3000, 0), en(4000, 0)]);
    const red = construirRed([tramosDeRuta(autopista, 'P', 'Q'), tramosDeRuta(vieja, 'P', 'Q')], L);
    const caminos = red.aristas.length;
    expect(caminos).toBe(5); // P–I, I–J (autopista), I–V, V–J (vieja, con punto intermedio V), J–Q
    expect(new Set(aristas(red)).size).toBe(caminos); // sin aristas repetidas: la matriz de adyacencia sigue siendo válida
  });

  it('dos vías distintas de doble sentido: el punto intermedio de la más lenta es uno solo para la ida y la vuelta', () => {
    const L = [lugar('P', en(0, 0)), lugar('Q', en(4000, 0))];
    const coordsAutopista = [en(0, 0), en(1000, 0), en(3000, 0), en(4000, 0)];
    const coordsVieja = [en(0, 0), en(1000, 0), en(1500, 1500), en(2500, 1500), en(3000, 0), en(4000, 0)];
    const ida = [ruta([0, 1, 2, 99], coordsAutopista), ruta([0, 1, 5, 6, 2, 99], coordsVieja)].map((r) => tramosDeRuta(r, 'P', 'Q'));
    const vuelta = [ruta([99, 2, 1, 0], [...coordsAutopista].reverse()), ruta([99, 2, 6, 5, 1, 0], [...coordsVieja].reverse())].map((r) => tramosDeRuta(r, 'Q', 'P'));
    const red = construirRed([...ida, ...vuelta], L);
    expect(red.aristas).toHaveLength(5); // las mismas 5 calles que en un solo sentido…
    expect(red.aristas.every((x) => !x.unaVia)).toBe(true); // …todas de doble sentido
  });

  it('una calle que OSRM solo recorrió en un sentido queda de doble sentido si se confirmó que se puede recorrer al revés', () => {
    const L = [lugar('P', en(0, 0)), lugar('Q', en(2000, 0))];
    const soloIda = [tramosDeRuta(ruta([0, 1, 2, 99], [en(0, 0), en(700, 0), en(1300, 0), en(2000, 0)]), 'P', 'Q')];
    const sinConfirmar = construirRed(soloIda, L);
    expect(sinConfirmar.aristas.map((x) => x.unaVia)).toEqual([true]);
    const confirmada = construirRed(soloIda, L, { dobleSentido: [sinConfirmar.aristas[0].coords] });
    expect(confirmada.aristas.map((x) => x.unaVia)).toEqual([false]);
  });

  it('una ida y una vuelta cortas no se toman por la misma calle si una se sale del trazado de la otra', () => {
    // Ida P→Q recta (20 m); la vuelta Q→P pasa por un nodo 12 m más allá de P y regresa: no es la misma calle.
    const L = [lugar('P', en(0, 0)), lugar('Q', en(20, 0))];
    const ida = ruta([0, 99], [en(0, 0), en(20, 0)]);
    const vuelta = ruta([99, 5, 0], [en(20, 0), en(-12, 0), en(0, 0)]);
    const red = construirRed([tramosDeRuta(ida, 'P', 'Q'), tramosDeRuta(vuelta, 'Q', 'P')], L);
    expect(red.aristas.every((x) => x.unaVia)).toBe(true);
  });

  it('una rampa que corre junto a la vía principal entre los mismos cruces (a 25 m, mismo sentido) no la reemplaza', () => {
    // La principal va recta de I (1000, 0) a K (3000, 0); la rampa sale de I, corre a 25 m al lado (más rápida) y vuelve a K.
    // R sale de I hacia el sur y S de K hacia el norte, para que I y K sean cruces.
    const L = [lugar('P', en(0, 0)), lugar('Q', en(4000, 0)), lugar('R', en(1000, -2000)), lugar('S', en(3000, 2000))];
    const principal = ruta([0, 1, 2, 3, 99], [en(0, 0), en(1000, 0), en(2000, 0), en(3000, 0), en(4000, 0)]);
    const porRampa = ruta([0, 1, 5, 6, 3, 99], [en(0, 0), en(1000, 0), en(1500, 25), en(2500, 25), en(3000, 0), en(4000, 0)], [], VELOCIDAD_MS * 1.5);
    const aR = ruta([0, 1, 7, 99], [en(0, 0), en(1000, 0), en(1000, -1000), en(1000, -2000)]);
    const aS = ruta([0, 1, 2, 3, 8, 99], [en(0, 0), en(1000, 0), en(2000, 0), en(3000, 0), en(3000, 1000), en(3000, 2000)]);
    const red = construirRed([principal, porRampa].map((r) => tramosDeRuta(r, 'P', 'Q')).concat([tramosDeRuta(aR, 'P', 'R'), tramosDeRuta(aS, 'P', 'S')]), L);
    const pasaPor = (p: P) => red.aristas.some((x) => x.coords.some((q) => haversineM(q, p) < 1));
    expect(pasaPor(en(2000, 0))).toBe(true); // la principal sigue en la red…
    expect(pasaPor(en(1500, 25))).toBe(true); // …y la rampa también
  });

  it('un retorno en U (ida y vuelta por el mismo nodo) no deja calles sin salida', () => {
    const L = [lugar('P', en(0, 0)), lugar('Q', en(3000, 0))];
    const r = ruta([0, 1, 2, 3, 2, 4, 99], [en(0, 0), en(1000, 0), en(2000, 0), en(2000, 300), en(2000, 0), en(2500, 0), en(3000, 0)]);
    const red = construirRed([tramosDeRuta(r, 'P', 'Q')], L);
    expect(aristas(red)).toEqual([clave('P', 'Q')]);
  });

  it('los nodos de un mismo intercambio (a pocos metros) se fusionan en una intersección', () => {
    // Las rutas a R y a S salen de la vía en dos nodos separados 60 m (rampas de un mismo intercambio).
    const L = [lugar('P', en(0, 0)), lugar('Q', en(4000, 0)), lugar('R', en(2000, 2000)), lugar('S', en(2060, -2000))];
    const pq = ruta([0, 1, 2, 3, 4, 99], [en(0, 0), en(1000, 0), en(2000, 0), en(2060, 0), en(3000, 0), en(4000, 0)]);
    const pr = ruta([0, 1, 2, 7, 99], [en(0, 0), en(1000, 0), en(2000, 0), en(2000, 1000), en(2000, 2000)]);
    const ps = ruta([0, 1, 2, 3, 8, 99], [en(0, 0), en(1000, 0), en(2000, 0), en(2060, 0), en(2060, -1000), en(2060, -2000)]);
    // La vía principal es de doble sentido: dentro del intercambio se puede ir de un nodo al otro en ambos sentidos.
    const qp = ruta([99, 4, 3, 2, 1, 0], [en(4000, 0), en(3000, 0), en(2060, 0), en(2000, 0), en(1000, 0), en(0, 0)]);
    const red = construirRed([tramosDeRuta(pq, 'P', 'Q'), tramosDeRuta(pr, 'P', 'R'), tramosDeRuta(ps, 'P', 'S'), tramosDeRuta(qp, 'Q', 'P')], L);
    expect(red.vertices.filter((v) => v.tipo === 'interseccion')).toHaveLength(1);
  });

  it('dentro de un cruce fusionado la calle sigue el camino real (no una recta artificial hasta el centro)', () => {
    // Dos nodos del mismo cruce: A1 (2000, 0) y A2 (2030, 30), unidos por la vía real A1 → c (2030, 0) → A2.
    // El centro del cruce es A2: la calle que llega desde P a A1 debe seguir A1 → c → A2, no la diagonal A1 → A2.
    const L = [lugar('P', en(0, 0)), lugar('Q', en(4000, 30)), lugar('R', en(2030, 2000)), lugar('S', en(2000, -2000))];
    const comun = [en(0, 0), en(1000, 0), en(2000, 0)];
    const pq = ruta([0, 1, 2, 3, 4, 5, 99], [...comun, en(2030, 0), en(2030, 30), en(3000, 30), en(4000, 30)]);
    const pr = ruta([0, 1, 2, 3, 4, 6, 99], [...comun, en(2030, 0), en(2030, 30), en(2030, 1000), en(2030, 2000)]);
    // Desde S se llega a A1 y se sigue por la vía real A1 → c → A2 (así A1 sí tiene camino hacia el centro del cruce).
    const sq = ruta([99, 7, 2, 3, 4, 5, 98], [en(2000, -2000), en(2000, -1000), en(2000, 0), en(2030, 0), en(2030, 30), en(3000, 30), en(4000, 30)]);
    const red = construirRed([tramosDeRuta(pq, 'P', 'Q'), tramosDeRuta(pr, 'P', 'R'), tramosDeRuta(sq, 'S', 'Q')], L);
    const desdeP = red.aristas.find((x) => x.a === 'P')!;
    expect(desdeP.coords.some((p) => haversineM(p, en(2030, 0)) < 1)).toBe(true); // pasa por la esquina real c
    expect(desdeP.distanciaM).toBeCloseTo(2060, -1); // 2000 + 30 + 30, no 2000 + 42 (diagonal)
  });

  it('un nodo sin camino real hacia el centro del cruce no se fusiona (no se inventa una recta)', () => {
    // L (1000, 0) es el centro de un cruce (4 calles). A1 (1020, 20), a 28 m, recibe la calle desde P, pero entre A1 y L
    // solo hay tramo de L hacia A1: desde A1 no se puede llegar a L, así que A1 no puede ser «el mismo cruce».
    const L = [lugar('P', en(0, 20)), lugar('Q', en(2000, 20)), lugar('Y', en(1000, -1000)), lugar('Z', en(1000, 1000)), lugar('W', en(0, -10))];
    const r1 = ruta([0, 1, 2, 3, 99], [en(0, 20), en(500, 20), en(1020, 20), en(1500, 20), en(2000, 20)]);
    const r2 = ruta([0, 1, 2, 3, 4, 99], [en(1000, -1000), en(1000, -500), en(1000, 0), en(1020, 20), en(1500, 20), en(2000, 20)]);
    const r3 = ruta([0, 1, 2, 3, 99], [en(1000, -1000), en(1000, -500), en(1000, 0), en(1000, 500), en(1000, 1000)]);
    const r4 = ruta([0, 1, 2, 3, 99], [en(1000, -1000), en(1000, -500), en(1000, 0), en(500, -10), en(0, -10)]);
    const red = construirRed([tramosDeRuta(r1, 'P', 'Q'), tramosDeRuta(r2, 'Y', 'Q'), tramosDeRuta(r3, 'Y', 'Z'), tramosDeRuta(r4, 'Y', 'W')], L);
    expect(red.vertices.filter((v) => v.tipo === 'interseccion')).toHaveLength(2); // L y A1, cada uno con sus calles reales
    const desdeP = red.aristas.find((x) => x.a === 'P')!;
    expect(desdeP.coords.some((p) => haversineM(p, en(1000, 0)) < 1)).toBe(false); // no salta de A1 al centro L
  });

  it('si un nodo del cruce queda aparte, se vuelve a revisar a sus vecinos del cruce (tampoco ahí se inventa una recta)', () => {
    // Cruce con centro L (1000, 0) y nodos m1 (1020, 15) y m2 (1030, -10). m1 tiene camino real hacia L, pero no desde L;
    // m2 no tiene camino con L en ningún sentido y queda aparte. Entonces el tramo m1 → m2 sale de m1 hacia fuera del
    // cruce y haría falta ir de L a m1, que no existe: m1 también debe quedar aparte.
    const L = [lugar('P', en(0, 15)), lugar('Q', en(2000, -10)), lugar('Y', en(1000, -1000)), lugar('Z', en(1000, 1000)), lugar('W', en(0, -50)), lugar('S', en(1030, -1000))];
    const rutas = [
      ruta([0, 1, 2, 3, 4, 99], [en(0, 15), en(500, 15), en(1020, 15), en(1000, 0), en(1000, 500), en(1000, 1000)]), // P → m1 → L → Z
      ruta([0, 1, 2, 5, 6, 99], [en(0, 15), en(500, 15), en(1020, 15), en(1030, -10), en(1500, -10), en(2000, -10)]), // P → m1 → m2 → Q
      ruta([0, 7, 3, 8, 99], [en(1000, -1000), en(1000, -500), en(1000, 0), en(500, -50), en(0, -50)]), // Y → L → W
      ruta([0, 9, 5, 6, 99], [en(1030, -1000), en(1030, -500), en(1030, -10), en(1500, -10), en(2000, -10)]), // S → m2 → Q
    ];
    const [pz, pq, yw, sq] = rutas;
    const red = construirRed([tramosDeRuta(pz, 'P', 'Z'), tramosDeRuta(pq, 'P', 'Q'), tramosDeRuta(yw, 'Y', 'W'), tramosDeRuta(sq, 'S', 'Q')], L);
    expect(red.vertices.filter((v) => v.tipo === 'interseccion')).toHaveLength(3); // L, m1 y m2, cada uno con sus calles reales
  });

  it('en una cuadrícula urbana (un cruce cada 100 m) los cruces no se encadenan en uno gigante', () => {
    // Avenida P→Q con cinco calles que la cruzan cada 100 m (rutas N_i→S_i).
    const xs = [400, 500, 600, 700, 800];
    const L = [lugar('P', en(0, 0)), lugar('Q', en(1600, 0)), ...xs.flatMap((x, i) => [lugar(`N${i}`, en(x, 1000)), lugar(`S${i}`, en(x, -1000))])];
    const avenida = ruta([0, ...xs.map((_, i) => 10 + i), 99], [en(0, 0), ...xs.map((x) => en(x, 0)), en(1600, 0)]);
    const cruzan = xs.map((x, i) => tramosDeRuta(ruta([0, 10 + i, 99], [en(x, 1000), en(x, 0), en(x, -1000)]), `N${i}`, `S${i}`));
    const red = construirRed([tramosDeRuta(avenida, 'P', 'Q'), ...cruzan], L, { radioM: 150 });
    const largo = (desdeId: string, hastaId: string) => {
      // distancia mínima en la red (Dijkstra sencillo)
      const dist = new Map(red.vertices.map((v) => [v.id, Infinity]));
      const hecho = new Set<string>();
      dist.set(desdeId, 0);
      for (;;) {
        const u = [...dist].filter(([id, d]) => !hecho.has(id) && d < Infinity).sort((a, b) => a[1] - b[1])[0]?.[0];
        if (u === undefined) break;
        hecho.add(u);
        for (const x of red.aristas.filter((z) => z.a === u || z.b === u)) {
          const w = x.a === u ? x.b : x.a;
          dist.set(w, Math.min(dist.get(w)!, dist.get(u)! + x.distanciaM));
        }
      }
      return dist.get(hastaId)!;
    };
    // Fusionar un cruce solo puede sumar el tramo hasta su centro, a cada lado: nunca más de 2 × radio.
    for (let i = 0; i < xs.length; i++) expect(largo(`N${i}`, `S${i}`)).toBeLessThanOrEqual(2000 + 2 * 150 + 1);
    expect(largo('P', 'Q')).toBeLessThanOrEqual(1600 + 2 * 150 + 1);
  });

  it('el corredor de cada arista es la vía por la que va la mayor parte del tramo', () => {
    const L = [lugar('P', en(0, 0)), lugar('Q', en(3000, 0))];
    const r = ruta([0, 1, 2, 99], [en(0, 0), en(200, 0), en(2800, 0), en(3000, 0)], [
      { nombre: 'Avenida 1', segmentos: 1 },
      { nombre: 'Autopista', ref: '27', segmentos: 1 },
      { nombre: 'Calle 5', segmentos: 1 },
    ]);
    const red = construirRed([tramosDeRuta(r, 'P', 'Q')], L);
    expect(red.aristas[0].corredor).toBe('Ruta 27');
  });
});
