import { describe, expect, it } from 'vitest';
import { elegirAccesos, segmentosPublicos } from '../../scripts/lib-acceso.mjs';
import type { ViaOSM } from '../../scripts/lib-acceso.mjs';
import { haversineM } from '../../scripts/lib-datos.mjs';

type P = [number, number];
const en = (este: number, norte: number): P => [-84 + este / 109_600, 9.9 + norte / 110_574];
const recta = (norte: number): { lon: number; lat: number }[] => [-600, -200, 200, 600].map((x) => en(x, norte)).map(([lon, lat]) => ({ lon, lat }));
let idVia = 0;
const via = (tags: Record<string, string>, norte: number): ViaOSM => ({ type: 'way', id: ++idVia, tags, geometry: recta(norte) });

describe('segmentosPublicos: calles por las que un carro puede llegar a un lugar (OpenStreetMap)', () => {
  it('conserva las calles públicas y nombra la vía por su número de ruta o su nombre', () => {
    const s = segmentosPublicos([via({ highway: 'tertiary', ref: '105;104' }, 0), via({ highway: 'residential', name: 'Calle 5', oneway: 'no' }, 50)]);
    expect(new Set(s.map((x) => x.corredor))).toEqual(new Set(['Ruta 105', 'Calle 5']));
    expect(s.filter((x) => x.corredor === 'Calle 5')).toHaveLength(3); // un segmento por cada par de puntos
  });

  it('descarta calles internas, peatonales, rampas, autopistas y las de acceso restringido', () => {
    const descartadas = [
      via({ highway: 'service' }, 10), // calles internas de un parque, parqueo o cuadra
      via({ highway: 'footway' }, 20),
      via({ highway: 'pedestrian' }, 30),
      via({ highway: 'motorway', ref: '27' }, 40),
      via({ highway: 'primary_link' }, 50),
      via({ highway: 'residential', access: 'private' }, 60),
      via({ highway: 'unclassified', motor_vehicle: 'no' }, 70),
      via({ highway: 'tertiary', area: 'yes' }, 80),
      via({ highway: 'trunk', ref: '27', name: 'Autopista Próspero Fernández' }, 90), // una autopista: no se para en ella
      via({ highway: 'trunk', ref: '1', maxspeed: '90' }, 100), // vía rápida (≥ 80 km/h)
    ];
    expect(segmentosPublicos(descartadas)).toEqual([]);
  });

  it('una calle urbana sigue sirviendo aunque lleve el número de una ruta nacional (Calle 42 es parte de la Ruta 27)', () => {
    const s = segmentosPublicos([via({ highway: 'trunk', ref: '27', name: 'Calle 42 Libertad de Prensa', maxspeed: '40', oneway: 'yes' }, 0)]);
    expect(s.length).toBeGreaterThan(0);
  });
});

describe('elegirAccesos: por dónde entra el carro a un lugar (los más cercanos, no un punto fijo)', () => {
  it('da un acceso en cada calle cercana (p. ej. las dos calzadas de una vía dividida), del más cercano al más lejano', () => {
    const vias = [
      via({ highway: 'trunk', name: 'Calle 42', oneway: 'yes' }, -80), // calzada del lado del lugar
      via({ highway: 'trunk', name: 'Calle 42', oneway: 'yes' }, -100), // la otra calzada, 20 m más allá
      via({ highway: 'residential', name: 'Avenida 2' }, 400), // mucho más lejos: no
    ];
    const accesos = elegirAccesos(en(0, 0), segmentosPublicos(vias));
    expect(accesos.map((a) => Math.round(a.distanciaM))).toEqual([80, 100]);
    expect(haversineM(accesos[0].punto, en(0, -80))).toBeLessThan(5);
  });

  it('no repite accesos casi en el mismo punto (una calle partida en varias vías de OpenStreetMap)', () => {
    const partida = [via({ highway: 'residential', name: 'Avenida 2' }, -150), via({ highway: 'residential', name: 'Avenida 2' }, -152)];
    expect(elegirAccesos(en(0, 0), segmentosPublicos(partida))).toHaveLength(1);
  });

  it('una calle que OpenStreetMap parte en dos vías en línea recta da un solo acceso (no el extremo de la otra parte)', () => {
    const tramo = (desde: number, hasta: number): ViaOSM => ({
      type: 'way',
      id: ++idVia,
      tags: { highway: 'residential', name: 'Avenida 2' },
      geometry: [en(desde, -150), en(hasta, -150)].map(([lon, lat]) => ({ lon, lat })),
    });
    expect(elegirAccesos(en(0, 0), segmentosPublicos([tramo(-200, 50), tramo(50, 300)]))).toHaveLength(1);
  });

  it('una calzada partida justo donde se dobla hacia el lugar no se pierde', () => {
    const quiebre = (desde: number): ViaOSM => ({
      type: 'way',
      id: ++idVia,
      tags: { highway: 'trunk', name: 'Calle 42', oneway: 'yes' },
      geometry: [en(desde, -100), en(0, -90)].map(([lon, lat]) => ({ lon, lat })),
    });
    const vias = [via({ highway: 'trunk', name: 'Calle 42', oneway: 'yes' }, -80), quiebre(-200), quiebre(200)];
    expect(elegirAccesos(en(0, 0), segmentosPublicos(vias)).map((a) => Math.round(a.distanciaM))).toEqual([80, 90]);
  });

  it('si no hay ninguna calle pública cerca, no inventa un acceso', () => {
    expect(elegirAccesos(en(0, 0), segmentosPublicos([via({ highway: 'residential' }, -150)]), { radioMaxM: 100 })).toEqual([]);
  });
});
