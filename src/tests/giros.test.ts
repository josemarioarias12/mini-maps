import { describe, expect, it } from 'vitest';
import { comoTerminales, quitarSentidos, separarGiros, soloLoQueSirve } from '../../scripts/lib-giros.mjs';
import type { AristaRed, VerticeRed } from '../../scripts/lib-red.mjs';

type P = [number, number];
const en = (este: number, norte: number): P => [-84 + este / 109_600, 9.9 + norte / 110_574];

const vertice = (id: string, p: P, tipo: 'lugar' | 'interseccion' = 'interseccion'): VerticeRed => ({ id, tipo, nombre: id, lng: p[0], lat: p[1] });
const calle = (a: string, b: string, pa: P, pb: P, unaVia = false, distanciaM = 1000): AristaRed => ({ a, b, coords: [pa, pb], distanciaM, duracionS: distanciaM / 10, corredor: '', unaVia });

// Cruce en T: P (oeste) ─ I ─ Q (este), y R al norte de I. Todas de doble sentido.
const [pP, pI, pQ, pR, pS] = [en(0, 0), en(1000, 0), en(2000, 0), en(1000, 1000), en(1000, -1000)];
const T = {
  vertices: [vertice('P', pP, 'lugar'), vertice('I', pI), vertice('Q', pQ, 'lugar'), vertice('R', pR, 'lugar')],
  aristas: [calle('P', 'I', pP, pI), calle('I', 'Q', pI, pQ), calle('I', 'R', pI, pR)],
};

/** Movimientos posibles «de>por>a» (por = vértice original, sin el sufijo de la copia). */
function movimientos(red: { aristas: AristaRed[] }) {
  const salen = (v: string) => red.aristas.flatMap((x) => (x.a === v ? [x.b] : !x.unaVia && x.b === v ? [x.a] : []));
  const original = (v: string) => v.replace(/~\d+$/, '');
  const res = new Set<string>();
  for (const x of red.aristas) {
    for (const [de, por] of x.unaVia ? [[x.a, x.b]] : [[x.a, x.b], [x.b, x.a]]) {
      for (const a of salen(por)) if (original(a) !== original(de)) res.add(`${original(de)}>${original(por)}>${original(a)}`);
    }
  }
  return [...res].sort();
}

/** Vértices a los que se llega desde `inicio` respetando el sentido de las calles. */
function alcanzables(red: { aristas: AristaRed[] }, inicio: string): string[] {
  const visto = new Set([inicio]);
  const cola = [inicio];
  while (cola.length) {
    const u = cola.shift()!;
    for (const x of red.aristas) {
      const w = x.a === u ? x.b : !x.unaVia && x.b === u ? x.a : null;
      if (w && !visto.has(w)) {
        visto.add(w);
        cola.push(w);
      }
    }
  }
  return [...visto];
}

