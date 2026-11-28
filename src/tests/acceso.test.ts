import { describe, expect, it } from 'vitest';
import { elegirAcceso, segmentosPublicos } from '../../scripts/lib-acceso.mjs';
import type { ViaOSM } from '../../scripts/lib-acceso.mjs';
import { haversineM } from '../../scripts/lib-datos.mjs';

type P = [number, number];
const en = (este: number, norte: number): P => [-84 + este / 109_600, 9.9 + norte / 110_574];
const recta = (norte: number): { lon: number; lat: number }[] => [-600, -200, 200, 600].map((x) => en(x, norte)).map(([lon, lat]) => ({ lon, lat }));
const via = (tags: Record<string, string>, norte: number): ViaOSM => ({ type: 'way', tags, geometry: recta(norte) });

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
      via({ highway: 'trunk', ref: '39' }, 90), // en la lista de autopistas
    ];
    expect(segmentosPublicos(descartadas, { excluir: ['Ruta 39'] })).toEqual([]);
  });
});

describe('elegirAcceso: por dónde entra el carro a un lugar', () => {
  const publicas = segmentosPublicos([via({ highway: 'residential', name: 'Avenida 2' }, -150), via({ highway: 'secondary', ref: '167' }, 300)]);

  it('elige el punto más cercano al centro sobre una calle pública', () => {
    const acceso = elegirAcceso(en(0, 0), publicas);
    expect(acceso?.corredor).toBe('Avenida 2');
    expect(acceso?.distanciaM).toBeCloseTo(150, -1);
    expect(haversineM(acceso!.punto, en(0, -150))).toBeLessThan(5);
  });

  it('si no hay ninguna calle pública cerca, no inventa un acceso', () => {
    expect(elegirAcceso(en(0, 0), publicas, { radioMaxM: 100 })).toBeNull();
  });
});
