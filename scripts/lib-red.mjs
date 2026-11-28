// Red vial con intersecciones a partir de rutas reales de OSRM (funciones puras, probadas con Vitest).
//
// Idea: cada ruta de OSRM es una secuencia de nodos de OpenStreetMap. Al unir las rutas entre todos los
// lugares, los nodos donde las vías se separan o se juntan son INTERSECCIONES y cada tramo entre dos
// vértices (lugar o intersección) es una CALLE del grafo, tal como lo define el documento del proyecto:
// «los vértices representan lugares o intersecciones, mientras que las aristas representan las calles».
import { haversineM, remuestrear } from './lib-datos.mjs';

const RADIO_INTERCAMBIO_M = 150; // nodos más cercanos que esto son el mismo cruce o intercambio (rampas)
// Dos trazados EN EL MISMO SENTIDO a menos de esto en todo su recorrido son la misma vía (con el grafo dirigido, las dos
// calzadas son sentidos distintos: aquí solo se juntan representaciones de un mismo camino; una rampa que corre al lado
// de la vía principal, a 15–30 m, es otra vía y se conserva).
const TOLERANCIA_MISMA_VIA_M = 10;
const TOLERANCIA_MISMO_TRAZADO_M = 5; // la ida y la vuelta por los mismos nodos de OSM: una calle de doble sentido
const TOLERANCIA_TIEMPO_MISMA_VIA = 0.05; // …y solo si el otro camino no es más lento (5 %: margen por tiempos distintos en cada sentido)
const PASO_COMPARACION_M = 25;
const MAX_ARISTAS_CAMINO_PARALELO = 3;

const PREFIJO_LUGAR = 'lugar:';
const esLugar = (id) => id.startsWith(PREFIJO_LUGAR);

/** Nombre de la vía de un paso de OSRM: «Ruta 27» si tiene número; si no, su nombre. */
function nombreCorredor(paso) {
  const ref = paso.ref?.split(';')[0]?.trim();
  return ref ? `Ruta ${ref}` : (paso.name ?? '').trim();
}

