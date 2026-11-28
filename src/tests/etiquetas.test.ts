import { describe, expect, it } from 'vitest';
import { etiquetasVisibles } from '../lib/etiquetas';
import type { CajaEtiqueta, Obstaculo } from '../lib/etiquetas';

const caja = (id: string, izq: number, arriba: number, prioridad = 0): CajaEtiqueta => ({ id, izq, arriba, ancho: 60, alto: 14, prioridad });

describe('Etiquetas del mapa sin encimarse', () => {
  it('muestra todas las etiquetas que no se tocan', () => {
    const visibles = etiquetasVisibles([caja('A', 0, 0), caja('B', 100, 0), caja('C', 0, 40)]);
    expect([...visibles].sort()).toEqual(['A', 'B', 'C']);
  });

  it('si dos etiquetas se enciman, gana la de mayor prioridad (origen/destino)', () => {
    const visibles = etiquetasVisibles([caja('A', 0, 0), caja('O', 20, 5, 2)]);
    expect([...visibles]).toEqual(['O']);
  });

  it('con igual prioridad gana la primera de la lista', () => {
    const visibles = etiquetasVisibles([caja('A', 0, 0), caja('B', 30, 0)]);
    expect([...visibles]).toEqual(['A']);
  });

  const punto = (id: string, izq: number, arriba: number, prioridad = 0): Obstaculo => ({ id, izq, arriba, ancho: 18, alto: 18, prioridad });

  it('un nombre tapado por el punto de OTRO lugar se oculta; su propio punto no lo tapa', () => {
    const visibles = etiquetasVisibles([caja('A', 0, 0), caja('B', 200, 0)], [punto('C', 20, -4), punto('B', 220, -2)]);
    expect([...visibles]).toEqual(['B']);
  });

  it('el punto de un lugar común no oculta el nombre del origen', () => {
    const visibles = etiquetasVisibles([caja('O', 0, 0, 3)], [punto('C', 20, -4, 0)]);
    expect([...visibles]).toEqual(['O']);
  });

  it('una etiqueta oculta no bloquea a las demás', () => {
    // A tapa a B y B tapa a C, pero A y C no se tocan: se ven A y C.
    const visibles = etiquetasVisibles([caja('A', 0, 0), caja('B', 50, 0), caja('C', 100, 0)]);
    expect([...visibles].sort()).toEqual(['A', 'C']);
  });
});
