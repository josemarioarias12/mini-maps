// Giros prohibidos en la red vial (funciones puras, probadas con Vitest).
//
// En el grafo, Dijkstra puede seguir de cualquier calle que llega a un vértice a cualquier calle que sale. Si en un
// cruce un giro está prohibido (o el «cruce» une calzadas por donde no se puede pasar), se usa la técnica de
// EXPANSIÓN DE VÉRTICES: el cruce se representa con varias copias en el mismo punto; cada calle que llega entra a
// la copia cuyas salidas son justo las permitidas desde ella. Las matrices y Dijkstra no cambian: solo el grafo.
//
// Las copias abren una puerta: esquivar el giro prohibido con una vuelta en U en el cruce vecino (llegar desde una
// copia y salir hacia OTRA copia del mismo cruce). Esa vuelta en U es un giro más: el generador la revisa con OSRM
// en la ronda siguiente y, si no se puede, la prohíbe. Las prohibiciones se refieren al cruce FÍSICO (todas sus copias),
// así que las entradas desde cualquier copia de un vecino caen en el mismo grupo y las copias no se multiplican.
//
// Los LUGARES son terminales (comoTerminales): se unen con un conector a su cruce de acceso en la calle, y la app no
// atraviesa un lugar que no sea el origen (lib/dijkstra.ts). Por eso aquí nunca se copian.
import { haversineM } from './lib-datos.mjs';

const SUFIJO_COPIA = '~'; // I018~2: otra copia del cruce I018
const DENTRO_DEL_CRUCE_M = 40; // un acceso a menos de esto de un cruce fusionado está dentro de él (ver RADIO_INTERCAMBIO_M)
const VELOCIDAD_CONECTOR_MS = 8; // del centro del cruce al acceso, despacio
// Un acceso extra debe caer sobre una calle de la red: aquí la red aún tiene las coordenadas de OpenStreetMap, así
// que cae a ~1 m; la otra calzada de una vía dividida está a 7–9 m (si no está en la red, el acceso no sirve).
const SOBRE_LA_CALLE_M = 3;
const MISMO_ACCESO_M = 6; // un acceso extra a menos de esto de otro acceso del lugar es el mismo (ver lib-acceso)
const EN_EL_EXTREMO_M = 1; // si cae en el extremo de la calle, ese vértice es el acceso (no se parte la calle)

const original = (id) => id.split(SUFIJO_COPIA)[0];
// SAB@1, SAB@2…: accesos del lugar SAB, cada uno su propio cruce (un giro prohibido en uno no vale para los otros).
const accesoDe = (lugar, k = 1) => `${lugar}@${k}`;

/** Todas las calles como de una vía (las de doble sentido se separan en ida y vuelta, con el trazado invertido). */
const enUnSentido = (aristas) =>
  aristas.flatMap((x) => (x.unaVia ? [x] : [{ ...x, unaVia: true }, { ...x, a: x.b, b: x.a, coords: [...x.coords].reverse(), unaVia: true }]));

/** Vuelve a unir en una calle de doble sentido cada ida y vuelta entre los mismos vértices por el mismo trazado. */
function unirPares(aristas) {
  const usadas = new Set();
  const resultado = [];
  const mismoTrazado = (x, y) => JSON.stringify(x.coords) === JSON.stringify([...y.coords].reverse());
  for (const x of aristas) {
    if (usadas.has(x)) continue;
    usadas.add(x);
    const vuelta = aristas.find((y) => !usadas.has(y) && y.a === x.b && y.b === x.a && mismoTrazado(x, y));
    if (vuelta) usadas.add(vuelta);
    resultado.push({ ...x, unaVia: !vuelta });
  }
  return resultado;
}

/** Copias de un vértice: agrupa las calles que llegan según el conjunto de salidas permitidas desde cada una. */
function grupos(v, entran, salen, prohibido) {
  const porSalidas = new Map();
  for (const e of entran) {
    const salidas = salen.filter((s) => !prohibido.has(`${original(e.a)}>${original(v)}>${original(s.b)}`));
    if (!salidas.length) continue; // por esa calle se llega a un callejón: no sirve en ese sentido
    const clave = salidas.map((s) => s.b).sort().join('|');
    const g = porSalidas.get(clave) ?? { entradas: [], salidas };
    porSalidas.set(clave, { ...g, entradas: [...g.entradas, e] });
  }
  return [...porSalidas.values()].sort((x, y) => y.salidas.length - x.salidas.length); // la copia «normal» primero
}