/** Un nodo de la vía se identifica por su coordenada exacta (la de OpenStreetMap, que OSRM devuelve con 6 decimales). */
const idNodo = ([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`;

/**
 * Convierte una ruta de OSRM (overview=full, geometries=geojson, steps=true, annotations=distance,duration)
 * en tramos entre nodos. Los extremos se reemplazan por los lugares.
 * Los nodos se identifican por coordenada y no por annotation.nodes: en datos reales esos ids a veces vienen
 * corridos respecto de las coordenadas, mientras que distancia y duración sí corresponden a cada par de coordenadas.
 */
export function tramosDeRuta(ruta, origen, destino) {
  const coords = ruta.geometry.coordinates;
  const pierna = ruta.legs[0];
  const { distance, duration } = pierna.annotation;
  if (distance.length !== coords.length - 1 || duration.length !== distance.length) {
    throw new Error('La ruta de OSRM no trae anotaciones completas (overview=full y annotations=distance,duration).');
  }
  const corredores = new Array(distance.length).fill('');
  let i = 0;
  for (const paso of pierna.steps ?? []) {
    const nombre = nombreCorredor(paso);
    const segmentos = Math.max(0, paso.geometry.coordinates.length - 1);
    for (let k = 0; k < segmentos && i < corredores.length; k++) corredores[i++] = nombre;
  }
  // OSRM suma a la ruta el tiempo de giros y semáforos, que no viene en los tramos: se reparte proporcionalmente.
  const sumaTramos = duration.reduce((s, d) => s + d, 0);
  const factor = ruta.duration > 0 && sumaTramos > 0 ? ruta.duration / sumaTramos : 1;
  const ids = coords.map(idNodo);
  ids[0] = PREFIJO_LUGAR + origen;
  ids[ids.length - 1] = PREFIJO_LUGAR + destino;
  return distance.map((distanciaM, k) => ({
    de: ids[k],
    a: ids[k + 1],
    desde: coords[k],
    hasta: coords[k + 1],
    distanciaM,
    duracionS: duration[k] * factor,
    corredor: corredores[k],
  }));
}

// ---------- 1. Grafo DIRIGIDO de nodos de OpenStreetMap (unión de todas las rutas) ----------
// Un tramo u→v existe solo si alguna ruta de OSRM lo recorrió en ese sentido: OSRM respeta los sentidos de vía,
// así que una calle de una sola vía nunca queda en contravía.

const claveDirigida = (u, v) => `${u}>${v}`;

/**
 * Tramos (u>v) de las calles `dobleSentido`: calles que OSRM recorrió en un solo sentido pero que se confirmó que
 * se pueden recorrer al revés. Sus coordenadas son nodos de OSM (o la posición de un lugar).
 */
function tramosReversibles(dobleSentido, lugares) {
  const lugarEn = new Map(lugares.map((l) => [idNodo([l.lng, l.lat]), PREFIJO_LUGAR + l.id]));
  const idDe = (p) => lugarEn.get(idNodo(p)) ?? idNodo(p);
  return new Set(dobleSentido.flatMap((coords) => coords.slice(1).map((q, i) => claveDirigida(idDe(coords[i]), idDe(q)))));
}

function grafoDeNodos(listas, lugares, dobleSentido) {
  const posicion = new Map(lugares.map((l) => [PREFIJO_LUGAR + l.id, [l.lng, l.lat]]));
  // Un mismo tramo puede venir en varias rutas, cada una con su reparto de giros y semáforos: se promedia.
  const tramos = new Map();
  for (const t of listas.flat()) {
    if (t.de === t.a) continue;
    if (!posicion.has(t.de)) posicion.set(t.de, t.desde);
    if (!posicion.has(t.a)) posicion.set(t.a, t.hasta);
    const k = claveDirigida(t.de, t.a);
    const previo = tramos.get(k);
    tramos.set(k, previo ? { ...previo, sumaS: previo.sumaS + t.duracionS, n: previo.n + 1 } : { t, sumaS: t.duracionS, n: 1 });
  }
  const reversibles = tramosReversibles(dobleSentido, lugares);
  for (const [k, { t, sumaS, n }] of [...tramos]) {
    const vuelta = claveDirigida(t.a, t.de);
    if (reversibles.has(k) && !tramos.has(vuelta)) tramos.set(vuelta, { t: { ...t, de: t.a, a: t.de, desde: t.hasta, hasta: t.desde }, sumaS, n });
  }
  const salientes = new Map();
  const vecinos = new Map(); // sin sentido: para saber cuántas calles llegan a un nodo
  const enlazar = (u, v) => vecinos.set(u, (vecinos.get(u) ?? new Set()).add(v));
  for (const { t, sumaS, n } of tramos.values()) {
    salientes.set(t.de, (salientes.get(t.de) ?? new Map()).set(t.a, { distanciaM: t.distanciaM, duracionS: sumaS / n, corredor: t.corredor, coords: [t.desde, t.hasta] }));
    enlazar(t.de, t.a);
    enlazar(t.a, t.de);
  }
  return { salientes, vecinos, posicion };
}

/**
 * ¿El nodo es «de paso» (se puede quitar sin perder nada)? Tiene exactamente dos vecinos y la calle sigue igual:
 * de una vía en un sentido, de una vía en el otro, o de doble sentido. Si no, es un vértice (lugar o intersección).
 */
function esDePaso(id, salientes, vecinos) {
  if (esLugar(id) || vecinos.get(id)?.size !== 2) return false;
  const [p, q] = [...vecinos.get(id)];
  const hay = (x, y) => salientes.get(x)?.has(y) ?? false;
  const [pq, qp] = [hay(p, id) && hay(id, q), hay(q, id) && hay(id, p)];
  const sueltos = [hay(p, id) && !hay(id, q), hay(q, id) && !hay(id, p), hay(id, q) && !hay(p, id), hay(id, p) && !hay(q, id)];
  return (pq || qp) && !sueltos.some(Boolean);
}

function sumarCorredor(mapa, nombre, metros) {
  if (nombre) mapa.set(nombre, (mapa.get(nombre) ?? 0) + metros);
}

/** Recorre en el sentido de la calle desde el vértice u por v hasta llegar a otro vértice: una «cadena». */
function recorrerCadena(salientes, esVertice, u, v, usados) {
  const cadena = { a: u, b: v, coords: [], distanciaM: 0, duracionS: 0, porCorredor: new Map() };
  let previo = u;
  let actual = v;
  for (;;) {
    const seg = salientes.get(previo).get(actual);
    usados.add(claveDirigida(previo, actual));
    cadena.coords.push(...(cadena.coords.length ? seg.coords.slice(1) : seg.coords));
    cadena.distanciaM += seg.distanciaM;
    cadena.duracionS += seg.duracionS;
    sumarCorredor(cadena.porCorredor, seg.corredor, seg.distanciaM);
    if (esVertice(actual)) break;
    const siguiente = [...(salientes.get(actual)?.keys() ?? [])].find((w) => w !== previo);
    if (siguiente === undefined || usados.has(claveDirigida(actual, siguiente))) break;
    [previo, actual] = [actual, siguiente];
  }
  cadena.b = actual;
  return cadena;
}

function cadenas(salientes, esVertice) {
  const usados = new Set();
  const resultado = [];
  for (const [u, vs] of salientes) {
    if (!esVertice(u)) continue;
    for (const v of vs.keys()) if (!usados.has(claveDirigida(u, v))) resultado.push(recorrerCadena(salientes, esVertice, u, v, usados));
  }
  return resultado;
}

// ---------- 2. Intersecciones: nodos de un mismo cruce o intercambio se fusionan ----------

/**
 * Agrupa nodos de un mismo cruce o intercambio. Cada grupo tiene un nodo central (el de más calles) y solo
 * se le suman nodos a menos de `radioM` de ESE centro: así un grupo no se «encadena» a lo largo de una
 * cuadrícula urbana (en el centro de una ciudad hay un cruce cada ~100 m).
 */
function agrupar(ids, posicion, radioM, grado) {
  const celda = (p) => [Math.floor(p[0] / (radioM / 109_600)), Math.floor(p[1] / (radioM / 110_574))];
  const rejilla = new Map();
  for (const id of ids) {
    const k = celda(posicion.get(id)).join(':');
    rejilla.set(k, [...(rejilla.get(k) ?? []), id]);
  }
  const cercanos = (id) => {
    const [cx, cy] = celda(posicion.get(id));
    const res = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) res.push(...(rejilla.get(`${cx + dx}:${cy + dy}`) ?? []));
    return res.filter((otro) => haversineM(posicion.get(id), posicion.get(otro)) <= radioM);
  };
  const centro = new Map();
  const orden = [...ids].sort((a, b) => grado(b) - grado(a) || (a < b ? -1 : 1));
  for (const id of orden) {
    if (centro.has(id)) continue;
    for (const otro of [id, ...cercanos(id)]) if (!centro.has(otro)) centro.set(otro, id);
  }
  return centro;
}

// ---------- 3. Grafo de vértices (lugares + intersecciones) ----------

const HOLGURA_CRUCE = 1.5; // el camino interno de un cruce puede salirse un poco del círculo de fusión

/**
 * Camino real (por tramos que OSRM recorrió, en su sentido) de `desde` a `hacia` sin salir del cruce fusionado
 * alrededor de `centro`. Null si no hay. Sirve para unir una calle con el centro del cruce siguiendo la vía.
 */
function caminoInterno(salientes, posicion, desde, hacia, centro, radioM) {
  const dentro = (id) => !esLugar(id) && haversineM(posicion.get(id), posicion.get(centro)) <= radioM * HOLGURA_CRUCE;
  const dist = new Map([[desde, 0]]);
  const previo = new Map();
  const pendientes = new Set([desde]);
  while (pendientes.size) {
    let u = null;
    for (const v of pendientes) if (u === null || dist.get(v) < dist.get(u)) u = v;
    pendientes.delete(u);
    if (u === hacia) break;
    for (const [w, seg] of salientes.get(u) ?? []) {
      const d = dist.get(u) + seg.distanciaM;
      if (dentro(w) && d < (dist.get(w) ?? Infinity)) {
        dist.set(w, d);
        previo.set(w, u);
        pendientes.add(w);
      }
    }
  }
  if (!dist.has(hacia)) return null;
  const nodos = [hacia];
  while (nodos[0] !== desde) nodos.unshift(previo.get(nodos[0]));
  const segmentos = nodos.slice(1).map((v, i) => salientes.get(nodos[i]).get(v));
  return {
    coords: nodos.map((n) => posicion.get(n)),
    distanciaM: segmentos.reduce((t, x) => t + x.distanciaM, 0),
    duracionS: segmentos.reduce((t, x) => t + x.duracionS, 0),
  };
}

/**
 * Deja fuera del cruce fusionado a los nodos que no tienen un camino REAL hacia su centro (si les llega una calle) o
 * desde su centro (si sale una calle de ellos), dentro del cruce: unirlos obligaría a inventar una recta. Esos nodos
 * quedan como vértices propios, unidos al resto por sus calles reales.
 */
function sinRectasInventadas(grupo, lista, interno) {
  const fuera = new Set();
  const centroDe = (id) => (fuera.has(id) ? id : grupo.get(id));
  // Se repite: si un nodo queda aparte, un tramo que antes era interno del cruce ahora entra o sale de él.
  for (let cambio = true; cambio; ) {
    cambio = false;
    for (const c of lista) {
      const [deA, deB] = [centroDe(c.a), centroDe(c.b)];
      if (deA !== undefined && deA === deB) continue; // tramo interno del cruce: no llega ni sale del cruce
      const sinCamino = [
        deB !== undefined && deB !== c.b && !interno(c.b, deB, deB) ? c.b : null,
        deA !== undefined && deA !== c.a && !interno(deA, c.a, deA) ? c.a : null,
      ].filter((id) => id !== null && !fuera.has(id));
      sinCamino.forEach((id) => fuera.add(id));
      cambio ||= sinCamino.length > 0;
    }
  }
  return new Map([...grupo].map(([id, centro]) => [id, fuera.has(id) ? id : centro]));
}

/**
 * Une la cadena a sus vértices (el lugar o el centro del cruce fusionado). Si la cadena empieza o termina en otro
 * nodo del cruce, se sigue el camino real dentro del cruce (`interno`); solo si no lo hay, una recta (conector).
 */
function aristaDesdeCadena(cadena, a, b, posicionVertice, costoConectores, interno) {
  const [pa, pb] = [posicionVertice.get(a), posicionVertice.get(b)];
  const [primero, ultimo] = [cadena.coords[0], cadena.coords[cadena.coords.length - 1]];
  const velocidad = cadena.duracionS > 0 ? cadena.distanciaM / cadena.duracionS : 10;
  const recta = (p, q) => ({ coords: haversineM(p, q) > 0.5 ? [p, q] : [p], distanciaM: haversineM(p, q), duracionS: haversineM(p, q) / velocidad });
  const enOtroNodoDelCruce = (nodo, v) => !esLugar(nodo) && nodo !== v; // un lugar ya está en su propio punto
  const inicio = (enOtroNodoDelCruce(cadena.a, a) && interno(a, cadena.a, a)) || recta(pa, primero);
  const fin = (enOtroNodoDelCruce(cadena.b, b) && interno(cadena.b, b, b)) || recta(ultimo, pb);
  const costo = (x) => (costoConectores ? x : 0);
  return {
    a,
    b,
    coords: [...inicio.coords.slice(0, -1), ...cadena.coords, ...fin.coords.slice(1)],
    distanciaM: cadena.distanciaM + costo(inicio.distanciaM + fin.distanciaM),
    duracionS: cadena.duracionS + costo(inicio.duracionS + fin.duracionS),
    porCorredor: new Map(cadena.porCorredor),
  };
}

/** Une la calle p (A→centro) con q (centro→B) en una sola calle A→B. */
function unir(p, q) {
  const porCorredor = new Map(p.porCorredor);
  q.porCorredor.forEach((m, nombre) => sumarCorredor(porCorredor, nombre, m));
  return { a: p.a, b: q.b, coords: [...p.coords, ...q.coords.slice(1)], distanciaM: p.distanciaM + q.distanciaM, duracionS: p.duracionS + q.duracionS, porCorredor };
}

// ---------- 4. Limpieza: calles sin salida, vías duplicadas y vértices de paso (todo con sentido) ----------

function distanciaALineaM(p, linea) {
  let mejor = Infinity;
  const kx = 111_320 * Math.cos((p[1] * Math.PI) / 180);
  const ky = 110_574;
  for (let i = 1; i < linea.length; i++) {
    const [ax, ay] = [(linea[i - 1][0] - p[0]) * kx, (linea[i - 1][1] - p[1]) * ky];
    const [bx, by] = [(linea[i][0] - p[0]) * kx, (linea[i][1] - p[1]) * ky];
    const [dx, dy] = [bx - ax, by - ay];
    const t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)));
    mejor = Math.min(mejor, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return mejor;
}

// Se revisan los puntos cada 25 m Y los vértices del trazado: en un trazado corto, un desvío de pocos metros no se escapa.
const cubre = (linea, otra, toleranciaM) => [...remuestrear(linea, PASO_COMPARACION_M), ...linea].every((p) => distanciaALineaM(p, otra) <= toleranciaM);
const mismaVia = (l1, l2, toleranciaM = TOLERANCIA_MISMA_VIA_M) => cubre(l1, l2, toleranciaM) && cubre(l2, l1, toleranciaM);

/** Caminos (en el sentido de las calles) de hasta `max` aristas de a a b que no usan la arista `excluida`. */
function caminos(aristas, a, b, excluida, max) {
  const res = [];
  const extender = (v, camino, visitados) => {
    if (v === b && camino.length) return void res.push(camino);
    if (camino.length >= max) return;
    for (const x of aristas) {
      if (x === excluida || x.a !== v || visitados.has(x.b)) continue;
      extender(x.b, [...camino, x], new Set([...visitados, x.b]));
    }
  };
  extender(a, [], new Set([a]));
  return res;
}

const lineaDeCamino = (camino) => camino.flatMap((x, i) => (i === 0 ? x.coords : x.coords.slice(1)));

/** Quita una calle si hay otro camino en el MISMO sentido por la misma vía y no más lento. */
function quitarDuplicadas(aristas) {
  const ordenadas = [...aristas].sort((x, y) => y.duracionS - x.duracionS); // primero las más lentas
  const quedan = new Set(aristas);
  for (const x of ordenadas) {
    const alternativas = caminos([...quedan], x.a, x.b, x, MAX_ARISTAS_CAMINO_PARALELO);
    const noMasLento = (c) => c.reduce((s, y) => s + y.duracionS, 0) <= x.duracionS * (1 + TOLERANCIA_TIEMPO_MISMA_VIA);
    if (alternativas.some((c) => noMasLento(c) && mismaVia(x.coords, lineaDeCamino(c)))) quedan.delete(x);
  }
  return [...quedan];
}

/** Entradas y salidas de cada vértice. */
function incidencias(aristas) {
  const entran = new Map();
  const salen = new Map();
  for (const x of aristas) {
    salen.set(x.a, [...(salen.get(x.a) ?? []), x]);
    entran.set(x.b, [...(entran.get(x.b) ?? []), x]);
  }
  return { entran, salen };
}

/**
 * Quita las intersecciones que no sirven para pasar: sin entradas, sin salidas, o «callejones» cuyo único vecino
 * es el mismo por donde se entra y se sale (p. ej. el bulbo de un retorno). Se repite hasta que no quede ninguna.
 */
function podarSinSalida(aristas, esLugarV) {
  let actuales = aristas;
  for (;;) {
    const { entran, salen } = incidencias(actuales);
    const inutil = (v) => {
      if (esLugarV(v)) return false;
      const vecinos = new Set([...(entran.get(v) ?? []).map((x) => x.a), ...(salen.get(v) ?? []).map((x) => x.b)]);
      return !entran.get(v)?.length || !salen.get(v)?.length || vecinos.size < 2;
    };
    const siguientes = actuales.filter((x) => !inutil(x.a) && !inutil(x.b));
    if (siguientes.length === actuales.length) return actuales;
    actuales = siguientes;
  }
}

const existe = (aristas, a, b) => aristas.some((z) => z.a === a && z.b === b);

/**
 * Une las calles que pasan por una intersección «de paso»: de una vía (A→X→B) o de doble sentido (A↔X↔B),
 * siempre que eso no duplique una calle que ya existe.
 */
function contraerUna(aristas, v) {
  const entran = aristas.filter((z) => z.b === v);
  const salen = aristas.filter((z) => z.a === v);
  const vecinos = new Set([...entran.map((z) => z.a), ...salen.map((z) => z.b)]);
  if (vecinos.size !== 2) return null;
  const [p, q] = [...vecinos];
  const de = (a) => entran.find((z) => z.a === a);
  const a = (b) => salen.find((z) => z.b === b);
  const nuevas = [];
  if (de(p) && a(q)) nuevas.push(unir(de(p), a(q)));
  if (de(q) && a(p)) nuevas.push(unir(de(q), a(p)));
  const usadas = nuevas.length * 2;
  if (!nuevas.length || usadas !== entran.length + salen.length) return null; // quedaría alguna calle suelta
  if (nuevas.some((n) => existe(aristas, n.a, n.b))) return null;
  return [...aristas.filter((z) => z.a !== v && z.b !== v), ...nuevas];
}

function contraer(aristas, esLugarV, fijos) {
  let actuales = aristas;
  for (;;) {
    const candidatos = [...new Set(actuales.flatMap((x) => [x.a, x.b]))].filter((v) => !esLugarV(v) && !fijos.has(v));
    let cambio = null;
    for (const v of candidatos) if ((cambio = contraerUna(actuales, v))) break;
    if (!cambio) return actuales;
    actuales = cambio;
  }
}

/**
 * Dos vías distintas de A a B (mismo sentido): la más lenta se parte con un punto intermedio (V) fijo. Si esa vía
 * también se recorre de B a A por el mismo trazado, la vuelta se parte en el MISMO punto V (así queda como una
 * sola calle de doble sentido a cada lado de V).
 */
function separarParalelas(aristas, posicionVertice, fijos) {
  const porPar = new Map();
  for (const x of aristas) {
    const k = claveDirigida(x.a, x.b);
    porPar.set(k, [...(porPar.get(k) ?? []), x]);
  }
  const resultado = [];
  const partidas = [];
  for (const grupo of porPar.values()) {
    const [principal, ...otras] = [...grupo].sort((x, y) => x.duracionS - y.duracionS);
    resultado.push(principal);
    for (const x of otras) {
      const gemela = partidas.find((p) => p.x.a === x.b && p.x.b === x.a && mismaVia(p.x.coords, [...x.coords].reverse(), TOLERANCIA_MISMO_TRAZADO_M));
      if (gemela) {
        resultado.push(...partir(x, gemela.id, puntoMasCercano(x.coords, gemela.punto)));
        continue;
      }
      const id = `via${partidas.length}`;
      const mitad = puntoMedio(x.coords);
      posicionVertice.set(id, mitad.punto);
      fijos.add(id);
      partidas.push({ id, x, punto: mitad.punto });
      resultado.push(...partir(x, id, mitad));
    }
  }
  return resultado;
}

/**
 * Punto donde partir una calle en dos: un vértice INTERIOR de su trazado, el más cercano a la mitad del largo
 * (si el trazado es una recta de dos puntos, se agrega su punto medio). Así ninguna mitad queda de largo cero.
 */
function puntoMedio(coords) {
  return partirDonde(coords, (acumulado, total, i) => Math.abs(acumulado[i] - total / 2));
}

/** Como puntoMedio, pero en el vértice interior más cercano a `punto` (donde se partió la calle gemela). */
function puntoMasCercano(coords, punto) {
  return partirDonde(coords, (_, __, i, linea) => haversineM(linea[i], punto));
}

/** Vértice interior del trazado que minimiza `costo`; si el trazado es una recta de dos puntos, se agrega su mitad. */
function partirDonde(coords, costo) {
  const conMedio = coords.length >= 3 ? coords : [coords[0], [(coords[0][0] + coords[1][0]) / 2, (coords[0][1] + coords[1][1]) / 2], coords[1]];
  const acumulado = conMedio.reduce((acc, p, i) => [...acc, i === 0 ? 0 : acc[i - 1] + haversineM(conMedio[i - 1], p)], []);
  const total = acumulado[acumulado.length - 1];
  let indice = 1;
  for (let i = 2; i < conMedio.length - 1; i++) if (costo(acumulado, total, i, conMedio) < costo(acumulado, total, indice, conMedio)) indice = i;
  return { coords: conMedio, punto: conMedio[indice], indice, fraccion: total > 0 ? acumulado[indice] / total : 0.5 };
}

function partir(x, id, { coords, indice, fraccion }) {
  const parte = (a, b, trazo, f) => ({ a, b, coords: trazo, distanciaM: x.distanciaM * f, duracionS: x.duracionS * f, porCorredor: escalar(x.porCorredor, f) });
  return [parte(x.a, id, coords.slice(0, indice + 1), fraccion), parte(id, x.b, coords.slice(indice), 1 - fraccion)];
}

const escalar = (mapa, f) => new Map([...mapa].map(([k, m]) => [k, m * f]));

// ---------- 5. Resultado ----------

/**
 * Una calle A→B y su vuelta B→A por el mismo trazado son UNA calle de doble sentido (como en el documento).
 * Las que quedan sin pareja son de una sola vía: una calle de un sentido o una calzada de una vía dividida.
 */
function unirSentidos(aristas) {
  const usadas = new Set();
  const resultado = [];
  for (const x of aristas) {
    if (usadas.has(x)) continue;
    usadas.add(x);
    const vuelta = aristas.find((y) => !usadas.has(y) && y.a === x.b && y.b === x.a && mismaVia(x.coords, [...y.coords].reverse(), TOLERANCIA_MISMO_TRAZADO_M));
    if (!vuelta) {
      resultado.push({ ...x, unaVia: true });
      continue;
    }
    usadas.add(vuelta);
    // Un solo valor por calle (el documento define d, t y e por calle): el promedio de los dos sentidos.
    resultado.push({ ...x, distanciaM: (x.distanciaM + vuelta.distanciaM) / 2, duracionS: (x.duracionS + vuelta.duracionS) / 2, unaVia: false });
  }
  return resultado;
}

const corredorPrincipal = (porCorredor) => [...porCorredor].sort((x, y) => y[1] - x[1])[0]?.[0] ?? '';

function nombrarIntersecciones(aristas, posicionVertice, esLugarV) {
  const ids = [...new Set(aristas.flatMap((x) => [x.a, x.b]))].filter((v) => !esLugarV(v));
  ids.sort((u, v) => posicionVertice.get(u)[0] - posicionVertice.get(v)[0] || posicionVertice.get(u)[1] - posicionVertice.get(v)[1]);
  const ancho = Math.max(2, String(ids.length).length);
  return new Map(ids.map((v, i) => [v, `I${String(i + 1).padStart(ancho, '0')}`]));
}

function nombreCruce(aristas, v) {
  const vias = [...new Set(aristas.filter((x) => x.a === v || x.b === v).map((x) => corredorPrincipal(x.porCorredor)).filter(Boolean))];
  return vias.length ? `Cruce ${vias.slice(0, 3).join(' / ')}` : 'Cruce';
}

/**
 * Construye la red: vértices (lugares + intersecciones) y aristas (calles entre vértices) con su trazado,
 * distancia (m), duración (s) y la vía principal por la que van.
 */
export function construirRed(listasDeTramos, lugares, { radioM = RADIO_INTERCAMBIO_M, costoConectores = true, dobleSentido = [] } = {}) {
  const { salientes, vecinos, posicion } = grafoDeNodos(listasDeTramos, lugares, dobleSentido);
  const esVerticeNodo = (id) => !esDePaso(id, salientes, vecinos);
  const lista = cadenas(salientes, esVerticeNodo);

  const cruces = [...vecinos.keys()].filter((id) => !esLugar(id) && esVerticeNodo(id));
  const interno = (de, hacia, centro) => caminoInterno(salientes, posicion, de, hacia, centro, radioM);
  const grupo = sinRectasInventadas(agrupar(cruces, posicion, radioM, (id) => vecinos.get(id).size), lista, interno);
  const vertice = (id) => (esLugar(id) ? id.slice(PREFIJO_LUGAR.length) : grupo.get(id));
  const posicionVertice = new Map(lugares.map((l) => [l.id, [l.lng, l.lat]]));
  for (const centro of new Set(grupo.values())) posicionVertice.set(centro, posicion.get(centro));

  const nombresLugar = new Set(lugares.map((l) => l.id));
  const esLugarV = (v) => nombresLugar.has(v);
  const fijos = new Set();
  let aristas = lista
    .map((c) => ({ c, a: vertice(c.a), b: vertice(c.b) }))
    .filter(({ a, b }) => a !== b)
    .map(({ c, a, b }) => aristaDesdeCadena(c, a, b, posicionVertice, costoConectores, interno));
  aristas = contraer(quitarDuplicadas(podarSinSalida(aristas, esLugarV)), esLugarV, fijos);
  aristas = contraer(quitarDuplicadas(podarSinSalida(separarParalelas(aristas, posicionVertice, fijos), esLugarV)), esLugarV, fijos);
  aristas = unirSentidos(aristas);

  const ids = nombrarIntersecciones(aristas, posicionVertice, esLugarV);
  const id = (v) => ids.get(v) ?? v;
  const vertices = [
    ...lugares.map((l) => ({ id: l.id, tipo: 'lugar', ...(l.nombre ? { nombre: l.nombre } : {}), lng: l.lng, lat: l.lat })),
    ...[...ids].map(([v, nuevo]) => ({ id: nuevo, tipo: 'interseccion', nombre: nombreCruce(aristas, v), lng: posicionVertice.get(v)[0], lat: posicionVertice.get(v)[1] })),
  ];
  return {
    vertices,
    aristas: aristas.map((x) => ({ a: id(x.a), b: id(x.b), coords: x.coords, distanciaM: x.distanciaM, duracionS: x.duracionS, corredor: corredorPrincipal(x.porCorredor), unaVia: x.unaVia })),
  };
}
