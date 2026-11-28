#!/usr/bin/env node
/**
 * Genera src/data/real.json: la RED VIAL entre los lugares de scripts/lugares.json, con datos reales.
 *
 * Como dice el documento del proyecto, «los vértices representan lugares o intersecciones, mientras que
 * las aristas representan las calles que conectan esos lugares». Con calles reales el grafo es DIRIGIDO donde hace
 * falta: una calle de una sola vía solo se recorre en su sentido (los ejemplos del documento siguen sin dirección).
 * La red se arma así:
 *  0. El carro llega a cada lugar por sus ACCESOS: los puntos de las calles públicas (clasificación de
 *     OpenStreetMap, vía Overpass) más cercanos al centro del lugar, uno por calle (p. ej. uno en cada calzada).
 *     Nunca por calles internas de un parque o de una cuadra. Cada ruta usa el que le queda de frente.
 *  1. OSRM (router.project-osrm.org, perfil «driving») da las rutas en carro entre todos los pares ORDENADOS
 *     de accesos (ida y vuelta: hay calles de una sola vía), con sus alternativas: trazado real, distancia y
 *     tiempo de cada tramo y nombre de cada vía.
 *  2. Al unir esas rutas, donde las vías se separan o se juntan hay una INTERSECCIÓN y cada tramo entre dos
 *     vértices es una CALLE (scripts/lib-red.mjs). Así una ruta sigue la carretera sin pasar por los lugares
 *     que no son ni su origen ni su destino. Una calle que OSRM solo recorrió en un sentido se prueba al revés
 *     (sobre su trazado exacto, a ≤ 3 m: no se confunde con la otra calzada); si se puede, es de doble sentido.
 *  3. Cada lugar es un TERMINAL unido por un conector a su acceso en la calle (las rutas no lo atraviesan).
 *     Cada GIRO de la red (llegar a un vértice por una calle y salir por otra) se revisa con OSRM; si no se puede
 *     hacer manejando (giro prohibido, calzadas sin cruce), ese cruce se representa con varios vértices en el
 *     mismo punto (scripts/lib-giros.mjs). Las copias crean giros nuevos (vueltas en U entre copias): se revisan en
 *     rondas hasta que una ronda no encuentre ninguno prohibido. Las calles largas se recorren por dentro y el
 *     sentido que no se puede se quita. Así toda ruta que arme Dijkstra es legal.
 *  4. Open-Meteo da la altitud a lo largo de cada calle (ascenso y descenso) y el esfuerzo E (1–10 por
 *     calle) se ESTIMA con pendiente, sinuosidad y congestión del corredor (lib-datos: calcularEsfuerzo).
 * Los tiempos son SIN tráfico en tiempo real.
 *
 * Uso:   npm run datos                      (descarga y genera)
 *        npm run datos -- --offline         (solo usa la caché de scripts/cache)
 *        npm run datos -- --salida ruta.json
 * Variables: OSRM_URL, ELEVATION_URL, OVERPASS_URL, DELAY_MS, ELEV_DELAY_MS, CACHE_DIR
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calcularEsfuerzo, congestionDeCalle, haversineM, perfilAltimetrico, remuestrear, simplificar, validar } from './lib-datos.mjs';
import { elegirAccesos, segmentosPublicos } from './lib-acceso.mjs';
import { comoTerminales, quitarSentidos, separarGiros, soloLoQueSirve } from './lib-giros.mjs';
import { controlDeCalle, controlDeGiro, controlDeVuelta, esDesvio, giros } from './lib-legalidad.mjs';
import { construirRed, tramosDeRuta } from './lib-red.mjs';
import { crearServicios } from './servicios.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const OFFLINE = args.includes('--offline');
const iSalida = args.indexOf('--salida');
const SALIDA = iSalida >= 0 ? resolve(args[iSalida + 1]) : resolve(AQUI, '../src/data/real.json');
const CACHE = process.env.CACHE_DIR ? resolve(process.env.CACHE_DIR) : resolve(AQUI, 'cache');

const RADIO_INTERCAMBIO_M = 40; // nodos de un mismo cruce (las dos calzadas de una vía dividida); menos que una cuadra (~100 m)
const PASO_ALTITUD_M = 200; // una altitud cada 200 m de calle
const MAX_PUNTOS_TRAZADO = 400; // tope de seguridad: con la tolerancia inicial de 2 m casi ninguna calle llega; el trazado no se sale de la vía
const RADIO_ACCESO_M = 800; // se busca una calle pública a lo sumo a esta distancia del centro del lugar
const RADIO_VUELTA_M = 3; // al probar una calle al revés: sobre su trazado exacto, nunca en la calzada vecina
const MAX_RONDAS_GIROS = 30; // cada ronda revisa los giros que crean las copias de la anterior (vueltas en U)

const redondear = (x, decimales) => Number(x.toFixed(decimales));

/**
 * Rutas (con alternativas) entre todos los pares ORDENADOS de lugares (de A a B y de B a A: con calles de una
 * sola vía la vuelta puede ir por otras calles), en tramos entre nodos.
 */
