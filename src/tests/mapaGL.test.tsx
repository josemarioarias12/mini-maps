// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { MapaGL } from '../components/mapa/MapaGL';
import { GRAFO_EJEMPLO, copiarGrafo } from '../data/ejemplo';
import type { LngLat, Zona } from '../lib/geo';
import { AttributionControl, Map as MapaFalso, Popup as PopupFalso } from './fakes/maplibreFalso';

vi.mock('maplibre-gl', () => import('./fakes/maplibreFalso'));

type Props = ComponentProps<typeof MapaGL>;
const GRAFO = copiarGrafo(GRAFO_EJEMPLO);
const RUTA: LngLat[] = [[-84.1812, 9.9328], [-84.1, 9.93], [-83.9194, 9.8644]];

const propsBase = (cambios: Partial<Props> = {}): Props => ({
  grafo: GRAFO,
  oscuro: false,
  origen: 'SAN',
  destino: 'CAR',
  vista: 'ruta',
  ruta: RUTA,
  alternativas: [],
  isoPoligono: null,
  alcanzables: null,
  reproduciendo: false,
  ciclo: 0,
  onFin: () => undefined,
  onElegir: () => undefined,
  relleno: { izq: 0, abajo: 0 },
  escritorio: true,
  onListo: () => undefined,
  onError: () => undefined,
  ...cambios,
});

const ultimoMapa = (): MapaFalso | null => MapaFalso.ultimo;

/** Monta el mapa, espera a que cargue MapLibre (falso) y simula la primera carga del estilo. */
async function montar(props: Props) {
  MapaFalso.ultimo = null;
  let actuales = props;
  const vista = render(<MapaGL {...actuales} />);
  await waitFor(() => expect(ultimoMapa()).not.toBeNull());
  const mapa = ultimoMapa() as MapaFalso;
  act(() => mapa.cargar());
  const actualizar = (cambios: Partial<Props>) =>
    act(() => {
      actuales = { ...actuales, ...cambios };
      vista.rerender(<MapaGL {...actuales} />);
    });
  return { mapa, actualizar };
}

const marcador = (nombre: string) => document.querySelector<HTMLButtonElement>(`button.mk[title="${nombre}"]`) as HTMLButtonElement;
const etiquetaOculta = (nombre: string) => marcador(nombre).querySelector('.mk-etiqueta')?.classList.contains('mk-etiqueta-oculta');
const cuadrado = (r: number): Zona => [[[[-84.1 - r, 9.9 - r], [-84.1 + r, 9.9 - r], [-84.1 + r, 9.9 + r], [-84.1 - r, 9.9 + r], [-84.1 - r, 9.9 - r]]]];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Mapa real: marcadores', () => {
  it('conservan las clases con las que MapLibre los posiciona, también al cambiar origen y destino', async () => {
    const { actualizar } = await montar(propsBase());
    const marcadores = () => [...document.querySelectorAll('button.mk')];
    expect(marcadores()).toHaveLength(GRAFO.lugares.length);
    expect(marcadores().every((m) => m.classList.contains('maplibregl-marker'))).toBe(true);

    actualizar({ origen: 'ESC', destino: 'SAN' });
    expect(marcadores().every((m) => m.classList.contains('maplibregl-marker'))).toBe(true);
    expect(marcador('Escazú').classList.contains('origen')).toBe(true);
    expect(marcador('Santa Ana').classList.contains('destino')).toBe(true);
    expect(marcador('Santa Ana').querySelector('.mk-etiqueta')?.textContent).toBe('Santa Ana');
  });

  it('cada marcador se anuncia con el nombre de su lugar', async () => {
    await montar(propsBase());
    for (const l of GRAFO.lugares) expect(marcador(l.nombre).getAttribute('aria-label')).toBe(l.nombre);
  });
});