/** `n` ids de copia del cruce físico de `v` que todavía no existen. */
function idsNuevos(vertices, v, n) {
  const usados = new Set(vertices.map((x) => x.id));
  const ids = [];
  for (let k = 2; ids.length < n; k++) if (!usados.has(`${original(v)}${SUFIJO_COPIA}${k}`)) ids.push(`${original(v)}${SUFIJO_COPIA}${k}`);
  return ids;
}

/** Reemplaza el vértice `v` por sus copias (las calles ya son todas de una vía). */
function partir({ vertices, aristas }, v, prohibido) {
  const lista = grupos(v, aristas.filter((x) => x.b === v), aristas.filter((x) => x.a === v), prohibido);
  const ids = [v, ...idsNuevos(vertices, v, Math.max(0, lista.length - 1))];
  const base = vertices.find((x) => x.id === v);
  const nuevas = lista.flatMap((g, k) => [...g.entradas.map((e) => ({ ...e, b: ids[k] })), ...g.salidas.map((s) => ({ ...s, a: ids[k] }))]);
  return {
    vertices: lista.length ? [...vertices, ...ids.slice(1).map((id) => ({ ...base, id }))] : vertices.filter((x) => x.id !== v),
    aristas: [...aristas.filter((x) => x.a !== v && x.b !== v), ...nuevas],
  };
}

/**
 * Representa los giros `prohibidos` ({vertice, de, a}: llegar a `vertice` desde `de` y salir hacia `a`) copiando
 * los cruces afectados. Los tres ids cuentan como el cruce FÍSICO (todas sus copias son el mismo punto de la calle):
 * prohibir «a~2 → v → a» prohíbe volver hacia a en v desde cualquier copia de a, y vale en cualquier copia de v.
 * Se aplica una vez por ronda de revisión. Un cruce del que ya no se puede seguir a ningún lado se elimina.
 */
export function separarGiros(entrada, prohibidos) {
  if (!prohibidos.length) return entrada;
  const enLugares = prohibidos.filter((p) => entrada.vertices.find((v) => v.id === p.vertice)?.tipo === 'lugar');
  if (enLugares.length) throw new Error(`Giros prohibidos en un lugar (deben ser terminales, ver comoTerminales): ${enLugares.map((p) => p.vertice).join(', ')}`);
  const prohibido = new Set(prohibidos.map((p) => `${original(p.de)}>${original(p.vertice)}>${original(p.a)}`));
  const estado = [...new Set(prohibidos.map((p) => p.vertice))].reduce((red, v) => partir(red, v, prohibido), {
    vertices: entrada.vertices,
    aristas: enUnSentido(entrada.aristas),
  });
  return { ...entrada, vertices: estado.vertices, aristas: unirPares(estado.aristas) };
}

/** El lugar queda como terminal: sus calles pasan a un cruce en el mismo punto, unido al lugar por un conector. */
function separarAcceso(red, lugar) {
  const L = red.vertices.find((v) => v.id === lugar);
  const acceso = accesoDe(lugar);
  const p = [L.lng, L.lat];
  const mover = (id) => (id === lugar ? acceso : id);
  return {
    ...red,
    vertices: [...red.vertices, { ...L, id: acceso, tipo: 'interseccion', nombre: `Acceso a ${L.nombre ?? lugar}` }],
    aristas: [
      ...red.aristas.map((x) => ({ ...x, a: mover(x.a), b: mover(x.b) })),
      { a: lugar, b: acceso, coords: [p, p], distanciaM: 1, duracionS: 1, corredor: '', unaVia: false, conector: true },
    ],
  };
}

/**
 * Si todas las calles del lugar van a un mismo cruce y son más cortas que el cruce fusionado, el acceso está DENTRO
 * de ese cruce (p. ej. entre dos de sus nodos): el lugar se une directo al cruce con un conector y esas calles, que
 * solo serían un ramal artificial dentro del cruce, se quitan. Si no, null.
 */