async function descargarRutas(lugares, consultarRutas) {
  const listas = [];
  const total = lugares.length * (lugares.length - 1);
  let hechos = 0;
  for (const A of lugares) {
    for (const B of lugares) {
      if (A === B) continue;
      const rutas = await consultarRutas(A, B);
      listas.push(...rutas.map((r) => tramosDeRuta(r, A.id, B.id)));
      if (++hechos % 40 === 0 || hechos === total) console.log(`   rutas: ${hechos}/${total} pares`);
    }
  }
  return listas;
}

/**
 * Accesos en carro de cada lugar (dónde empiezan y terminan sus rutas). El marcador sigue en el centro del lugar,
 * pero el carro llega por las calles públicas más cercanas según OpenStreetMap (nunca calles internas de un parque o
 * de una cuadra): una por calle cercana, p. ej. una en cada calzada de una vía dividida, para que cada ruta use la
 * que le queda de frente. El primero arma las rutas con OSRM; los demás se agregan a la red (`accesosExtra`).
 * Se puede fijar a mano con «acceso» en lugares.json (entonces es el único).
 */
async function conAccesos(lugares, consultarVias) {
  const resultado = [];
  for (const l of lugares) {
    if (l.acceso) {
      resultado.push({ ...l, accesosExtra: [], origenAcceso: 'manual' });
      continue;
    }
    const segmentos = segmentosPublicos(await consultarVias([l.lng, l.lat], RADIO_ACCESO_M));
    const [principal, ...otros] = elegirAccesos([l.lng, l.lat], segmentos, { radioMaxM: RADIO_ACCESO_M });
    if (!principal) throw new Error(`${l.id}: no hay ninguna calle pública a menos de ${RADIO_ACCESO_M} m; fije «acceso» a mano en lugares.json.`);
    const describir = (a) => `${Math.round(a.distanciaM)} m, por ${a.corredor || 'calle sin nombre'}`;
    resultado.push({
      ...l,
      acceso: { lat: principal.punto[1], lng: principal.punto[0] },
      accesosExtra: otros.map((a) => a.punto),
      origenAcceso: [principal, ...otros].map(describir).join(' · '),
    });
  }
  return resultado;
}

/** El lugar tal como lo ve el enrutador: en su acceso. */
const enAcceso = (l) => (l.acceso ? { ...l, lat: l.acceso.lat, lng: l.acceso.lng } : l);

/**
 * Trazados definitivos desde el principio (simplificados con error ≤ 2 m y redondeados a 5 decimales, ~1 m): la
 * revisión de giros, las altitudes y real.json usan exactamente la misma geometría, y `npm run datos:verificar`
 * encuentra en la caché las mismas consultas.
 */
const conTrazadoFinal = (red) => ({
  ...red,
  aristas: red.aristas.map((x) => ({ ...x, coords: simplificar(x.coords, MAX_PUNTOS_TRAZADO).map(([lng, lat]) => [redondear(lng, 5), redondear(lat, 5)]) })),
});

/** La red en el formato de real.json que entiende lib-legalidad (los lugares ya están en su acceso). */
const comoDatos = (red) => ({
  lugares: red.vertices,
  calles: red.aristas.map((x) => ({ a: x.a, b: x.b, unaVia: x.unaVia, conector: x.conector, geometria: x.coords })),
});

