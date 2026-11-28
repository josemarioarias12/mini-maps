import { describe, expect, it } from 'vitest';
import { controlDeCalle, controlDeGiro, controlDeVuelta, esDesvio, giros } from '../../scripts/lib-legalidad.mjs';
import { haversineM } from '../../scripts/lib-datos.mjs';

type P = [number, number];
const en = (este: number, norte: number): P => [-84 + este / 109_600, 9.9 + norte / 110_574];

// P ↔ I ↔ Q (doble sentido) y I → R (una vía).
const red = {
  lugares: [
    { id: 'P', nombre: 'P', tipo: 'lugar', lng: en(0, 0)[0], lat: en(0, 0)[1] },
    { id: 'I', nombre: 'Cruce', tipo: 'interseccion', lng: en(1000, 0)[0], lat: en(1000, 0)[1] },
    { id: 'Q', nombre: 'Q', tipo: 'lugar', lng: en(2000, 0)[0], lat: en(2000, 0)[1] },
    { id: 'R', nombre: 'R', tipo: 'lugar', lng: en(1000, 800)[0], lat: en(1000, 800)[1] },
  ],
  calles: [
    { a: 'P', b: 'I', d: 1, t: 2, e: 2, geometria: [en(0, 0), en(1000, 0)] },
    { a: 'Q', b: 'I', d: 1, t: 2, e: 2, geometria: [en(2000, 0), en(1000, 0)] },
    { a: 'I', b: 'R', d: 0.8, t: 2, e: 2, unaVia: true, geometria: [en(1000, 0), en(1000, 800)] },
  ],
};

// La misma red con R como lugar terminal: R se une con un conector a su acceso R~1 (lib-giros: comoTerminales).
const conConector = {
  lugares: [...red.lugares.map((v) => (v.id === 'R' ? { ...v, id: 'R~1', tipo: 'interseccion' } : v)), { ...red.lugares[3] }],
  calles: [
    ...red.calles.map((c) => (c.b === 'R' ? { ...c, b: 'R~1' } : c)),
    { a: 'R', b: 'R~1', d: 0.001, t: 0.01, e: 1, conector: true, geometria: [en(1000, 800), en(1000, 800)] },
  ],
};

describe('giros: todas las formas de pasar por un vértice', () => {
  it('combina cada calle que entra con cada calle que sale (en su sentido), sin devolverse por donde vino', () => {
    const lista = giros(red).map((g) => `${g.entrada.de}>${g.entrada.a}>${g.salida.a}`);
    expect(lista.sort()).toEqual(['P>I>Q', 'P>I>R', 'Q>I>P', 'Q>I>R']); // R no tiene salida: I → R es de una vía
  });

  it('revisa también llegar a un lugar y salir de él por su conector, pero no pasar a través del lugar', () => {
    const lista = giros(conConector).map((g) => `${g.entrada.de}>${g.entrada.a}>${g.salida.a}`);
    expect(lista.sort()).toEqual(['I>R~1>R', 'P>I>Q', 'P>I>R~1', 'Q>I>P', 'Q>I>R~1']);
  });

  it('llegar a un lugar se revisa de 150 m antes hasta su acceso, sin rumbo en el acceso', () => {
    const llegada = giros(conConector).find((g) => g.salida.a === 'R')!;
    const { puntos, esperadoM } = controlDeGiro(llegada);
    expect(haversineM(puntos[0].punto, en(1000, 650))).toBeLessThan(2); // 150 m antes del acceso, hacia el norte
    expect(puntos[1]).toEqual({ punto: en(1000, 800), rumbo: null });
    expect(esperadoM).toBeCloseTo(150, -1);
  });

  it('con un conector que tiene largo (lugar unido directo a un cruce), el punto de control es el extremo del lugar', () => {
    const directo = {
      lugares: [red.lugares[0], red.lugares[1], red.lugares[2], { ...red.lugares[3], lng: en(1000, 20)[0], lat: en(1000, 20)[1] }],
      calles: [
        red.calles[0],
        red.calles[1],
        { a: 'R', b: 'I', d: 0.02, t: 0.01, e: 1, conector: true, geometria: [en(1000, 20), en(1000, 0)] },
      ],
    };
    const llegada = giros(directo).find((g) => g.entrada.de === 'P' && g.salida.a === 'R')!;
    expect(controlDeGiro(llegada).puntos[1]).toEqual({ punto: en(1000, 20), rumbo: null });
    const salida = giros(directo).find((g) => g.entrada.de === 'R' && g.salida.a === 'Q')!;
    expect(controlDeGiro(salida).puntos[0]).toEqual({ punto: en(1000, 20), rumbo: null });
  });

  it('cada calle del giro viene orientada en el sentido del viaje', () => {
    const g = giros(red).find((x) => x.entrada.de === 'Q' && x.salida.a === 'P')!;
    expect(g.entrada.linea[0]).toEqual(en(2000, 0)); // sale de Q…
    expect(g.entrada.linea[g.entrada.linea.length - 1]).toEqual(en(1000, 0)); // …llega a I
    expect(g.salida.linea[g.salida.linea.length - 1]).toEqual(en(0, 0)); // y sigue hasta P
  });
});

