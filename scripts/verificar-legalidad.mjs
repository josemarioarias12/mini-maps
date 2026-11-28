#!/usr/bin/env node
/**
 * Verifica con OSRM que TODAS las rutas que la app puede armar se puedan MANEJAR legalmente: sin contravía, sin giros
 * prohibidos y sin vueltas en U donde no se permiten (reglas de OpenStreetMap). Revisa cada giro de la red y cada
 * calle larga (scripts/lib-legalidad.mjs): si todas las piezas son legales, toda ruta de Dijkstra lo es, con
 * cualquier combinación de pesos (Dijkstra no atraviesa los lugares: sus conectores no son giros en la calle).
 *
 * Uso:   npm run datos:verificar            (usa la caché de scripts/cache y consulta lo que falte)
 *        npm run datos:verificar -- --offline
 * Escribe el detalle en scripts/cache/legalidad.json y termina con error si encuentra algún problema.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { controlDeCalle, controlDeGiro, esDesvio, giros } from './lib-legalidad.mjs';
import { crearServicios } from './servicios.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const OFFLINE = process.argv.includes('--offline');
const CACHE = process.env.CACHE_DIR ? resolve(process.env.CACHE_DIR) : resolve(AQUI, 'cache');
const AVANCE_CADA = 100;

/** Revisa cada giro: devuelve los que OSRM no puede hacer sin desviarse. */
async function revisarGiros(red, verificarRecorrido, nombre) {
  const lista = giros(red);
  const problemas = [];
  for (const [i, g] of lista.entries()) {
    const { puntos, esperadoM } = controlDeGiro(g);
    const r = await verificarRecorrido(puntos);
    const donde = `${nombre(g.entrada.de)} → ${nombre(g.vertice)} → ${nombre(g.salida.a)}`;
    const base = { tipo: 'giro', vertice: g.vertice, de: g.entrada.de, a: g.salida.a, donde, esperadoM: Math.round(esperadoM) };
    if (r.code !== 'Ok') problemas.push({ ...base, motivo: `sin calle con ese rumbo (${r.code})` });
    else if (esDesvio(esperadoM, r.routes[0].distance)) problemas.push({ ...base, motivo: 'desvío obligado', osrmM: Math.round(r.routes[0].distance) });
    if ((i + 1) % AVANCE_CADA === 0) console.log(`   giros: ${i + 1}/${lista.length}`);
  }
  return { revisados: lista.length, problemas };
}

/** Revisa cada calle larga en su sentido (las de doble sentido, en los dos). */
async function revisarCalles(red, verificarRecorrido, nombre) {
  const sentidos = red.calles.flatMap((c) => (c.unaVia ? [{ c, linea: c.geometria }] : [{ c, linea: c.geometria }, { c, linea: [...c.geometria].reverse(), vuelta: true }]));
  const problemas = [];
  let revisados = 0;
  for (const { c, linea, vuelta } of sentidos) {
    const control = controlDeCalle(linea);
    if (!control) continue;
    revisados++;
    const r = await verificarRecorrido(control.puntos);
    const [de, a] = vuelta ? [c.b, c.a] : [c.a, c.b];
    const base = { tipo: 'calle', de, a, donde: `${nombre(de)} → ${nombre(a)}` };
    if (r.code !== 'Ok') problemas.push({ ...base, motivo: `sin calle con ese rumbo (${r.code})` });
    else {
      const malos = r.routes[0].legs.filter((leg, k) => esDesvio(control.esperadosM[k], leg.distance));
      if (malos.length) problemas.push({ ...base, motivo: 'desvío obligado', osrmM: Math.round(malos[0].distance) });
    }
  }
  return { revisados, problemas };
}

async function main() {
  const red = JSON.parse(await readFile(resolve(AQUI, '../src/data/real.json'), 'utf8'));
  const porId = new Map(red.lugares.map((v) => [v.id, v]));
  const nombre = (id) => {
    const v = porId.get(id);
    return v?.tipo === 'interseccion' ? `${id} (${v.nombre})` : (v?.nombre ?? id);
  };
  const { verificarRecorrido } = crearServicios({ cacheDir: CACHE, offline: OFFLINE });
  console.log(`▶ Red: ${red.lugares.length} vértices, ${red.calles.length} calles (${red.calles.filter((c) => c.unaVia).length} de una vía)\n`);

  const calles = await revisarCalles(red, verificarRecorrido, nombre);
  console.log(`   calles largas revisadas: ${calles.revisados}`);
  const vueltas = await revisarGiros(red, verificarRecorrido, nombre);
  const problemas = [...calles.problemas, ...vueltas.problemas];

  await mkdir(CACHE, { recursive: true });
  await writeFile(resolve(CACHE, 'legalidad.json'), JSON.stringify(problemas, null, 1));
  const total = calles.revisados + vueltas.revisados;
  console.log(`\n${problemas.length === 0 ? '✔' : '✖'} ${total - problemas.length} de ${total} piezas (${vueltas.revisados} giros y ${calles.revisados} calles largas) se pueden manejar legalmente.`);
  for (const p of problemas.slice(0, 20)) console.log(`   - ${p.tipo} ${p.donde}: ${p.motivo}${p.osrmM ? ` (${p.esperadoM ?? '…'} m en la red, ${p.osrmM} m manejando)` : ''}`);
  if (problemas.length > 20) console.log(`   … y ${problemas.length - 20} más (scripts/cache/legalidad.json)`);
  if (problemas.length) process.exit(1);
}

main().catch((e) => {
  console.error('\n✖ ' + e.message);
  process.exit(1);
});
