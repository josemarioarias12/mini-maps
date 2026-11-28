// El build ESM solo exporta `default` (sus tipos declaran exportaciones con nombre, que no existen en ESM).
import polygonClipping from 'polygon-clipping';
import { calleEntre } from './calles';
import { esLugar } from './lugares';
import type { Calle, Grafo } from './tipos';
import type { Alcanzable } from './isocronas';

export type LngLat = [number, number];

const rad = (g: number): number => (g * Math.PI) / 180;

/** Distancia en km entre dos puntos [lng, lat]. */
export function distanciaKm(a: LngLat, b: LngLat): number {
  const h = Math.sin(rad(b[1] - a[1]) / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(rad(b[0] - a[0]) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.sqrt(h));
}

/** ¿Todos los lugares tienen latitud y longitud? (si no, se usa el mapa esquemático) */
export function tieneCoordenadas(g: Grafo): boolean {
  return g.lugares.length > 0 && g.lugares.every((l) => l.lat !== undefined && l.lng !== undefined);
}

export function posicion(g: Grafo, id: string): LngLat | null {
  const l = g.lugares.find((x) => x.id === id);
  return l && l.lat !== undefined && l.lng !== undefined ? [l.lng, l.lat] : null;
}

/** Donde empiezan y terminan las calles de un vértice: el acceso del lugar si lo tiene; si no, su posición. */
export function puntoDeRuta(g: Grafo, id: string): LngLat | null {
  return g.lugares.find((x) => x.id === id)?.acceso ?? posicion(g, id);
}

/** Trazado de una calle orientado para que empiece en `desde` (el real si existe; si no, una recta). */
export function geometriaOrientada(g: Grafo, c: Calle, desde: string): LngLat[] {
  const A = puntoDeRuta(g, desde);
  const B = puntoDeRuta(g, desde === c.a ? c.b : c.a);
  if (!A || !B) return [];
  const geo = c.geometria;
  if (!geo || geo.length < 2) return [A, B];
  const orientada = distanciaKm(geo[0], A) <= distanciaKm(geo[geo.length - 1], A);
  return (orientada ? geo : [...geo].reverse()).map((p) => [p[0], p[1]] as LngLat);
}

const MISMO_PUNTO_KM = 0.003; // dos puntos del trazo a menos de 3 m son el mismo punto de la calle
const RADIO_CRUCE_KM = 0.04; // radio de un cruce fusionado (RADIO_INTERCAMBIO_M en scripts/generar-datos.mjs)

/**
 * Une el tramo de la calle siguiente al trazo. Si el trazo llega al centro de un cruce fusionado (fuera de la
 * calzada) y la calle siguiente sale de ahí regresando por donde entró, esa ida y vuelta no se dibuja: el carro sigue
 * de largo. Solo se busca en la unión de las dos calles y a lo sumo a 40 m del cruce a cada lado; una vuelta en U de
 * verdad no pasa así por un cruce (no es un giro legal: scripts/lib-legalidad.mjs).
 */
function unirSinGancho(trazo: LngLat[], tramo: LngLat[]): LngLat[] {
  if (!trazo.length) return tramo;
  let atras = 0;
  for (let i = trazo.length - 2; i >= 0; i--) {
    atras += distanciaKm(trazo[i], trazo[i + 1]);
    if (atras > RADIO_CRUCE_KM) break;
    let adelante = 0;
    for (let j = 1; j < tramo.length; j++) {
      adelante += distanciaKm(tramo[j - 1], tramo[j]);
      if (adelante > RADIO_CRUCE_KM) break;
      if (distanciaKm(trazo[i], tramo[j]) < MISMO_PUNTO_KM) return [...trazo.slice(0, i + 1), ...tramo.slice(j + 1)];
    }
  }
  return [...trazo, ...tramo.slice(1)];
}

/** Trazado completo de una ruta (índices de lugares) uniendo el trazado real de cada calle. */
export function trazarRuta(g: Grafo, ruta: number[]): LngLat[] {
  return ruta.slice(0, -1).reduce<LngLat[]>((trazo, v, i) => {
    const de = g.lugares[v].id;
    const c = calleEntre(g, de, g.lugares[ruta[i + 1]].id);
    return c ? unirSinGancho(trazo, geometriaOrientada(g, c, de)) : trazo;
  }, []);
}

export function longitudKm(coords: LngLat[]): number {
  let t = 0;
  for (let i = 1; i < coords.length; i++) t += distanciaKm(coords[i - 1], coords[i]);
  return t;
}

/** Punto situado a la fracción `f` (0-1) del recorrido. */
export function interpolar(coords: LngLat[], f: number): LngLat {
  if (coords.length === 0) return [0, 0];
  let objetivo = Math.min(1, Math.max(0, f)) * longitudKm(coords);
  for (let i = 1; i < coords.length; i++) {
    const seg = distanciaKm(coords[i - 1], coords[i]);
    if (objetivo <= seg || i === coords.length - 1) {
      const t = seg === 0 ? 0 : Math.min(1, objetivo / seg);
      return [coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t, coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t];
    }
    objetivo -= seg;
  }
  return coords[coords.length - 1];
}

/** Primeros `f` (0-1) del recorrido, con el último punto interpolado. */
export function trozoHasta(coords: LngLat[], f: number): LngLat[] {
  if (coords.length < 2 || f >= 1) return coords;
  if (f <= 0) return [coords[0]];
  const total = longitudKm(coords);
  let acumulado = 0;
  const salida: LngLat[] = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const seg = distanciaKm(coords[i - 1], coords[i]);
    if (acumulado + seg >= f * total) {
      salida.push(interpolar(coords, f));
      return salida;
    }
    acumulado += seg;
    salida.push(coords[i]);
  }
  return salida;
}

