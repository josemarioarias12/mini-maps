// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MapaSVG } from '../components/MapaSVG';
import { formato } from '../components/TablaMatriz';
import { VistaRuta } from '../components/mapa/VistaRuta';
import { VistaAlcance, VistaAvanzada, VistaCaminos, VistaDatos, VistaEditor } from '../components/mapa/Vistas';
import { useCalculos } from '../hooks/useCalculos';
import { CONTROLES_EQUILIBRADOS } from '../lib/controles';
import { submatriz } from '../lib/matrices';
import { accesibilidadDe } from '../lib/accesibilidad';
import { lugaresVisibles } from '../lib/lugares';
import { useApp } from '../store/useApp';
import type { Grafo } from '../lib/tipos';

// Con los datos reales la red tiene lugares E intersecciones; estas pruebas usan una red así, armada a mano,
// para no depender de real.json: P ─ I1 ─ I2 ─ Q, con R colgando de I1.
const RED: Grafo = {
  lugares: [
    { id: 'P', nombre: 'Santa Ana', x: 100, y: 300, lat: 9.93, lng: -84.18, tipo: 'lugar' },
    { id: 'Q', nombre: 'Cartago', x: 900, y: 300, lat: 9.86, lng: -83.92, tipo: 'lugar' },
    { id: 'R', nombre: 'Heredia', x: 400, y: 100, lat: 10.0, lng: -84.12, tipo: 'lugar' },
    { id: 'I1', nombre: 'Cruce Ruta 27 / Ruta 3', x: 400, y: 300, lat: 9.93, lng: -84.1, tipo: 'interseccion' },
    { id: 'I2', nombre: 'Cruce Ruta 2', x: 700, y: 300, lat: 9.9, lng: -84.0, tipo: 'interseccion' },
  ],
  calles: [
    { a: 'P', b: 'I1', d: 8, t: 9, e: 3, corredor: 'Ruta 27' },
    { a: 'I1', b: 'I2', d: 12, t: 14, e: 4, corredor: 'Ruta 39' },
    { a: 'I2', b: 'Q', d: 15, t: 16, e: 3, corredor: 'Ruta 2' },
    { a: 'I1', b: 'R', d: 9, t: 12, e: 5, corredor: 'Ruta 3' },
  ],
};

function Panel({ vista }: { vista: 'ruta' | 'alcance' | 'caminos' | 'avanzado' | 'datos' | 'editor' }) {
  const calc = useCalculos();
  if (vista === 'ruta') return <VistaRuta calc={calc} reproduciendo={false} terminada={false} onReproducir={() => undefined} conAnimacion />;
  if (vista === 'alcance') return <VistaAlcance calc={calc} />;
  if (vista === 'caminos') return <VistaCaminos calc={calc} />;
  if (vista === 'avanzado') return <VistaAvanzada calc={calc} />;
  if (vista === 'datos') return <VistaDatos />;
  return <VistaEditor />;
}
const montar = (vista: Parameters<typeof Panel>[0]['vista']) => render(<MemoryRouter><Panel vista={vista} /></MemoryRouter>);

beforeEach(() => {
  useApp.setState({ grafo: RED, historial: [], origen: 'P', destino: 'Q', controles: CONTROLES_EQUILIBRADOS, alternativa: 'personalizada', tMax: 60, k: 3 });
});
afterEach(cleanup);