describe('Mapa real: red vial con intersecciones', () => {
  it('solo los lugares tienen marcador (las intersecciones son parte de las calles)', async () => {
    const conCruce = { ...GRAFO, lugares: [...GRAFO.lugares, { id: 'I01', nombre: 'Cruce Ruta 27', tipo: 'interseccion' as const, x: 0, y: 0, lat: 9.93, lng: -84.12 }] };
    await montar(propsBase({ grafo: conCruce }));
    expect(document.querySelectorAll('button.mk')).toHaveLength(GRAFO.lugares.length);
    expect(document.querySelector('button.mk[title="Cruce Ruta 27"]')).toBeNull();
  });
});

describe('Mapa real: acceso de los lugares', () => {
  it('sin ruta, une con un trazo punteado el marcador del origen y del destino con su acceso principal', async () => {
    const conAccesos = {
      ...GRAFO,
      lugares: GRAFO.lugares.map((l) => (l.id === 'SAN' || l.id === 'CAR' ? { ...l, acceso: [(l.lng as number) + 0.003, (l.lat as number) + 0.002] as [number, number] } : l)),
    };
    const { mapa } = await montar(propsBase({ grafo: conAccesos, origen: 'SAN', destino: 'CAR', ruta: null }));
    expect((mapa.getSource('accesos')?.data as { features: unknown[] }).features).toHaveLength(2);
  });
});

describe('Mapa real: el tramo a pie llega a donde empieza o termina la ruta (no a un punto fijo)', () => {
  it('con varios accesos, une el marcador con el acceso que usa la ruta', async () => {
    const conAccesos = {
      ...GRAFO,
      lugares: GRAFO.lugares.map((l) => (l.id === 'SAN' || l.id === 'CAR' ? { ...l, acceso: [(l.lng as number) + 0.003, (l.lat as number) + 0.002] as [number, number] } : l)),
    };
    const san = GRAFO.lugares.find((l) => l.id === 'SAN')!;
    const car = GRAFO.lugares.find((l) => l.id === 'CAR')!;
    const inicio: LngLat = [(san.lng as number) - 0.002, (san.lat as number) - 0.001]; // otro acceso de Santa Ana
    const fin: LngLat = [(car.lng as number) - 0.002, (car.lat as number) + 0.001]; // y otro de Cartago
    const { mapa } = await montar(propsBase({ grafo: conAccesos, origen: 'SAN', destino: 'CAR', ruta: [inicio, RUTA[1], fin] }));
    const tramos = (mapa.getSource('accesos')?.data as { features: { geometry: { coordinates: LngLat[] } }[] }).features.map((f) => f.geometry.coordinates);
    expect(tramos).toEqual([
      [[san.lng, san.lat], inicio],
      [[car.lng, car.lat], fin],
    ]);
  });
});

describe('Mapa real: movimiento reducido (preferencia del sistema)', () => {
  const pideReducir = () =>
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} }));

  it('no anima solo: muestra la ruta completa', async () => {
    pideReducir();
    const { mapa } = await montar(propsBase({ reproduciendo: false, ciclo: 1 }));
    expect(document.querySelector('.mk-coche')).toBeNull();
    expect((mapa.getSource('progreso')?.data as { features: unknown[] }).features).toHaveLength(1);
  });

  it('pero «Reproducir recorrido» sí anima el vehículo desde el inicio', async () => {
    pideReducir();
    const cuadros: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => cuadros.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    const onFin = vi.fn();
    const { actualizar } = await montar(propsBase({ reproduciendo: false, ciclo: 1, onFin }));

    actualizar({ reproduciendo: true });

    expect(document.querySelector('.mk-coche')).not.toBeNull();
    while (cuadros.length > 0) {
      const cuadro = cuadros.shift() as FrameRequestCallback;
      act(() => cuadro(performance.now() + 60_000));
    }
    expect(onFin).toHaveBeenCalled();
  });
});