/**
 * Revisa todos los giros con OSRM y copia los cruces donde alguno está prohibido; repite, porque las copias crean
 * giros nuevos (una vuelta en U entre dos copias del mismo cruce), hasta que una ronda no encuentre ninguno.
 * Esa última ronda revisó TODOS los giros de la red final: es la confirmación.
 */
async function sinGirosProhibidos(inicial, verificarRecorrido) {
  let red = inicial;
  for (let ronda = 1; ronda <= MAX_RONDAS_GIROS; ronda++) {
    console.log(`   Giros, ronda ${ronda} (OSRM; red de ${red.vertices.length} vértices):`);
    const prohibidos = await girosProhibidos(red, verificarRecorrido);
    console.log(`   ${prohibidos.length} giros no se pueden hacer manejando (${prohibidos.filter((p) => p.code !== 'Ok').length} sin calle con ese rumbo)`);
    if (!prohibidos.length) return red;
    red = separarGiros(red, prohibidos);
  }
  throw new Error(`Después de ${MAX_RONDAS_GIROS} rondas siguen apareciendo giros prohibidos.`);
}

/**
 * Sentidos ({a, b}) de calles largas que OSRM no puede recorrer por dentro sin desviarse (entre los puntos de los
 * giros de sus extremos, que ya se revisaron): p. ej. una calle unida a través de un cruce de paso que no se puede cruzar.
 */
async function sentidosIlegales(red, verificarRecorrido) {
  const sentidos = red.aristas.flatMap((x) => (x.unaVia ? [{ x, linea: x.coords }] : [{ x, linea: x.coords }, { x, linea: [...x.coords].reverse(), vuelta: true }]));
  const ilegales = [];
  for (const { x, linea, vuelta } of sentidos) {
    const control = controlDeCalle(linea);
    if (!control) continue;
    const r = await verificarRecorrido(control.puntos);
    const legal = r.code === 'Ok' && r.routes[0].legs.every((leg, k) => !esDesvio(control.esperadosM[k], leg.distance));
    if (!legal) ilegales.push(vuelta ? { a: x.b, b: x.a } : { a: x.a, b: x.b });
  }
  return ilegales;
}

/** Trazados de las calles de una vía que OSRM sí puede recorrer al revés sin desviarse (son de doble sentido). */
async function callesReversibles(red, verificarRecorrido) {
  const unaVia = red.aristas.filter((x) => x.unaVia);
  const reversibles = [];
  for (const [i, x] of unaVia.entries()) {
    const control = controlDeVuelta(x.coords);
    if (control) {
      const r = await verificarRecorrido(control.puntos, { radioM: RADIO_VUELTA_M });
      const sinDesvio = r.code === 'Ok' && r.routes[0].legs.every((leg, k) => !esDesvio(control.esperadosM[k], leg.distance));
      if (sinDesvio) reversibles.push(x.coords);
    }
    if ((i + 1) % 100 === 0 || i + 1 === unaVia.length) console.log(`   probadas al revés: ${i + 1}/${unaVia.length}`);
  }
  return reversibles;
}

/** Giros que OSRM no puede hacer sin desviarse (o sin calle con ese rumbo): {vertice, de, a}. */
async function girosProhibidos(red, verificarRecorrido) {
  const lista = giros(comoDatos(red));
  const prohibidos = [];
  for (const [i, g] of lista.entries()) {
    const { puntos, esperadoM } = controlDeGiro(g);
    const r = await verificarRecorrido(puntos);
    if (r.code !== 'Ok' || esDesvio(esperadoM, r.routes[0].distance)) prohibidos.push({ vertice: g.vertice, de: g.entrada.de, a: g.salida.a, code: r.code });
    if ((i + 1) % 200 === 0 || i + 1 === lista.length) console.log(`   giros revisados: ${i + 1}/${lista.length}`);
  }
  return prohibidos;
}

