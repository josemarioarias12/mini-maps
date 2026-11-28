// Verificación EXHAUSTIVA de legalidad con OSRM (funciones puras, probadas con Vitest).
//
// OSRM conoce las reglas de OpenStreetMap: sentidos de vía, giros prohibidos y vueltas en U. En vez de revisar
// algunas rutas, se revisan las piezas con que Dijkstra arma TODAS las rutas posibles (con cualquier peso):
//  - cada GIRO: entrar a un vértice por una calle y salir por otra (sin devolverse al mismo vértice: un camino
//    mínimo nunca lo repite; a una COPIA de un cruce sí, y eso se revisa como cualquier otro giro). Se le pide a
//    OSRM ir de un punto de la calle de entrada a uno de la de salida, a ≤ 150 m del cruce y con el rumbo del
//    viaje; si tiene que dar una vuelta mucho más larga, ese giro no se puede hacer manejando.
//  - cada CALLE larga: recorrerla en su sentido entre esos puntos (de 150 m después del inicio a 150 m antes del final).
// Si todas las piezas son legales, cualquier ruta que las encadene también lo es.
import { haversineM } from './lib-datos.mjs';

const FACTOR_DESVIO = 1.2;
const DESVIO_EXTRA_M = 100; // menos que dar la vuelta a una manzana (~300 m)
const PASO_CALLE_M = 300;
const CERCA_DEL_CRUCE_M = 150; // los puntos de un giro van a lo sumo a esto del cruce: un desvío no se diluye en una calle larga
const MIN_VUELTA_M = 40; // una calle más corta no se puede juzgar al revés (sus extremos son parte de los cruces)

const largo = (linea) => linea.slice(1).reduce((s, p, i) => s + haversineM(linea[i], p), 0);
const rad = (g) => (g * Math.PI) / 180;

