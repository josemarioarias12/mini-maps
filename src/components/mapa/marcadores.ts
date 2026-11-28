import type { Map as MLMap, Marker } from 'maplibre-gl';
import { etiquetasVisibles } from '../../lib/etiquetas';
import type { CajaEtiqueta, Obstaculo } from '../../lib/etiquetas';
import type { Lugar } from '../../lib/tipos';

type MapLibre = typeof import('maplibre-gl');

export interface Marcador {
  marker: Marker;
  el: HTMLButtonElement;
  etiqueta: HTMLSpanElement;
  insignia: HTMLSpanElement;
  lngLat: [number, number];
}

export interface EstadoMarcador {
  origen: boolean;
  destino: boolean;
  alcanzable: boolean;
}

/** Medidas en px (deben coincidir con .mk y .mk-etiqueta en styles.css). */
const RADIO_PX = 9;
const RADIO_GRANDE_PX = 14; // origen y destino
const MARGEN_ETIQUETA_PX = 3;
const ALTO_ETIQUETA_PX = 14;
const ANCHO_CARACTER_PX = 6.2; // Inter 600 a 11 px, aproximado (evita medir el DOM en cada cuadro)

export const nombreCorto = (l: Lugar): string => l.nombre.split(' – ')[0];

/** Crea el marcador de un lugar. El aria-label se pone DESPUÉS de addTo: MapLibre lo reemplaza por «Map marker». */
export function crearMarcador(ml: MapLibre, mapa: MLMap, l: Lugar, indice: number, onClick: (conTeclado: boolean) => void): Marcador {
  const lngLat: [number, number] = [l.lng as number, l.lat as number];
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'mk';
  el.title = l.nombre;
  el.style.animationDelay = `${indice * 40}ms`;
  const insignia = document.createElement('span');
  insignia.className = 'mk-insignia';
  insignia.setAttribute('aria-hidden', 'true');
  const etiqueta = document.createElement('span');
  etiqueta.className = 'mk-etiqueta';
  etiqueta.textContent = nombreCorto(l);
  el.append(insignia, etiqueta);
  el.addEventListener('click', (ev) => {
    ev.stopPropagation();
    onClick(ev.detail === 0); // detail 0: activado con Enter/Espacio, no con el mouse
  });
  const marker = new ml.Marker({ element: el }).setLngLat(lngLat).addTo(mapa);
  el.setAttribute('aria-label', l.nombre);
  return { marker, el, etiqueta, insignia, lngLat };
}

/**
 * Aplica origen/destino/alcanzable con classList: asignar `className` borraba las clases
 * `maplibregl-marker*` y el marcador perdía su posición (se desplazaba al hacer zoom).
 */
export function aplicarEstado({ el, insignia }: Marcador, estado: EstadoMarcador): void {
  el.classList.toggle('origen', estado.origen);
  el.classList.toggle('destino', estado.destino);
  el.classList.toggle('alcanzable', estado.alcanzable && !estado.origen);
  insignia.textContent = estado.origen ? 'O' : estado.destino ? 'D' : '';
}

export const prioridadEtiqueta = (e: EstadoMarcador): number => (e.origen ? 3 : e.destino ? 2 : e.alcanzable ? 1 : 0);

/** Oculta los nombres que se enciman entre sí (gana el de mayor prioridad) o que tapa el punto de un lugar igual o más importante. */
export function ordenarEtiquetas(mapa: MLMap, marcadores: Map<string, Marcador>, estadoDe: (id: string) => EstadoMarcador): void {
  const medidas = [...marcadores].map(([id, m]) => {
    const estado = estadoDe(id);
    const { x, y } = mapa.project(m.lngLat);
    const radio = estado.origen || estado.destino ? RADIO_GRANDE_PX : RADIO_PX;
    return { id, m, estado, x, y, radio };
  });
  const puntos: Obstaculo[] = medidas.map(({ id, estado, x, y, radio }) => ({
    id,
    izq: x - radio,
    arriba: y - radio,
    ancho: 2 * radio,
    alto: 2 * radio,
    prioridad: prioridadEtiqueta(estado),
  }));
  const cajas: CajaEtiqueta[] = medidas.map(({ id, m, estado, x, y, radio }) => {
    const ancho = (m.etiqueta.textContent ?? '').length * ANCHO_CARACTER_PX;
    return { id, izq: x - ancho / 2, arriba: y + radio + MARGEN_ETIQUETA_PX, ancho, alto: ALTO_ETIQUETA_PX, prioridad: prioridadEtiqueta(estado) };
  });
  const visibles = etiquetasVisibles(cajas, puntos);
  marcadores.forEach((m, id) => m.etiqueta.classList.toggle('mk-etiqueta-oculta', !visibles.has(id)));
}
