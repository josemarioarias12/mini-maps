import { describe, expect, it, vi } from 'vitest';
import { GRAFO_EJEMPLO } from '../data/ejemplo';
import { construirModelo } from '../lib/modelo';
import { isocrona } from '../lib/isocronas';
import { indiceDe } from '../lib/matrices';
import { poligonoIsocrona } from '../lib/geo';

// polygon-clipping puede lanzar «Unable to complete output ring» con geometrías casi coincidentes.
vi.mock('polygon-clipping', () => ({
  default: {
    union: () => {
      throw new Error('Unable to complete output ring');
    },
  },
}));

describe('Isócrona: si la unión de polígonos falla', () => {
  it('no rompe la página: devuelve los círculos sin unir', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const T = construirModelo(GRAFO_EJEMPLO, { alfa: 0, beta: 1, gamma: 0 }).T;
    const alcanzables = isocrona(T, indiceDe(GRAFO_EJEMPLO, 'CEN'), 30);
    const zona = poligonoIsocrona(GRAFO_EJEMPLO, alcanzables, 30);
    expect(zona).not.toBeNull();
    expect(zona!.length).toBeGreaterThanOrEqual(alcanzables.length);
  });
});