function unirAlCruce(red, lugar) {
  const propias = red.aristas.filter((x) => x.a === lugar || x.b === lugar);
  const vecinos = new Set(propias.map((x) => (x.a === lugar ? x.b : x.a)));
  const [cruce] = vecinos;
  const V = red.vertices.find((v) => v.id === cruce);
  if (vecinos.size !== 1 || V?.tipo === 'lugar' || !propias.every((x) => x.distanciaM <= DENTRO_DEL_CRUCE_M)) return null;
  const L = red.vertices.find((v) => v.id === lugar);
  const [pL, pV] = [[L.lng, L.lat], [V.lng, V.lat]];
  const distanciaM = Math.max(1, haversineM(pL, pV));
  const conector = { a: lugar, b: cruce, coords: [pL, pV], distanciaM, duracionS: distanciaM / VELOCIDAD_CONECTOR_MS, corredor: '', unaVia: false, conector: true };
  return { ...red, aristas: [...red.aristas.filter((x) => !propias.includes(x)), conector] };
}

const largo = (linea) => linea.slice(1).reduce((t, p, i) => t + haversineM(linea[i], p), 0);

/** Punto de la calle más cercano a `p`: índice del segmento, punto y distancia (proyección plana local). */
function masCercano(coords, p) {
  const kx = 111_320 * Math.cos((p[1] * Math.PI) / 180);
  const ky = 110_574;
  let mejor = null;
  for (let i = 1; i < coords.length; i++) {
    const [a, b] = [coords[i - 1], coords[i]];
    const [ax, ay, bx, by] = [(a[0] - p[0]) * kx, (a[1] - p[1]) * ky, (b[0] - p[0]) * kx, (b[1] - p[1]) * ky];
    const [dx, dy] = [bx - ax, by - ay];
    const t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)));
    const distanciaM = Math.hypot(ax + t * dx, ay + t * dy);
    if (!mejor || distanciaM < mejor.distanciaM) mejor = { i, punto: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], distanciaM };
  }
  return mejor;
}

/** Parte la calle `x` en `punto` (sobre su segmento `i`) con el vértice `id`; distancia y tiempo se reparten. */
function partirEn(x, i, punto, id) {
  const primera = [...x.coords.slice(0, i), punto];
  const f = largo(primera) / Math.max(largo(x.coords), 1e-9);
  const parte = (a, b, coords, g) => ({ ...x, a, b, coords, distanciaM: x.distanciaM * g, duracionS: x.duracionS * g });
  return [parte(x.a, id, primera, f), parte(id, x.b, [punto, ...x.coords.slice(i)], 1 - f)];
}

/** Vértices por los que el lugar ya se une a la calle (sus conectores). */
const accesosActuales = (red, lugar) =>
  red.aristas.filter((x) => x.conector && (x.a === lugar || x.b === lugar)).map((x) => red.vertices.find((v) => v.id === (x.a === lugar ? x.b : x.a)));

/**
 * Acceso extra `q` del lugar: la calle de la red sobre la que cae (a ≤ 3 m) se parte en ese punto con un cruce de
 * acceso (o, si cae en un extremo, ese vértice es el acceso) y el lugar se une a él con un conector. Se ignora si no
 * cae sobre ninguna calle de la red o si repite un acceso que el lugar ya tiene.
 */
function agregarAcceso(red, lugar, q, k) {
  const calles = red.aristas.filter((x) => !x.conector);
  const cercana = calles.map((x) => ({ x, ...masCercano(x.coords, q) })).sort((m, n) => m.distanciaM - n.distanciaM)[0];
  if (!cercana || cercana.distanciaM > SOBRE_LA_CALLE_M) return red;
  const { x, i, punto } = cercana;
  if (accesosActuales(red, lugar).some((v) => haversineM([v.lng, v.lat], punto) < MISMO_ACCESO_M)) return red;
  const conector = (v, p) => ({ a: lugar, b: v, coords: [p, p], distanciaM: 1, duracionS: 1, corredor: '', unaVia: false, conector: true });
  const extremo = [x.a, x.b].find((v) => {
    const V = red.vertices.find((w) => w.id === v);
    return V.tipo !== 'lugar' && haversineM([V.lng, V.lat], punto) <= EN_EL_EXTREMO_M;
  });
  if (extremo) return { ...red, aristas: [...red.aristas, conector(extremo, punto)] };
  const id = accesoDe(lugar, k);
  const L = red.vertices.find((v) => v.id === lugar);
  return {
    ...red,
    vertices: [...red.vertices, { ...L, id, tipo: 'interseccion', nombre: `Acceso a ${L.nombre ?? lugar}`, lng: punto[0], lat: punto[1] }],
    aristas: [...red.aristas.filter((y) => y !== x), ...partirEn(x, i, punto, id), conector(id, punto)],
  };
}