describe('Red vial: las intersecciones no se ofrecen como lugares', () => {
  it('el buscador de origen no lista intersecciones', () => {
    montar('ruta');
    const campo = screen.getByLabelText(/^Origen/i);
    fireEvent.focus(campo);
    fireEvent.change(campo, { target: { value: 'Cruce' } });
    expect(screen.getByText('Sin resultados')).toBeTruthy();
  });

  it('«¿Hasta dónde llego?» cuenta y lista solo lugares', () => {
    montar('alcance');
    expect(screen.getByText(/llega a 3 de 3 lugares/i)).toBeTruthy();
    expect(screen.queryByText(/Cruce/)).toBeNull();
  });

  it('«Sobre los datos» lista los lugares y resume la red', () => {
    montar('datos');
    expect(screen.getByText('Lugares (3)')).toBeTruthy();
    expect(screen.getByText(/2 intersecciones/)).toBeTruthy();
    expect(screen.queryByText(/Cruce Ruta 2/)).toBeNull();
  });

  it('«Sobre los datos» explica los cruces copiados por giros prohibidos (I1 e I1~2) y los cuenta como un solo cruce', () => {
    const conCopia: Grafo = {
      lugares: [...RED.lugares, { ...RED.lugares[3], id: 'I1~2' }, { ...RED.lugares[3], id: 'P@1', nombre: 'Acceso a Santa Ana' }],
      calles: [...RED.calles, { a: 'P', b: 'I1~2', d: 8, t: 9, e: 3, unaVia: true }],
    };
    useApp.setState({ grafo: conCopia });
    montar('datos');
    expect(screen.getByText(/2 intersecciones/)).toBeTruthy();
    expect(screen.getByText(/1 cruce con giros prohibidos/)).toBeTruthy();
  });

  it('el editor no ofrece borrar intersecciones como si fueran lugares', () => {
    montar('editor');
    expect(screen.getByText('Lugares (3)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Eliminar Cruce/ })).toBeNull();
  });

  it('el mapa esquemático dibuja las intersecciones como puntos, sin botón ni nombre', () => {
    render(<MapaSVG grafo={RED} origen="P" destino="Q" ruta={['P', 'I1', 'I2', 'Q']} isocrona={null} etiquetaCalle={(c) => String(c.t)} onSeleccionar={() => undefined} />);
    expect(screen.getAllByRole('button')).toHaveLength(3);
    expect(screen.queryByText(/Cruce/)).toBeNull();
  });
});

describe('Esquema SVG: calles de una sola vía', () => {
  // Entre P y Q hay dos calles de una vía, una por sentido (como una vía de dos calzadas).
  const DOS_CALZADAS: Grafo = {
    lugares: [
      { id: 'P', nombre: 'Pavas', x: 100, y: 100, tipo: 'lugar' },
      { id: 'Q', nombre: 'Curridabat', x: 600, y: 100, tipo: 'lugar' },
    ],
    calles: [
      { a: 'P', b: 'Q', d: 5, t: 8, e: 3, unaVia: true },
      { a: 'Q', b: 'P', d: 5.2, t: 9, e: 3, unaVia: true },
    ],
  };

  it('solo resalta la calzada del sentido del viaje y marca el sentido con una flecha', () => {
    const { container } = render(
      <MapaSVG grafo={DOS_CALZADAS} origen="Q" destino="P" ruta={['Q', 'P']} isocrona={null} etiquetaCalle={(c) => String(c.t)} onSeleccionar={() => undefined} />,
    );
    expect(container.querySelectorAll('.ruta-animada')).toHaveLength(1);
    expect(screen.getAllByText(/^\d/).map((t) => t.textContent)).toEqual(['8', '9']); // cada calzada con su peso
    expect(container.querySelectorAll('[marker-mid="url(#flecha-sentido)"]')).toHaveLength(2);
  });
});

describe('Red vial: matrices legibles en el modo avanzado', () => {
  it('submatriz toma solo las filas y columnas pedidas', () => {
    const M = [[0, 1, 2], [3, 4, 5], [6, 7, 8]];
    expect(submatriz(M, [2, 0])).toEqual([[8, 6], [2, 0]]);
  });

  it('las matrices y la tabla de Dijkstra muestran los vértices de la ruta, no toda la red', () => {
    montar('avanzado');
    const tablas = screen.getAllByRole('table');
    const columnas = (t: HTMLElement) => within(t).getAllByRole('columnheader').length;
    // ruta P → I1 → I2 → Q: Dijkstra con «it.» y «visita» + 4 vértices; matrices con esquina + 4 vértices
    expect(columnas(tablas[0])).toBe(2 + 4);
    expect(columnas(tablas[1])).toBe(1 + 4);
    // filas: solo las iteraciones que fijan un vértice de la ruta (R se fija antes que I2, pero no está en la ruta)
    expect(within(tablas[0]).getAllByRole('row')).toHaveLength(1 + 4);
    expect(screen.getByText(/de la red completa \(5 × 5\)/i)).toBeTruthy();
  });

  it('sin ruta elegida, el modo avanzado muestra las matrices de los lugares (no de toda la red)', () => {
    useApp.setState({ origen: null, destino: null });
    montar('avanzado');
    const tablas = screen.getAllByRole('table');
    expect(within(tablas[0]).getAllByRole('columnheader')).toHaveLength(1 + lugaresVisibles(RED).length);
  });

  it('R se calcula una vez por grafo (con cientos de vértices es costosa) y solo la vista que la usa la pide', () => {
    expect(accesibilidadDe(RED)).toBe(accesibilidadDe(RED));
    expect(accesibilidadDe({ ...RED })).not.toBe(accesibilidadDe(RED)); // otro grafo (p. ej. editado): se recalcula
    expect('R' in renderHookCalculos()).toBe(false); // abrir el mapa no la calcula
  });

  it('los números enormes de R se muestran en notación científica', () => {
    expect(formato(1.2345e50, 0)).toBe('1.23e+50');
    expect(formato(42, 0)).toBe('42');
  });

  it('borrar un lugar en el editor no deja intersecciones colgando', () => {
    montar('editor');
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar Cartago' }));
    const ids = useApp.getState().grafo.lugares.map((l) => l.id);
    expect(ids).not.toContain('I2'); // I2 solo llevaba a Cartago
    expect(ids).toContain('I1'); // I1 sigue uniendo Santa Ana con Heredia
  });

  it('«¿De cuántas formas?» dice cuántos tramos tiene el recorrido más corto en tramos', () => {
    montar('caminos');
    expect(screen.getByText(/con menos tramos usa 3/i)).toBeTruthy(); // P → I1 → I2 → Q
  });

  it('«¿De cuántas formas?» muestra Mᵏ y R entre lugares (filas y columnas de los lugares)', () => {
    montar('caminos');
    const tablas = screen.getAllByRole('table', { hidden: true });
    expect(within(tablas[0]).getAllByRole('columnheader', { hidden: true })).toHaveLength(1 + lugaresVisibles(RED).length);
  });
});

/** Lo que devuelve useCalculos con el estado actual. */
function renderHookCalculos(): object {
  let valor: object = {};
  function Sonda() {
    valor = useCalculos();
    return null;
  }
  render(<Sonda />);
  return valor;
}
