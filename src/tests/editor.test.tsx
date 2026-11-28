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