describe('separarGiros: un cruce con un giro prohibido se representa con dos vértices', () => {
  it('sin giros prohibidos la red no cambia', () => {
    expect(separarGiros(T, [])).toEqual(T);
  });

  it('prohíbe solo ese giro y deja todos los demás', () => {
    const red = separarGiros(T, [{ vertice: 'I', de: 'P', a: 'R' }]); // de P no se puede girar hacia R
    expect(movimientos(red)).toEqual(['P>I>Q', 'Q>I>P', 'Q>I>R', 'R>I>P', 'R>I>Q']);
  });

  it('la copia del cruce está en el mismo punto y cada sentido tiene a lo sumo una calle', () => {
    const red = separarGiros(T, [{ vertice: 'I', de: 'P', a: 'R' }]);
    const copias = red.vertices.filter((v) => v.id.startsWith('I'));
    expect(copias).toHaveLength(2);
    expect(copias.every((v) => v.lng === pI[0] && v.lat === pI[1])).toBe(true);
    const sentidos = red.aristas.flatMap((x) => (x.unaVia ? [`${x.a}>${x.b}`] : [`${x.a}>${x.b}`, `${x.b}>${x.a}`]));
    expect(new Set(sentidos).size).toBe(sentidos.length);
  });

  it('las calles que quedan de doble sentido se vuelven a unir', () => {
    const red = separarGiros(T, [{ vertice: 'I', de: 'P', a: 'R' }]);
    const conQ = red.aristas.filter((x) => x.a === 'Q' || x.b === 'Q');
    // Q recibe desde las dos copias (dos calles de una vía hacia Q) y sale hacia una sola (doble sentido con ella).
    expect(conQ.filter((x) => !x.unaVia)).toHaveLength(1);
  });

  it('un giro prohibido en un cruce vecino también vale para las copias', () => {
    // P ─ I ─ J ─ Q, con S al norte de I y U al norte de J. Prohibido P>I>S y I>J>U.
    const [pJ, pS2, pU] = [en(1500, 0), en(1000, 800), en(1500, 800)];
    const red = {
      vertices: [vertice('P', pP, 'lugar'), vertice('I', pI), vertice('J', pJ), vertice('Q', pQ, 'lugar'), vertice('S', pS2, 'lugar'), vertice('U', pU, 'lugar')],
      aristas: [calle('P', 'I', pP, pI), calle('I', 'J', pI, pJ), calle('J', 'Q', pJ, pQ), calle('I', 'S', pI, pS2), calle('J', 'U', pJ, pU)],
    };
    const res = movimientos(separarGiros(red, [{ vertice: 'I', de: 'P', a: 'S' }, { vertice: 'J', de: 'I', a: 'U' }]));
    expect(res).not.toContain('P>I>S');
    expect(res).not.toContain('I>J>U');
    expect(res).toContain('P>I>J');
    expect(res).toContain('Q>J>U');
    expect(res).toContain('S>I>J');
  });

  it('una vuelta en U prohibida por OSRM vale para todas las copias del cruce de donde se viene (sin capas de copias)', () => {
    // x, y y v alrededor de a; v sigue hacia w. Prohibido x>a>y: la copia de a por la que entra x no sale hacia y.
    // x → a~2 → v → a → y esquivaría la prohibición con una vuelta en U en v; OSRM la revisa y la prohíbe.
    const [px, pa, py, pv, pw] = [en(0, 0), en(1000, 0), en(2000, 0), en(1000, 1000), en(1000, 2000)];
    const base = {
      vertices: [vertice('x', px, 'lugar'), vertice('a', pa), vertice('y', py, 'lugar'), vertice('v', pv), vertice('w', pw, 'lugar')],
      aristas: [calle('x', 'a', px, pa), calle('a', 'y', pa, py), calle('a', 'v', pa, pv), calle('v', 'w', pv, pw)],
    };
    const ronda1 = separarGiros(base, [{ vertice: 'a', de: 'x', a: 'y' }]);
    const ronda2 = separarGiros(ronda1, [{ vertice: 'v', de: 'a~2', a: 'a' }]);
    const copiaDeV = ronda2.aristas.find((x) => x.a === 'a~2' && x.b.startsWith('v'))!.b;
    const salidas = ronda2.aristas.flatMap((x) => (x.a === copiaDeV ? [x.b] : !x.unaVia && x.b === copiaDeV ? [x.a] : []));
    expect(salidas).toEqual(['w']); // ni hacia a ni hacia a~2
    expect(ronda2.vertices).toHaveLength(7); // a y v con una copia cada uno, nada más
    expect(alcanzables(ronda2, 'w')).toContain('y');
  });

  it('en un ciclo, un giro prohibido no multiplica la red (solo se copia ese cruce)', () => {
    // X ─ a ─ c ─ b ─ X, todas de doble sentido; prohibido a > X > b.
    const [pX, pa, pc, pb] = [en(0, 0), en(1000, 0), en(1000, 1000), en(0, 1000)];
    const ciclo = {
      vertices: [vertice('X', pX), vertice('a', pa), vertice('c', pc), vertice('b', pb)],
      aristas: [calle('X', 'a', pX, pa), calle('a', 'c', pa, pc), calle('c', 'b', pc, pb), calle('b', 'X', pb, pX)],
    };
    expect(separarGiros(ciclo, [{ vertice: 'X', de: 'a', a: 'b' }]).vertices).toHaveLength(5);
  });

  it('un cruce al que ya no se puede entrar a seguir se elimina', () => {
    const red = {
      vertices: [vertice('P', pP, 'lugar'), vertice('I', pI), vertice('Q', pQ, 'lugar')],
      aristas: [calle('P', 'I', pP, pI, true), calle('I', 'Q', pI, pQ, true)],
    };
    const res = separarGiros(red, [{ vertice: 'I', de: 'P', a: 'Q' }]);
    expect(res.vertices.map((v) => v.id)).toEqual(['P', 'Q']);
    expect(res.aristas).toEqual([]);
  });
});

describe('comoTerminales: un lugar es origen o destino, unido por un conector a su acceso en la calle', () => {
  it('las calles del lugar pasan a un cruce de acceso en el mismo punto, unido al lugar por un conector de doble sentido', () => {
    const red = comoTerminales(T);
    expect(red.vertices.find((v) => v.id === 'P@1')).toMatchObject({ tipo: 'interseccion', lng: pP[0], lat: pP[1] });
    expect(red.aristas.filter((x) => x.a === 'P' || x.b === 'P')).toEqual([expect.objectContaining({ a: 'P', b: 'P@1', conector: true, unaVia: false })]);
    expect(red.aristas.some((x) => x.a === 'P@1' && x.b === 'I')).toBe(true);
    expect(red.vertices.filter((v) => v.tipo === 'lugar').map((v) => v.id)).toEqual(['P', 'Q', 'R']);
  });

  it('si todas sus calles van al mismo cruce y son cortas, el lugar se une directo a ese cruce (sin ramal artificial)', () => {
    const pA = en(1000, 8); // el acceso, a 8 m del centro del cruce I
    const red = {
      vertices: [vertice('A', pA, 'lugar'), vertice('I', pI), vertice('Q', pQ, 'lugar')],
      aristas: [calle('I', 'A', pI, pA, true, 12), calle('A', 'I', pA, pI, true, 12), calle('I', 'Q', pI, pQ)],
    };
    const res = comoTerminales(red);
    expect(res.vertices.map((v) => v.id)).toEqual(['A', 'I', 'Q', 'Q@1']); // A no necesita «A@1»
    const delLugar = res.aristas.filter((x) => x.a === 'A' || x.b === 'A');
    expect(delLugar).toEqual([expect.objectContaining({ a: 'A', b: 'I', conector: true, unaVia: false })]);
    expect(delLugar[0].distanciaM).toBeCloseTo(8, 0);
  });
});