describe('Mapa real: tarjeta al tocar un lugar', () => {
  it('permite elegirlo como destino y se cierra', async () => {
    const onElegir = vi.fn();
    await montar(propsBase({ onElegir }));
    act(() => marcador('Escazú').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })));
    const tarjeta = PopupFalso.ultimo?.contenido as HTMLElement;
    expect(tarjeta.textContent).toContain('Escazú');

    act(() => (tarjeta.querySelector('button.pp-destino') as HTMLButtonElement).click());

    expect(onElegir).toHaveBeenCalledWith('ESC', 'destino');
    expect(tarjeta.isConnected).toBe(false);
  });

  it('con el mouse no roba el foco (sin anillo de foco); con el teclado sí lo lleva a la tarjeta', async () => {
    await montar(propsBase());
    act(() => marcador('Escazú').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })));
    expect(PopupFalso.ultimo?.opciones?.focusAfterOpen).toBe(false);
    act(() => marcador('Escazú').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })));
    expect(PopupFalso.ultimo?.opciones?.focusAfterOpen).toBe(true);
  });
});

describe('Mapa real: sentido de las calles', () => {
  it('las calles de una sola vía llevan flechas de sentido, también después de cambiar el tema', async () => {
    const grafo = { ...GRAFO, calles: GRAFO.calles.map((c, i) => (i === 0 ? { ...c, unaVia: true } : c)) };
    const { mapa, actualizar } = await montar(propsBase({ grafo }));
    const propiedades = () => (mapa.getSource('calles')?.data as { features: { properties: { unaVia: boolean } }[] }).features.map((f) => f.properties.unaVia);
    expect(propiedades().filter(Boolean)).toHaveLength(1);
    expect(mapa.getLayer('calles-sentido')).toBeDefined();
    expect(mapa.hasImage('flecha-sentido')).toBe(true);
    // A la derecha del sentido de circulación: en una vía de dos calzadas las flechas opuestas no se superponen («✕»).
    const capa = mapa.getLayer('calles-sentido') as unknown as { layout: Record<string, unknown> };
    expect((capa.layout['icon-offset'] as number[])[1]).toBeGreaterThan(0);

    actualizar({ oscuro: true });
    act(() => mapa.terminarRecargaEstilo());
    expect(mapa.getLayer('calles-sentido')).toBeDefined();
    expect(mapa.hasImage('flecha-sentido')).toBe(true);
  });
});

describe('Mapa real: cambio de tema', () => {
  it('al cambiar el tema se vuelven a dibujar la ruta y las calles', async () => {
    const { mapa, actualizar } = await montar(propsBase());
    expect(mapa.getLayer('ruta-base')).toBeDefined();

    actualizar({ oscuro: true });
    act(() => mapa.terminarRecargaEstilo());

    expect(String(mapa.estilo)).toMatch(/dark-matter/);
    expect(mapa.getLayer('ruta-base')).toBeDefined();
    expect(mapa.getLayer('calles-linea')).toBeDefined();
    expect((mapa.getSource('ruta')?.data as { features: unknown[] }).features).toHaveLength(1);
    expect((mapa.getSource('calles')?.data as { features: unknown[] }).features).toHaveLength(GRAFO.calles.length);
  });
});

describe('Mapa real: animación del recorrido', () => {
  it('al terminar, el vehículo desaparece y no tapa el marcador de destino', async () => {
    const cuadros: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => cuadros.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    const onFin = vi.fn();
    await montar(propsBase({ reproduciendo: true, onFin }));
    expect(document.querySelector('.mk-coche')).not.toBeNull();

    while (cuadros.length > 0) {
      const cuadro = cuadros.shift() as FrameRequestCallback;
      act(() => cuadro(performance.now() + 60_000));
    }

    expect(onFin).toHaveBeenCalled();
    expect(document.querySelector('.mk-coche')).toBeNull();
  });
});