/** Rumbo (grados desde el norte, en sentido horario) de a hacia b. */
function rumbo(a, b) {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Punto a `m` metros del inicio del trazado y el rumbo del segmento en que cae. */
function puntoEn(linea, m) {
  let acumulado = 0;
  for (let i = 1; i < linea.length; i++) {
    const seg = haversineM(linea[i - 1], linea[i]);
    if (acumulado + seg >= m && seg > 0) {
      const f = (m - acumulado) / seg;
      const punto = [linea[i - 1][0] + (linea[i][0] - linea[i - 1][0]) * f, linea[i - 1][1] + (linea[i][1] - linea[i - 1][1]) * f];
      return { punto, rumbo: rumbo(linea[i - 1], linea[i]) };
    }
    acumulado += seg;
  }
  const n = linea.length;
  return { punto: linea[n - 1], rumbo: rumbo(linea[n - 2], linea[n - 1]) };
}

/** Donde empieza la calle de un vértice: el acceso del lugar o su posición. */
const puntoDe = (v) => v.acceso ?? [v.lng, v.lat];

/** Trazado de la calle orientado para que empiece en el vértice `desde`. */
function orientar(calle, desde) {
  const g = calle.geometria;
  const p = puntoDe(desde);
  return haversineM(g[0], p) <= haversineM(g[g.length - 1], p) ? g : [...g].reverse();
}

const agregar = (mapa, clave, valor) => mapa.set(clave, [...(mapa.get(clave) ?? []), valor]);

/**
 * Todos los giros de la red (formato de real.json): para cada vértice, cada calle por la que se llega (en su
 * sentido) combinada con cada calle por la que se sale, salvo volver al vértice de donde se vino y salvo pasar a
 * través de un lugar (de su conector a su conector; scripts/lib-giros.mjs). Llegar a un lugar y salir de él sí cuentan.
 * Cada lado trae `de`, `a` y su trazado `linea` orientado en el sentido del viaje.
 */
export function giros(red) {
  const porId = new Map(red.lugares.map((v) => [v.id, v]));
  const entran = new Map();
  const salen = new Map();
  for (const calle of red.calles) {
    const sentidos = calle.unaVia ? [[calle.a, calle.b]] : [[calle.a, calle.b], [calle.b, calle.a]];
    for (const [de, a] of sentidos) {
      const lado = { calle, de, a, linea: orientar(calle, porId.get(de)) };
      agregar(salen, de, lado);
      agregar(entran, a, lado);
    }
  }
  return red.lugares.flatMap((v) =>
    (entran.get(v.id) ?? []).flatMap((entrada) =>
      (salen.get(v.id) ?? [])
        // Pasar A TRAVÉS de un lugar (de conector a conector) no se revisa: la app nunca atraviesa un lugar.
        .filter((salida) => salida.a !== entrada.de && !(entrada.calle.conector && salida.calle.conector))
        .map((salida) => ({ vertice: v.id, entrada, salida })),
    ),
  );
}

/** Puntos repartidos (a ≤ 300 m) entre `desde` y `hasta` metros del trazado, con la distancia entre cada par. */
function puntosEntre(linea, desde, hasta) {
  const n = Math.max(1, Math.ceil((hasta - desde) / PASO_CALLE_M));
  const posiciones = Array.from({ length: n + 1 }, (_, k) => desde + ((hasta - desde) * k) / n);
  return { puntos: posiciones.map((m) => puntoEn(linea, m)), esperadosM: posiciones.slice(1).map((m, i) => m - posiciones[i]) };
}

/**
 * Puntos para OSRM: de la calle de entrada a la de salida, a ≤ 150 m del cruce (la mitad si la calle es corta). Si
 * un lado es el conector de un lugar (salir del lugar o llegar a él), ese punto es el acceso mismo, sin rumbo.
 */
export function controlDeGiro({ entrada, salida }) {
  const [le, ls] = [largo(entrada.linea), largo(salida.linea)];
  const [antes, despues] = [Math.min(le / 2, CERCA_DEL_CRUCE_M), Math.min(ls / 2, CERCA_DEL_CRUCE_M)];
  const acceso = (lado, punto) => (lado.calle.conector ? { punto, rumbo: null } : null);
  // El conector de una salida empieza en el lugar; el de una llegada termina en él.
  const desde = acceso(entrada, entrada.linea[0]) ?? puntoEn(entrada.linea, le - antes);
  const hasta = acceso(salida, salida.linea[salida.linea.length - 1]) ?? puntoEn(salida.linea, despues);
  return { puntos: [desde, hasta], esperadoM: (entrada.calle.conector ? 0 : antes) + (salida.calle.conector ? 0 : despues) };
}

/** Puntos para recorrer una calle en su sentido entre los puntos de los giros. Null si los giros ya la cubren. */
export function controlDeCalle(linea) {
  const total = largo(linea);
  return total <= 2 * CERCA_DEL_CRUCE_M ? null : puntosEntre(linea, CERCA_DEL_CRUCE_M, total - CERCA_DEL_CRUCE_M);
}

/**
 * Puntos para recorrer una calle AL REVÉS, lejos de sus extremos (del 30 % al 70 %, o de 150 m a 150 m antes del
 * final si es larga): sirve para saber si una calle que OSRM solo recorrió en un sentido es de doble sentido.
 */
export function controlDeVuelta(linea) {
  const total = largo(linea);
  if (total < MIN_VUELTA_M) return null;
  const vuelta = [...linea].reverse();
  return total < 4 * CERCA_DEL_CRUCE_M ? puntosEntre(vuelta, total * 0.3, total * 0.7) : puntosEntre(vuelta, CERCA_DEL_CRUCE_M, total - CERCA_DEL_CRUCE_M);
}

/** ¿El camino legal de OSRM es demasiado más largo que el nuestro? (vuelta a la manzana, buscar dónde girar…) */
export const esDesvio = (esperadoM, osrmM) => osrmM > esperadoM * FACTOR_DESVIO + DESVIO_EXTRA_M;
