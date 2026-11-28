// Acceso en carro de un lugar (funciones puras, probadas con Vitest).
//
// El marcador va en el centro del lugar (el parque, la iglesia, el edificio), pero el carro no entra al centro
// de una cuadra o de un parque: sus calles internas son de uso restringido. El acceso es el punto más cercano
// al centro sobre una CALLE PÚBLICA según la clasificación de OpenStreetMap; ahí empiezan y terminan las rutas.

/** Clases de vía de OpenStreetMap por las que circulan carros y a las que se puede llegar desde la calle. */
const CLASES_PUBLICAS = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential']);
// Fuera quedan: service (calles internas de parques, parqueos y condominios), living_street y peatonales,
// las rampas (*_link) y las autopistas (motorway), a las que no se entra en cualquier punto.
const RESTRINGIDO = new Set(['no', 'private', 'customers', 'delivery', 'agricultural', 'forestry', 'permit']);

/** Nombre de la vía: «Ruta 105» si tiene número; si no, su nombre. */
const nombreVia = (tags) => {
  const ref = tags.ref?.split(';')[0]?.trim();
  return ref ? `Ruta ${ref}` : (tags.name ?? '').trim();
};

const esPublica = (tags = {}) =>
  CLASES_PUBLICAS.has(tags.highway) &&
  tags.area !== 'yes' &&
  !['access', 'vehicle', 'motor_vehicle', 'motorcar'].some((clave) => RESTRINGIDO.has(tags[clave]));

/**
 * Segmentos de las calles públicas para carro entre las vías que devuelve Overpass (`out tags geom`).
 * `excluir`: nombres de vía a los que no se entra en cualquier punto aunque su clase lo permita (p. ej. «Ruta 39»).
 */
export function segmentosPublicos(vias, { excluir = [] } = {}) {
  return vias
    .filter((v) => v.type === 'way' && esPublica(v.tags) && !excluir.includes(nombreVia(v.tags)) && (v.geometry?.length ?? 0) >= 2)
    .flatMap((v) => {
      const puntos = v.geometry.map(({ lon, lat }) => [lon, lat]);
      return puntos.slice(1).map((hasta, i) => ({ desde: puntos[i], hasta, corredor: nombreVia(v.tags) }));
    });
}

/** Punto de un segmento a-b más cercano a p (proyección plana local) y su distancia en metros. */
function proyeccion(p, a, b) {
  const kx = 111_320 * Math.cos((p[1] * Math.PI) / 180);
  const ky = 110_574;
  const [ax, ay, bx, by] = [(a[0] - p[0]) * kx, (a[1] - p[1]) * ky, (b[0] - p[0]) * kx, (b[1] - p[1]) * ky];
  const [dx, dy] = [bx - ax, by - ay];
  const t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)));
  return { punto: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], distanciaM: Math.hypot(ax + t * dx, ay + t * dy) };
}

/** Acceso: el punto de los `segmentos` más cercano a `centro`. Devuelve null si no hay ninguno a `radioMaxM`. */
export function elegirAcceso(centro, segmentos, { radioMaxM = 800 } = {}) {
  let mejor = null;
  for (const s of segmentos) {
    const candidato = proyeccion(centro, s.desde, s.hasta);
    if (!mejor || candidato.distanciaM < mejor.distanciaM) mejor = { ...candidato, corredor: s.corredor };
  }
  return mejor && mejor.distanciaM <= radioMaxM ? mejor : null;
}