describe('Mapa real: cambiar de vista a mitad del recorrido', () => {
  it('al pasar a «¿Hasta dónde llego?» el vehículo no queda flotando sobre el mapa', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    const { actualizar } = await montar(propsBase({ reproduciendo: true }));
    expect(document.querySelector('.mk-coche')).not.toBeNull();

    actualizar({ vista: 'alcance', ruta: null, isoPoligono: cuadrado(0.01) });

    expect(document.querySelector('.mk-coche')).toBeNull();
  });
});

describe('Mapa real: encuadre', () => {
  it('recalcular la misma ruta no vuelve a encuadrar el mapa (respeta el zoom del usuario)', async () => {
    const { mapa, actualizar } = await montar(propsBase());
    const antes = mapa.encuadres.length;

    actualizar({ ruta: RUTA.map((p) => [...p] as LngLat) });

    expect(mapa.encuadres.length).toBe(antes);
  });
});

describe('Mapa real: recorrido completado', () => {
  it('recalcular la misma ruta (otro arreglo, mismo trazado) no borra el recorrido ya dibujado', async () => {
    const cuadros: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => cuadros.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    const { mapa, actualizar } = await montar(propsBase({ reproduciendo: true }));
    while (cuadros.length > 0) {
      const cuadro = cuadros.shift() as FrameRequestCallback;
      act(() => cuadro(performance.now() + 60_000));
    }
    actualizar({ reproduciendo: false });

    actualizar({ ruta: RUTA.map((p) => [...p] as LngLat) }); // p. ej. se movió un control y la ruta no cambió

    expect((mapa.getSource('progreso')?.data as { features: unknown[] }).features).toHaveLength(1);
  });
});

describe('Mapa real: atribución de OpenStreetMap', () => {
  it('queda donde el panel no la tapa: abajo a la derecha en escritorio, arriba a la izquierda en celular', async () => {
    const { mapa, actualizar } = await montar(propsBase({ escritorio: true }));
    const atribuciones = () => mapa.controles.filter((c) => c.control instanceof AttributionControl);
    expect(atribuciones().map((c) => c.posicion)).toEqual(['bottom-right']);

    actualizar({ escritorio: false });
    expect(atribuciones().map((c) => c.posicion)).toEqual(['top-left']);
  });
});

describe('Mapa real: isócrona', () => {
  it('mover el tiempo no reencuadra el mapa en cada paso, solo al terminar', async () => {
    const { mapa, actualizar } = await montar(propsBase({ vista: 'alcance', ruta: null, isoPoligono: cuadrado(0.01) }));
    await waitFor(() => expect(mapa.encuadres.length).toBeGreaterThan(0));
    const antes = mapa.encuadres.length;

    actualizar({ isoPoligono: cuadrado(0.02) });
    actualizar({ isoPoligono: cuadrado(0.03) });
    actualizar({ isoPoligono: cuadrado(0.04) });
    expect(mapa.encuadres.length).toBe(antes);

    await waitFor(() => expect(mapa.encuadres.length).toBe(antes + 1));
  });
});

describe('Mapa real: nombres de los lugares', () => {
  it('si dos nombres se enciman se oculta el menos importante, y reaparece al separarse', async () => {
    const { mapa } = await montar(propsBase({ origen: 'SAN' }));
    const separados = new Map(GRAFO.lugares.map((l, i) => [l.id, { x: i * 400, y: 100 }]));
    const lugarEn = (lng: number) => GRAFO.lugares.find((l) => l.lng === lng)?.id as string;
    // Belén cae justo sobre Santa Ana (el origen)
    mapa.proyectar = ([lng]) => separados.get(lugarEn(lng) === 'BEL' ? 'SAN' : lugarEn(lng))!;
    act(() => mapa.fire('move'));
    expect(etiquetaOculta('Belén')).toBe(true);
    expect(etiquetaOculta('Santa Ana')).toBe(false);

    mapa.proyectar = ([lng]) => separados.get(lugarEn(lng))!;
    act(() => mapa.fire('move'));
    expect(etiquetaOculta('Belén')).toBe(false);
  });
});