/**
 * Cada lugar pasa a ser un TERMINAL: sus calles van a un cruce de acceso en el mismo punto de la calle (L@1), unido
 * al lugar por un conector de 1 m (o el lugar se une directo al cruce si su acceso queda dentro de él). Las rutas
 * empiezan o terminan en el lugar y la calle sigue por su acceso. `accesosExtra` (lugar → puntos): otros accesos del
 * lugar (p. ej. la otra calzada de una vía dividida); cada ruta usa el que le queda de frente según de dónde viene.
 */
export function comoTerminales(red, { accesosExtra = new Map() } = {}) {
  const lugares = red.vertices.filter((v) => v.tipo === 'lugar').map((v) => v.id);
  const conPrincipal = lugares.reduce((actual, lugar) => unirAlCruce(actual, lugar) ?? separarAcceso(actual, lugar), red);
  return lugares.reduce(
    (actual, lugar) => (accesosExtra.get(lugar) ?? []).reduce((r, q, j) => agregarAcceso(r, lugar, q, j + 2), actual),
    conPrincipal,
  );
}

/**
 * Quita los `sentidos` ({a, b}: ir de a hacia b) que no se pueden manejar: una calle de doble sentido queda de una
 * vía en el otro sentido (con el trazado orientado); una de una vía desaparece.
 */
export function quitarSentidos(red, sentidos) {
  const prohibido = new Set(sentidos.map((x) => `${x.a}>${x.b}`));
  const aristas = red.aristas.flatMap((x) => {
    const [ida, vuelta] = [!prohibido.has(`${x.a}>${x.b}`), !x.unaVia && !prohibido.has(`${x.b}>${x.a}`)];
    if (ida && (vuelta || x.unaVia)) return [x];
    if (ida) return [{ ...x, unaVia: true }];
    if (vuelta) return [{ ...x, a: x.b, b: x.a, coords: [...x.coords].reverse(), unaVia: true }];
    return [];
  });
  return { ...red, aristas };
}

/**
 * Vértices a los que se llega desde `inicio` respetando los sentidos (con `alReves`, desde los que se llega a él),
 * sin ATRAVESAR lugares: a un lugar se llega, pero no se sigue desde él (como en la app, lib/dijkstra.ts).
 */
function alcanzados(aristas, inicio, esLugar, alReves) {
  const vecinos = new Map();
  const unir = (de, a) => vecinos.set(de, [...(vecinos.get(de) ?? []), a]);
  for (const x of aristas) {
    const [de, a] = alReves ? [x.b, x.a] : [x.a, x.b];
    unir(de, a);
    if (!x.unaVia) unir(a, de);
  }
  const visto = new Set([inicio]);
  const cola = [inicio];
  while (cola.length) {
    const u = cola.shift();
    if (u !== inicio && esLugar(u)) continue;
    for (const w of vecinos.get(u) ?? []) {
      if (visto.has(w)) continue;
      visto.add(w);
      cola.push(w);
    }
  }
  return visto;
}

/**
 * Deja solo los vértices que sirven para ir de un lugar a otro sin atravesar lugares (como rutea la app). Falla si
 * algún par de lugares queda sin camino: el grafo no serviría.
 */
export function soloLoQueSirve(red) {
  const lugares = red.vertices.filter((v) => v.tipo === 'lugar').map((v) => v.id);
  const esLugar = (id) => lugares.includes(id);
  const desde = new Map(lugares.map((L) => [L, alcanzados(red.aristas, L, esLugar, false)]));
  const hacia = lugares.map((L) => alcanzados(red.aristas, L, esLugar, true));
  const sinCamino = lugares.flatMap((P) => lugares.filter((Q) => Q !== P && !desde.get(P).has(Q)).map((Q) => `${P} → ${Q}`));
  if (sinCamino.length) throw new Error(`Pares de lugares sin camino (sin atravesar otros lugares): ${sinCamino.slice(0, 10).join(', ')}`);
  const sirve = (id) => [...desde.values()].some((s) => s.has(id)) && hacia.some((s) => s.has(id));
  return { ...red, vertices: red.vertices.filter((v) => sirve(v.id)), aristas: red.aristas.filter((x) => sirve(x.a) && sirve(x.b)) };
}