describe('comoTerminales: un lugar con varios accesos (p. ej. una en cada calzada)', () => {
  it('cada acceso extra parte la calle donde cae y se une al lugar con su propio conector', () => {
    // Q tiene, además de su acceso, otro sobre la calle P–I (a 500 m de P).
    const red = comoTerminales(T, { accesosExtra: new Map([['Q', [en(500, 3)]]]) });
    expect(red.vertices.find((v) => v.id === 'Q@2')).toMatchObject({ tipo: 'interseccion' });
    expect(red.aristas.filter((x) => x.conector).map((x) => `${x.a}-${x.b}`).sort()).toEqual(['P-P@1', 'Q-Q@1', 'Q-Q@2', 'R-R@1']);
    const partes = red.aristas.filter((x) => (x.a === 'P@1' && x.b === 'Q@2') || (x.a === 'Q@2' && x.b === 'I'));
    expect(partes).toHaveLength(2);
    expect(partes.reduce((t, x) => t + x.distanciaM, 0)).toBeCloseTo(1000, 0); // la calle se reparte, no crece
  });

  it('un acceso extra que no cae sobre ninguna calle de la red se ignora', () => {
    const red = comoTerminales(T, { accesosExtra: new Map([['Q', [en(500, 300)]]]) });
    expect(red.vertices.some((v) => v.id === 'Q@2')).toBe(false);
  });

  it('un acceso extra a unos metros de una calle de la red (p. ej. la otra calzada, que no está en la red) se ignora', () => {
    const red = comoTerminales(T, { accesosExtra: new Map([['Q', [en(500, 6)]]]) });
    expect(red.vertices.some((v) => v.id === 'Q@2')).toBe(false);
  });

  it('un acceso extra que cae sobre el acceso principal no duplica el conector', () => {
    const red = comoTerminales(T, { accesosExtra: new Map([['P', [en(0.5, 1)]]]) });
    expect(red.aristas.filter((x) => x.conector && (x.a === 'P' || x.b === 'P'))).toHaveLength(1);
  });

  it('dos accesos extra en el mismo punto dan un solo acceso', () => {
    const red = comoTerminales(T, { accesosExtra: new Map([['Q', [en(500, 0), en(500.5, 1)]]]) });
    expect(red.aristas.filter((x) => x.conector && (x.a === 'Q' || x.b === 'Q')).map((x) => x.b).sort()).toEqual(['Q@1', 'Q@2']);
  });
});

describe('quitarSentidos: una calle que no se puede recorrer en un sentido pierde ese sentido', () => {
  it('una de doble sentido queda de una vía en el otro sentido (con el trazado orientado)', () => {
    const res = quitarSentidos(T, [{ a: 'I', b: 'P' }]);
    const pi = res.aristas.find((x) => [x.a, x.b].includes('P'))!;
    expect(pi).toMatchObject({ a: 'P', b: 'I', unaVia: true });
    expect(pi.coords[0]).toEqual(pP);
  });

  it('una de una vía desaparece; las demás no cambian', () => {
    const red = { ...T, aristas: [...T.aristas.slice(0, 2), { ...T.aristas[2], unaVia: true }] };
    const res = quitarSentidos(red, [{ a: 'I', b: 'R' }]);
    expect(res.aristas).toEqual(T.aristas.slice(0, 2));
  });
});

describe('soloLoQueSirve: quita los vértices que no sirven para ir de un lugar a otro (sin atravesar lugares)', () => {
  it('quita un cruce al que se llega pero del que no se puede volver a ningún lugar', () => {
    const red = { vertices: [...T.vertices, vertice('S', pS)], aristas: [...T.aristas, calle('I', 'S', pI, pS, true)] }; // I → S, y de S no sale nada
    expect(soloLoQueSirve(red).vertices.map((v) => v.id)).toEqual(['P', 'I', 'Q', 'R']);
  });

  it('falla si un lugar queda aislado', () => {
    const red = { vertices: T.vertices, aristas: [calle('P', 'I', pP, pI), calle('I', 'Q', pI, pQ), calle('I', 'R', pI, pR, true)] };
    expect(() => soloLoQueSirve(red)).toThrow(/R/);
  });

  it('falla si a un lugar solo se llega atravesando otro (la app no atraviesa lugares)', () => {
    const fila = { vertices: [vertice('P', pP, 'lugar'), vertice('Q', pQ, 'lugar'), vertice('R', pR, 'lugar')], aristas: [calle('P', 'Q', pP, pQ), calle('Q', 'R', pQ, pR)] };
    expect(() => soloLoQueSirve(fila)).toThrow(/P → R/);
  });
});