describe('controlDeGiro: cómo se le pregunta a OSRM si un giro es legal', () => {
  it('va de 150 m antes del cruce a 150 m después, cada punto con su rumbo (en calles largas un desvío no se diluye)', () => {
    const g = giros(red).find((x) => x.entrada.de === 'P' && x.salida.a === 'R')!;
    const { puntos, esperadoM } = controlDeGiro(g);
    expect(haversineM(puntos[0].punto, en(850, 0))).toBeLessThan(2);
    expect(puntos[0].rumbo).toBeCloseTo(90, 0); // hacia el este
    expect(haversineM(puntos[1].punto, en(1000, 150))).toBeLessThan(2);
    expect(puntos[1].rumbo).toBeCloseTo(0, 0); // hacia el norte
    expect(esperadoM).toBeCloseTo(300, -1);
  });

  it('en una calle corta usa su mitad', () => {
    const corta = { ...red, calles: red.calles.map((c) => (c.b === 'R' ? { ...c, geometria: [en(1000, 0), en(1000, 200)] } : c)) };
    const g = giros(corta).find((x) => x.entrada.de === 'P' && x.salida.a === 'R')!;
    expect(haversineM(controlDeGiro(g).puntos[1].punto, en(1000, 100))).toBeLessThan(2);
  });
});

describe('controlDeCalle: una calle larga se recorre completa en su sentido', () => {
  it('cubre de 150 m después del inicio a 150 m antes del final (lo demás lo cubren los giros), con puntos a ≤ 300 m', () => {
    const control = controlDeCalle([en(0, 0), en(1000, 0)])!;
    expect(haversineM(control.puntos[0].punto, en(150, 0))).toBeLessThan(2);
    expect(haversineM(control.puntos[control.puntos.length - 1].punto, en(850, 0))).toBeLessThan(2);
    expect(control.puntos.every((p) => Math.abs((p.rumbo ?? 0) - 90) < 1)).toBe(true);
    expect(control.esperadosM.every((m) => m <= 300)).toBe(true);
    expect(control.esperadosM.reduce((s, m) => s + m, 0)).toBeCloseTo(700, -1);
  });

  it('una calle de 300 m o menos no necesita control propio (la cubren los giros de sus extremos)', () => {
    expect(controlDeCalle([en(0, 0), en(300, 0)])).toBeNull();
    expect(controlDeCalle([en(0, 0), en(400, 0)])?.puntos).toHaveLength(2);
  });
});

describe('controlDeVuelta: ¿una calle que solo se recorrió en un sentido es de doble sentido?', () => {
  it('pide recorrerla al revés, lejos de sus extremos, con el rumbo contrario', () => {
    const control = controlDeVuelta([en(0, 0), en(400, 0)])!;
    expect(control.puntos.every((p) => Math.abs((p.rumbo ?? 0) - 270) < 1)).toBe(true); // hacia el oeste
    expect(haversineM(control.puntos[0].punto, en(280, 0))).toBeLessThan(2);
    expect(control.esperadosM.reduce((s, m) => s + m, 0)).toBeCloseTo(160, -1);
  });

  it('una calle demasiado corta para juzgarla queda como está', () => {
    expect(controlDeVuelta([en(0, 0), en(30, 0)])).toBeNull();
  });
});

describe('esDesvio: cuándo el camino legal es demasiado más largo', () => {
  it('diferencias pequeñas (redondeos, el punto exacto de cada calle) no cuentan', () => {
    expect(esDesvio(900, 980)).toBe(false);
  });

  it('dar la vuelta a la manzana o buscar dónde girar sí cuenta', () => {
    expect(esDesvio(900, 1400)).toBe(true);
    expect(esDesvio(150, 420)).toBe(true);
  });
});