/** Ascenso y descenso (m) de cada calle, pidiendo las altitudes de todas las calles en lotes; y la fuente usada. */
async function conAltitudes(aristas, consultarAltitudes) {
  const muestras = aristas.map((x) => remuestrear(x.coords, PASO_ALTITUD_M));
  const { alturas, fuente } = await consultarAltitudes(muestras.flat());
  let i = 0;
  const conDesnivel = aristas.map((x, k) => {
    const propias = alturas.slice(i, (i += muestras[k].length));
    const { ascenso, descenso } = perfilAltimetrico(propias);
    return { ...x, ascensoM: ascenso, descensoM: descenso };
  });
  return { aristas: conDesnivel, fuente };
}

/** Congestión estimada por corredor, guardada como congestión × metros para promediarla al unir calles. */
function conCongestion(aristas, tabla, centro) {
  return aristas.map((x) => {
    const puntoMedio = x.coords[Math.floor(x.coords.length / 2)];
    return { ...x, congestionM: congestionDeCalle({ corredor: x.corredor, puntoMedio }, tabla, centro) * x.distanciaM };
  });
}

/** Esfuerzo E (1–10) de cada calle, con su desnivel, su sinuosidad y su congestión promedio. */
function conEsfuerzo(red) {
  const pos = new Map(red.vertices.map((v) => [v.id, [v.lng, v.lat]]));
  const aristas = red.aristas.map((x) => {
    if (x.conector) return { ...x, e: 1 }; // 1 m entre el lugar y su acceso: sin pendiente, curvas ni tráfico
    const { valor } = calcularEsfuerzo({
      ascenso: x.ascensoM,
      descenso: x.descensoM,
      distanciaM: x.distanciaM,
      lineaRectaM: haversineM(pos.get(x.a), pos.get(x.b)),
      congestion: x.congestionM / x.distanciaM,
    });
    return { ...x, e: valor };
  });
  return { ...red, aristas };
}

/** Vértices de salida: los lugares con su centro (marcador) y su acceso (donde empieza la calle); los cruces, tal cual. */
function aSalida(red, lugaresConAcceso) {
  const porId = new Map(lugaresConAcceso.map((l) => [l.id, l]));
  const lugares = red.vertices.map((v) => {
    const l = porId.get(v.id);
    if (v.tipo !== 'lugar' || !l) return { id: v.id, nombre: v.nombre, tipo: v.tipo, lat: redondear(v.lat, 5), lng: redondear(v.lng, 5) };
    const acceso = l.acceso ? { acceso: [redondear(l.acceso.lng, 5), redondear(l.acceso.lat, 5)] } : {};
    return { id: v.id, nombre: l.nombre, tipo: v.tipo, lat: redondear(l.lat, 5), lng: redondear(l.lng, 5), ...acceso, terminal: true };
  });
  const calles = red.aristas.map((x) => ({
    a: x.a,
    b: x.b,
    ...(x.unaVia ? { unaVia: true } : {}), // sin el campo, la calle es de doble sentido
    ...(x.conector ? { conector: true } : {}), // une un lugar con su acceso: el verificador revisa llegar y salir
    corredor: x.corredor || undefined,
    d: redondear(x.distanciaM / 1000, 3), // km, al metro (hay calles de menos de 100 m entre intersecciones)
    t: Math.max(0.01, redondear(x.duracionS / 60, 2)), // min, 2 decimales (hay calles de pocos segundos)
    e: x.e,
    ascenso: Math.round(x.ascensoM),
    descenso: Math.round(x.descensoM),
    geometria: x.coords, // ya simplificada y redondeada (conTrazadoFinal), de a hacia b
  }));
  return { lugares, calles };
}

