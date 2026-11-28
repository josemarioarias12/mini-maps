// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TabEditor } from '../components/TabEditor';
import { GRAFO_EJEMPLO, copiarGrafo } from '../data/ejemplo';
import type { Grafo } from '../lib/tipos';

afterEach(cleanup);

/** Escribe como una persona: borra el campo y agrega un carácter a la vez sobre lo que muestra. */
function teclear(campo: HTMLInputElement, texto: string) {
  fireEvent.focus(campo);
  fireEvent.change(campo, { target: { value: '' } });
  for (const ch of texto) fireEvent.change(campo, { target: { value: campo.value + ch } });
}

function montarEditor() {
  const cambios: Grafo[] = [];
  const grafo = copiarGrafo(GRAFO_EJEMPLO);
  render(<TabEditor grafo={grafo} setGrafo={(g) => cambios.push(g)} onRestablecer={() => undefined} />);
  return cambios;
}

describe('Editor: campos numéricos', () => {
  it('se puede escribir una latitud y una longitud tecla por tecla', () => {
    montarEditor();
    const lat = screen.getByLabelText('Latitud') as HTMLInputElement;
    const lng = screen.getByLabelText('Longitud') as HTMLInputElement;
    teclear(lat, '10.05');
    teclear(lng, '-84.1');
    expect(lat.value).toBe('10.05');
    expect(lng.value).toBe('-84.1');
  });

  it('el lugar nuevo usa las coordenadas escritas', () => {
    const cambios = montarEditor();
    fireEvent.change(screen.getByPlaceholderText(/Museo Nacional/i), { target: { value: 'Museo' } });
    const lat = screen.getByLabelText('Latitud') as HTMLInputElement;
    const lng = screen.getByLabelText('Longitud') as HTMLInputElement;
    teclear(lat, '10.05');
    fireEvent.blur(lat);
    teclear(lng, '-84.1');
    fireEvent.blur(lng);
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    const nuevo = cambios[cambios.length - 1]?.lugares.find((l) => l.nombre === 'Museo');
    expect(nuevo).toMatchObject({ lat: 10.05, lng: -84.1 });
  });

  it('acepta coma decimal (teclados en español)', () => {
    montarEditor();
    const lat = screen.getByLabelText('Latitud') as HTMLInputElement;
    teclear(lat, '10,05');
    fireEvent.blur(lat);
    expect(lat.value).toBe('10.05');
  });

  it('un valor fuera de rango se ajusta al salir del campo', () => {
    montarEditor();
    const lat = screen.getByLabelText('Latitud') as HTMLInputElement;
    teclear(lat, '15');
    fireEvent.blur(lat);
    expect(lat.value).toBe('11');
  });

  it('un campo vacío vuelve a su valor anterior al salir', () => {
    montarEditor();
    const lat = screen.getByLabelText('Latitud') as HTMLInputElement;
    const antes = lat.value;
    teclear(lat, '');
    fireEvent.blur(lat);
    expect(lat.value).toBe(antes);
  });

  it('editar el tiempo de una calle cambia el grafo una sola vez, al terminar de escribir', () => {
    const cambios = montarEditor();
    const campo = screen.getByLabelText('Tiempo de ALA a SJO') as HTMLInputElement;
    teclear(campo, '25');
    expect(cambios).toHaveLength(0);
    fireEvent.blur(campo);
    expect(cambios).toHaveLength(1);
    expect(cambios[0].calles.find((c) => c.a === 'ALA' && c.b === 'SJO')?.t).toBe(25);
  });
});

describe('Editor: calles de una sola vía (datos reales)', () => {
  const elegir = (etiqueta: string, id: string) => fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: id } });

  it('se puede agregar una calle de una sola vía (de Lugar 1 a Lugar 2)', () => {
    const cambios = montarEditor();
    elegir('Lugar 1', 'ALA');
    elegir('Lugar 2', 'CAR');
    fireEvent.click(screen.getByLabelText(/Una sola vía/i));
    fireEvent.click(screen.getByRole('button', { name: 'Agregar calle' }));
    expect(cambios[cambios.length - 1].calles.find((c) => c.a === 'ALA' && c.b === 'CAR')).toMatchObject({ unaVia: true });
  });

  it('una calle de una vía en el sentido contrario de otra de una vía no es un duplicado', () => {
    const cambios: Grafo[] = [];
    const grafo = { ...copiarGrafo(GRAFO_EJEMPLO), calles: [{ a: 'ALA', b: 'CAR', d: 30, t: 40, e: 3, unaVia: true }] };
    render(<TabEditor grafo={grafo} setGrafo={(g) => cambios.push(g)} onRestablecer={() => undefined} />);
    elegir('Lugar 1', 'CAR');
    elegir('Lugar 2', 'ALA');
    fireEvent.click(screen.getByLabelText(/Una sola vía/i));
    fireEvent.click(screen.getByRole('button', { name: 'Agregar calle' }));
    expect(cambios).toHaveLength(1);
    expect(screen.getByText('ALA→CAR')).toBeTruthy(); // la lista muestra el sentido
  });

  it('una calle de doble sentido donde ya hay una de una vía es un duplicado', () => {
    const cambios: Grafo[] = [];
    const grafo = { ...copiarGrafo(GRAFO_EJEMPLO), calles: [{ a: 'ALA', b: 'CAR', d: 30, t: 40, e: 3, unaVia: true }] };
    render(<TabEditor grafo={grafo} setGrafo={(g) => cambios.push(g)} onRestablecer={() => undefined} />);
    elegir('Lugar 1', 'CAR');
    elegir('Lugar 2', 'ALA');
    fireEvent.click(screen.getByRole('button', { name: 'Agregar calle' }));
    expect(cambios).toHaveLength(0);
    expect(screen.getByText(/ya existe/i)).toBeTruthy();
  });

  it('al borrar un lugar, una intersección a la que solo llegan calles (sin salida) también se quita', () => {
    const cambios: Grafo[] = [];
    // P → I ← R (de una vía hacia I) e I → Q: sin Q, de I ya no se puede salir.
    const grafo: Grafo = {
      lugares: [
        { id: 'P', nombre: 'P', x: 0, y: 0 },
        { id: 'R', nombre: 'R', x: 0, y: 0 },
        { id: 'Q', nombre: 'Q', x: 0, y: 0 },
        { id: 'I', nombre: 'Cruce', x: 0, y: 0, tipo: 'interseccion' },
      ],
      calles: [
        { a: 'P', b: 'I', d: 1, t: 1, e: 1, unaVia: true },
        { a: 'R', b: 'I', d: 1, t: 1, e: 1, unaVia: true },
        { a: 'I', b: 'Q', d: 1, t: 1, e: 1, unaVia: true },
      ],
    };
    render(<TabEditor grafo={grafo} setGrafo={(g) => cambios.push(g)} onRestablecer={() => undefined} />);
    fireEvent.click(screen.getByLabelText('Eliminar Q'));
    expect(cambios[0].lugares.map((l) => l.id)).toEqual(['P', 'R']);
    expect(cambios[0].calles).toEqual([]);
  });
});