/** Límites [oeste, sur, este, norte] (formato de MapLibre fitBounds). */
export function limites(coords: LngLat[]): [number, number, number, number] | null {
  if (coords.length === 0) return null;
  const xs = coords.map((c) => c[0]);
  const ys = coords.map((c) => c[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function circulo(centro: LngLat, radioKm: number, pasos = 24): LngLat[] {
  const dLat = radioKm / 110.574;
  const dLng = radioKm / (111.32 * Math.cos(rad(centro[1])));
  return Array.from({ length: pasos }, (_, i) => {
    const t = (i / pasos) * 2 * Math.PI;
    return [centro[0] + dLng * Math.cos(t), centro[1] + dLat * Math.sin(t)] as LngLat;
  });
}

/** Casco convexo (cadena monótona de Andrew). */
export function cascoConvexo(puntos: LngLat[]): LngLat[] {
  const p = [...puntos].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cruz = (o: LngLat, a: LngLat, b: LngLat): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const construir = (lista: LngLat[]): LngLat[] => {
    const h: LngLat[] = [];
    for (const q of lista) {
      while (h.length >= 2 && cruz(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...construir(p), ...construir([...p].reverse())];
}

/** Zona sombreada: lista de polígonos; cada polígono = [borde exterior, ...huecos] (MultiPolygon de GeoJSON). */
export type Zona = LngLat[][][];

const RADIO_LUGAR_KM = 0.8; // margen alrededor de cada lugar alcanzable
const RADIO_CALLE_KM = 0.45; // ancho (a cada lado) del tramo de calle recorrido
const PASO_CALLE_KM = 0.6; // < 2·RADIO_CALLE_KM para que los círculos se solapen y el tramo quede continuo
const RADIO_FUERA_KM = 0.2; // hueco alrededor de un lugar al que no se llega a tiempo (aunque pase cerca una calle alcanzable)

/** Puntos cada `pasoKm` a lo largo del trazado (incluye los dos extremos). */
export function muestrear(coords: LngLat[], pasoKm: number): LngLat[] {
  if (coords.length < 2) return coords;
  const total = longitudKm(coords);
  const n = Math.max(1, Math.ceil(total / pasoKm));
  return Array.from({ length: n + 1 }, (_, k) => interpolar(coords, k / n));
}

/** Tramos de calle que se alcanzan a recorrer desde los lugares alcanzables con el tiempo que sobra. */
function tramosRecorridos(g: Grafo, tiempos: Map<string, number>, tMax: number): LngLat[][] {
  const fraccion = (desde: string, c: Calle): number => {
    const t = tiempos.get(desde);
    return t === undefined || c.t <= 0 ? 0 : Math.min(1, Math.max(0, (tMax - t) / c.t));
  };
  return g.calles.flatMap((c) => {
    const [fa, fb] = [fraccion(c.a, c), c.unaVia ? 0 : fraccion(c.b, c)]; // una calle de una vía solo se recorre desde A
    if (fa + fb >= 1) return [geometriaOrientada(g, c, c.a)]; // la calle completa queda cubierta
    return [
      ...(fa > 0 ? [trozoHasta(geometriaOrientada(g, c, c.a), fa)] : []),
      ...(fb > 0 ? [trozoHasta(geometriaOrientada(g, c, c.b), fb)] : []),
    ];
  });
}

const anilloCerrado = (anillo: LngLat[]): LngLat[] => [...anillo, anillo[0]];

/**
 * Zona de la isócrona calculada con NUESTRO Dijkstra sobre T: unión de un círculo alrededor
 * de cada lugar alcanzable y de una franja a lo largo de lo que se alcanza a recorrer de cada calle.
 * A diferencia de un casco convexo, no cubre lugares a los que no se llega: alrededor de cada uno queda un hueco,
 * porque estar cerca de una calle alcanzable no basta (con calles de una vía, entrar puede exigir dar la vuelta).
 */
export function poligonoIsocrona(g: Grafo, alcanzables: Alcanzable[], tMax: number): Zona | null {
  const tiempos = new Map<string, number>();
  const piezas: LngLat[][][] = [];
  for (const a of alcanzables) {
    const l = g.lugares[a.indice];
    const p = posicion(g, l.id);
    if (!p) continue;
    tiempos.set(l.id, a.tiempo);
    // Un lugar alcanzable es «su pueblo» (radio mayor); una intersección es solo un punto de la calle.
    piezas.push([anilloCerrado(esLugar(l) ? circulo(p, RADIO_LUGAR_KM) : circulo(p, RADIO_CALLE_KM, 12))]);
  }
  for (const tramo of tramosRecorridos(g, tiempos, tMax)) {
    for (const punto of muestrear(tramo, PASO_CALLE_KM)) piezas.push([anilloCerrado(circulo(punto, RADIO_CALLE_KM, 12))]);
  }
  if (piezas.length === 0) return null;
  const [primera, ...resto] = piezas;
  const fuera = g.lugares
    .filter((l) => esLugar(l) && !tiempos.has(l.id))
    .flatMap((l) => {
      const p = posicion(g, l.id);
      return p ? [[anilloCerrado(circulo(p, RADIO_FUERA_KM, 16))]] : [];
    });
  try {
    const union = polygonClipping.union(primera, ...resto);
    return fuera.length ? polygonClipping.difference(union, ...fuera) : union;
  } catch (error: unknown) {
    // La unión puede fallar con geometrías casi coincidentes («Unable to complete output ring»).
    // Sin unir, los solapes se ven un poco más oscuros, pero el mapa sigue funcionando.
    console.warn('No se pudo unir la zona de la isócrona; se muestran los círculos sin unir.', error);
    return piezas;
  }
}