async function main() {
  const config = JSON.parse(await readFile(resolve(AQUI, 'lugares.json'), 'utf8'));
  const { consultarRutas, consultarAltitudes, consultarVias, verificarRecorrido } = crearServicios({ cacheDir: CACHE, offline: OFFLINE });
  const centro = config.lugares.find((l) => l.id === config.congestion.centro.lugar);
  if (!centro) throw new Error(`lugares.json: el centro de congestión «${config.congestion.centro.lugar}» no es un lugar.`);
  console.log(`▶ ${config.lugares.length} lugares${OFFLINE ? ' (modo offline)' : ''}\n`);

  console.log('   Accesos en carro (calle pública más cercana al centro, OpenStreetMap):');
  const lugares = await conAccesos(config.lugares, consultarVias);
  for (const l of lugares) console.log(`     ${l.id.padEnd(4)} ${l.origenAcceso}`);
  console.log('   Rutas entre accesos (ida y vuelta):');
  const enrutables = lugares.map(enAcceso);
  const listas = await descargarRutas(enrutables, consultarRutas);
  const recorrida = construirRed(listas, enrutables, { radioM: RADIO_INTERCAMBIO_M });
  console.log(`   red con lo recorrido: ${recorrida.vertices.length} vértices, ${recorrida.aristas.length} calles (${recorrida.aristas.filter((x) => x.unaVia).length} de una vía)`);
  console.log('   ¿Calles de una vía que en realidad son de doble sentido? (OSRM, al revés):');
  const dobleSentido = await callesReversibles(recorrida, verificarRecorrido);
  const accesosExtra = new Map(lugares.map((l) => [l.id, l.accesosExtra]));
  const inicial = conTrazadoFinal(comoTerminales(construirRed(listas, enrutables, { radioM: RADIO_INTERCAMBIO_M, dobleSentido }), { accesosExtra }));
  const extra = inicial.vertices.filter((v) => /@[2-9]$/.test(v.id)).length;
  console.log(`   accesos extra sobre la red: ${extra} de ${lugares.reduce((t, l) => t + l.accesosExtra.length, 0)}`);
  console.log(`   red vial: ${inicial.vertices.length} vértices, ${inicial.aristas.length} calles (${inicial.aristas.filter((x) => x.unaVia).length} de una vía)`);
  const sinGiros = await sinGirosProhibidos(inicial, verificarRecorrido);
  const ilegales = await sentidosIlegales(sinGiros, verificarRecorrido);
  console.log(`   calles largas que no se pueden recorrer en un sentido: ${ilegales.length}`);
  const vial = soloLoQueSirve(quitarSentidos(sinGiros, ilegales)); // quitar sentidos no crea giros nuevos
  console.log(`   red sin giros prohibidos: ${vial.vertices.length} vértices, ${vial.aristas.length} calles`);
  const altitudes = await conAltitudes(vial.aristas, consultarAltitudes);
  console.log(`   altitudes: ${altitudes.fuente}`);
  const conDatos = { ...vial, aristas: conCongestion(altitudes.aristas, config.congestion, [centro.lng, centro.lat]) };
  const red = conEsfuerzo(conDatos);
  const cruces = red.vertices.filter((v) => v.tipo === 'interseccion').length;
  console.log(`   ${cruces} intersecciones`);

  const salidaRed = aSalida(red, lugares);
  const errores = validar(salidaRed); // con el acceso de cada lugar, donde empiezan sus calles
  if (errores.length) {
    console.error('\n✖ Validación fallida:\n' + errores.map((e) => '  - ' + e).join('\n'));
    process.exit(1);
  }

  const salida = {
    meta: {
      generado: new Date().toISOString(),
      fuentes: ['© OpenStreetMap contributors (OSRM, perfil driving)', `${altitudes.fuente} (elevación)`],
      avisos: [
        'Los tiempos son SIN tráfico en tiempo real.',
        'El esfuerzo E es una ESTIMACIÓN: pendiente + sinuosidad + factor de congestión asignado a mano.',
        'Las coordenadas de los lugares son aproximadas.',
        'Los vértices son lugares e intersecciones de la red vial; las calles son los tramos entre ellos.',
      ],
      formulaE: 'E = round(clamp(1 + 4·min(g/6,1) + 2·min((sin−1)/0.6,1) + 3·min((c−1)/0.6,1), 1, 10))',
    },
    lugares: salidaRed.lugares,
    calles: salidaRed.calles,
  };
  await mkdir(dirname(SALIDA), { recursive: true });
  await writeFile(SALIDA, JSON.stringify(salida));
  console.log(`\n✔ Validación correcta. Archivo generado: ${SALIDA}`);
}

main().catch((e) => {
  console.error('\n✖ ' + e.message);
  process.exit(1);
});
