// Acceso en carro de un lugar (funciones puras, probadas con Vitest).
//
// El marcador va en el centro del lugar (el parque, la iglesia, el edificio), pero el carro no entra al centro
// de una cuadra o de un parque: sus calles internas son de uso restringido. Los ACCESOS son los puntos más cercanos
// al centro sobre las CALLES PÚBLICAS de alrededor (OpenStreetMap): uno por calle cercana, p. ej. uno en cada calzada
// de una vía dividida. Cada ruta usa el que le queda de frente según de dónde viene, no un punto fijo.

/** Clases de vía de OpenStreetMap por las que circulan carros y a las que se puede llegar desde la calle. */
const CLASES_PUBLICAS = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential']);
// Fuera quedan: service (calles internas de parques, parqueos y condominios), living_street y peatonales,
// las rampas (*_link) y las autopistas, en las que no se para.
const RESTRINGIDO = new Set(['no', 'private', 'customers', 'delivery', 'agricultural', 'forestry', 'permit']);
const VELOCIDAD_AUTOPISTA_KMH = 80;
const MARGEN_ACCESOS_M = 60; // otros accesos: a lo sumo esto más lejos que el más cercano
const SEPARACION_ACCESOS_M = 6; // dos accesos más juntos que esto son el mismo (las dos calzadas están a 7–9 m)
const SOBRE_LA_VIA_M = 1; // un punto a menos de esto de una vía está sobre ella
const MAX_ACCESOS = 3;

/** Nombre de la vía: «Ruta 105» si tiene número; si no, su nombre. */
const nombreVia = (tags) => {
  const ref = tags.ref?.split(';')[0]?.trim();
  return ref ? `Ruta ${ref}` : (tags.name ?? '').trim();
};

/**
 * ¿Es una autopista? En Costa Rica casi todas las rutas nacionales son «trunk», también sus tramos urbanos (la
 * Calle 42 es parte de la Ruta 27): se reconoce por el nombre («Autopista …») o por la velocidad (≥ 80 km/h).
 */
const esAutopista = (tags) =>
  tags.highway === 'motorway' || /^autopista\b/i.test(tags.name ?? '') || Number.parseInt(tags.maxspeed ?? '', 10) >= VELOCIDAD_AUTOPISTA_KMH;

const esPublica = (tags = {}) =>
  CLASES_PUBLICAS.has(tags.highway) &&
  tags.area !== 'yes' &&
  !esAutopista(tags) &&
  !['access', 'vehicle', 'motor_vehicle', 'motorcar'].some((clave) => RESTRINGIDO.has(tags[clave]));

/** Segmentos de las calles públicas para carro entre las vías que devuelve Overpass (`out tags geom`). */
export function segmentosPublicos(vias) {
  return vias
    .filter((v) => v.type === 'way' && esPublica(v.tags) && (v.geometry?.length ?? 0) >= 2)
    .flatMap((v) => {
      const puntos = v.geometry.map(({ lon, lat }) => [lon, lat]);
      return puntos.slice(1).map((hasta, i) => ({ desde: puntos[i], hasta, corredor: nombreVia(v.tags), via: v.id, inicio: i === 0, fin: i === puntos.length - 2 }));
    });
}

/** Punto de un segmento a-b más cercano a p (proyección plana local) y su distancia en metros. */
function proyeccion(p, a, b) {
  const kx = 111_320 * Math.cos((p[1] * Math.PI) / 180);
  const ky = 110_574;
  const [ax, ay, bx, by] = [(a[0] - p[0]) * kx, (a[1] - p[1]) * ky, (b[0] - p[0]) * kx, (b[1] - p[1]) * ky];
  const [dx, dy] = [bx - ax, by - ay];
  const t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)));
  return { punto: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], distanciaM: Math.hypot(ax + t * dx, ay + t * dy), t };
}

const metros = (p, q) => proyeccion(p, q, q).distanciaM;

/** El punto más cercano al centro de cada vía (y si cae en un extremo de la vía). */
function masCercanoPorVia(centro, segmentos) {
  const porVia = new Map();
  for (const s of segmentos) {
    const { punto, distanciaM, t } = proyeccion(centro, s.desde, s.hasta);
    const enExtremo = (s.inicio && t === 0) || (s.fin && t === 1);
    const previo = porVia.get(s.via);
    if (!previo || distanciaM < previo.distanciaM) porVia.set(s.via, { via: s.via, punto, distanciaM, corredor: s.corredor, enExtremo });
  }
  return porVia;
}

/**
 * ¿El candidato es solo el extremo de una vía donde la calle sigue en otra vía que pasa más cerca? Pasa cuando
 * OpenStreetMap parte una calle en varias vías: esa parte no es otro acceso, es la misma calle.
 */
const sigueEnOtraVia = (a, porVia, segmentos) =>
  a.enExtremo &&
  segmentos.some((s) => s.via !== a.via && porVia.get(s.via).distanciaM < a.distanciaM && proyeccion(a.punto, s.desde, s.hasta).distanciaM <= SOBRE_LA_VIA_M);

/**
 * Accesos del lugar, del más cercano al más lejano: el punto más cercano al `centro` de cada calle pública a menos
 * de `radioMaxM`, sin pasar de 60 m más que el más cercano, separados al menos 6 m y como mucho 3. Una calle que
 * OpenStreetMap parte en varias vías cuenta una vez. Vacío si no hay ninguna calle pública cerca.
 */
export function elegirAccesos(centro, segmentos, { radioMaxM = 800 } = {}) {
  const porVia = masCercanoPorVia(centro, segmentos);
  const ordenados = [...porVia.values()].filter((a) => a.distanciaM <= radioMaxM).sort((a, b) => a.distanciaM - b.distanciaM);
  const elegidos = [];
  for (const a of ordenados) {
    if (elegidos.length === MAX_ACCESOS || a.distanciaM > ordenados[0].distanciaM + MARGEN_ACCESOS_M) break;
    if (sigueEnOtraVia(a, porVia, segmentos)) continue;
    if (elegidos.every((e) => metros(e.punto, a.punto) >= SEPARACION_ACCESOS_M)) elegidos.push({ punto: a.punto, distanciaM: a.distanciaM, corredor: a.corredor });
  }
  return elegidos;
}
