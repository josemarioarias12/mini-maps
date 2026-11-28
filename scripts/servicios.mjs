// Acceso a los servicios externos (OSRM, Open-Meteo u OpenTopoData, y Overpass) con caché en disco, pausas y reintentos.
// Se usa solo al generar los datos (npm run datos); la app nunca llama a estos servicios.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const OSRM = process.env.OSRM_URL ?? 'https://router.project-osrm.org';
const ELEVACION = process.env.ELEVATION_URL ?? 'https://api.open-meteo.com/v1/elevation';
const OVERPASS = process.env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter';
const PAUSA_OVERPASS_MS = 2500; // servidor comunitario: pocas consultas y espaciadas
const PAUSA_MS = Number(process.env.DELAY_MS ?? 1100); // pausa entre llamadas a OSRM
const PAUSA_ELEV_MS = Number(process.env.ELEV_DELAY_MS ?? 4000); // Open-Meteo limita por minuto: ir más despacio
const ESPERA_429_S = Number(process.env.RATE_LIMIT_WAIT_S ?? 65); // al recibir 429 se espera a que reinicie la ventana de 1 min
const ESPERA_MAXIMA_S = 180; // si el servidor pide esperar más (p. ej. agotó la cuota del día), se avisa en vez de esperar
const LIMITE_DIARIO = /daily|diari/i; // un 429 que dice que se agotó la cuota del día, aunque no traiga Retry-After
const OPENTOPODATA = process.env.OPENTOPODATA_URL ?? 'https://api.opentopodata.org/v1/srtm90m';
const PAUSA_TOPO_MS = 1100; // OpenTopoData: una consulta por segundo
const REINTENTOS = 6;
const LOTE_ELEVACION = 100; // máximo de puntos por consulta a Open-Meteo
const RANGO_RUMBO = 40; // ± grados: la calle del punto de control debe ir en el rumbo de la ruta
const RADIO_PUNTO_M = 30; // el punto de control no se puede mover a otra calle más lejana

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** El servidor pide esperar mucho más de lo razonable: agotó la cuota (p. ej. la diaria de Open-Meteo). */
class LimiteAgotado extends Error {
  /** `segundos`: la espera que pidió el servidor, o null si no la dijo (solo avisó que se agotó la cuota del día). */
  constructor(servicio, segundos) {
    super(`${servicio} agotó su límite de uso (${segundos === null ? 'cuota del día' : `pide esperar ${(segundos / 3600).toFixed(1)} h`})`);
    this.segundos = segundos;
  }
}

/** Servicios con caché en `cacheDir` (null: sin caché en disco). Con `offline` solo se lee la caché. */
export function crearServicios({ cacheDir, offline = false }) {
  let ultimaLlamada = 0;

  /** GET JSON con caché en disco, pausa entre llamadas y reintentos con backoff exponencial. */
  async function pedirJSON(url, pausaMs = PAUSA_MS) {
    const archivo = cacheDir ? resolve(cacheDir, `${createHash('sha1').update(url).digest('hex')}.json`) : null;
    try {
      if (archivo) return JSON.parse(await readFile(archivo, 'utf8'));
    } catch {
      /* no está en caché */
    }
    if (offline) throw new Error(`Modo --offline: falta en caché → ${url}`);

    let ultimoError;
    for (let intento = 0; intento < REINTENTOS; intento++) {
      const espera = ultimaLlamada + pausaMs - Date.now();
      if (espera > 0) await dormir(espera);
      ultimaLlamada = Date.now();
      try {
        const resp = await fetch(url, { headers: { 'User-Agent': 'MiniMaps-AlgebraLineal-CENFOTEC/1.0 (proyecto universitario)' } });
        if (resp.status === 429) {
          // Límite de uso: se respeta Retry-After y, si no viene, se espera ~1 minuto.
          const retry = Number(resp.headers.get('retry-after'));
          const conEspera = Number.isFinite(retry) && retry > 0;
          const seg = conEspera ? Math.max(retry, 5) : ESPERA_429_S;
          const diario = LIMITE_DIARIO.test(await resp.text().catch(() => '')); // p. ej. «Daily API request limit exceeded»
          if (seg > ESPERA_MAXIMA_S || diario) throw new LimiteAgotado(new URL(url).host, conEspera ? seg : null);
          console.warn(`   ⏳ límite de uso del servidor (429): esperando ${seg} s (intento ${intento + 1}/${REINTENTOS})`);
          await dormir(seg * 1000);
          ultimoError = new Error('HTTP 429');
          continue;
        }
        // 400 de OSRM = respuesta válida con un código (NoSegment, NoRoute…): es un resultado, no una falla de red.
        if (!resp.ok && !(resp.status === 400 && url.startsWith(OSRM))) throw new Error(`HTTP ${resp.status}`);
        const datos = await resp.json();
        if (archivo) {
          await mkdir(cacheDir, { recursive: true });
          await writeFile(archivo, JSON.stringify(datos));
        }
        return datos;
      } catch (e) {
        if (e instanceof LimiteAgotado) throw e; // reintentar no sirve: no se espera horas en silencio
        ultimoError = e;
        const backoff = Math.min(1500 * 2 ** intento, 30000);
        console.warn(`   ⚠ intento ${intento + 1}/${REINTENTOS} falló (${e.message}); reintentando en ${backoff / 1000} s`);
        await dormir(backoff);
      }
    }
    throw new Error(`No se pudo obtener ${url}: ${ultimoError?.message}`);
  }

  /**
   * Rutas en carro entre dos lugares: la mejor y las alternativas que ofrezca OSRM, con los nodos de
   * OpenStreetMap, la distancia y la duración de cada tramo y los nombres de las vías (pasos).
   */
  async function consultarRutas(A, B) {
    const url =
      `${OSRM}/route/v1/driving/${A.lng},${A.lat};${B.lng},${B.lat}` +
      '?alternatives=true&overview=full&geometries=geojson&steps=true&annotations=nodes,distance,duration'; // nodes: se conserva para no invalidar la caché
    const r = await pedirJSON(url);
    if (r.code !== 'Ok' || !r.routes?.length) throw new Error(`OSRM no encontró ruta ${A.id}–${B.id} (${r.code})`);
    return r.routes;
  }

  /** Altitudes de un lote de puntos [lng, lat] según Open-Meteo (modelo Copernicus de 90 m). */
  async function loteOpenMeteo(lote) {
    const lat = lote.map((p) => p[1].toFixed(5)).join(',');
    const lng = lote.map((p) => p[0].toFixed(5)).join(',');
    const r = await pedirJSON(`${ELEVACION}?latitude=${lat}&longitude=${lng}`, PAUSA_ELEV_MS);
    if (!Array.isArray(r.elevation) || r.elevation.length !== lote.length) throw new Error('Respuesta de elevación inválida (Open-Meteo)');
    return r.elevation;
  }

  /** Altitudes de un lote de puntos [lng, lat] según OpenTopoData (modelo SRTM de 90 m). */
  async function loteOpenTopoData(lote) {
    const lugares = lote.map((p) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join('%7C'); // «|» separa los puntos
    const r = await pedirJSON(`${OPENTOPODATA}?locations=${lugares}`, PAUSA_TOPO_MS);
    const alturas = r.status === 'OK' && Array.isArray(r.results) ? r.results.map((x) => x.elevation) : [];
    if (alturas.length !== lote.length || alturas.some((a) => typeof a !== 'number')) throw new Error('Respuesta de elevación inválida (OpenTopoData)');
    return alturas;
  }

  async function porLotes(puntos, pedirLote) {
    const alturas = [];
    for (let i = 0; i < puntos.length; i += LOTE_ELEVACION) alturas.push(...(await pedirLote(puntos.slice(i, i + LOTE_ELEVACION))));
    return alturas;
  }

  /**
   * Altitudes (m) de una lista de puntos [lng, lat], en lotes, y de qué fuente salieron. Si Open-Meteo agotó su cuota
   * del día, TODAS salen de OpenTopoData (un mismo modelo de elevación para toda la red: sin pendientes falsas).
   */
  async function consultarAltitudes(puntos) {
    try {
      return { alturas: await porLotes(puntos, loteOpenMeteo), fuente: 'Open-Meteo (Copernicus 90 m)' };
    } catch (e) {
      if (!(e instanceof LimiteAgotado)) throw e;
      console.warn(`   ⚠ ${e.message}: las altitudes salen de OpenTopoData (SRTM 90 m).`);
      return { alturas: await porLotes(puntos, loteOpenTopoData), fuente: 'OpenTopoData (SRTM 90 m)' };
    }
  }

  /**
   * Pide a OSRM recorrer los puntos de control en orden, cada uno sobre una calle con el rumbo indicado (a ≤ `radioM`).
   * Devuelve la respuesta tal cual: code 'Ok' con la distancia de cada tramo, o 'NoSegment' si no hay calle con ese rumbo.
   */
  async function verificarRecorrido(puntos, { radioM = RADIO_PUNTO_M } = {}) {
    const coords = puntos.map((p) => `${p.punto[0].toFixed(6)},${p.punto[1].toFixed(6)}`).join(';');
    const rumbos = puntos.map((p) => (p.rumbo === null ? '' : `${Math.round(p.rumbo)},${RANGO_RUMBO}`)).join(';');
    const radios = puntos.map((p) => (p.rumbo === null ? 'unlimited' : String(radioM))).join(';');
    return pedirJSON(`${OSRM}/route/v1/driving/${coords}?overview=false&continue_straight=true&bearings=${rumbos}&radiuses=${radios}`);
  }

  /**
   * Vías de OpenStreetMap (con sus etiquetas y su trazado) a menos de `radioM` de un punto [lng, lat], vía Overpass.
   * Solo se piden las clases por las que circulan carros; lib-acceso decide cuáles sirven como acceso.
   */
  async function consultarVias([lng, lat], radioM) {
    const consulta = `[out:json][timeout:25];way(around:${radioM},${lat.toFixed(6)},${lng.toFixed(6)})[highway~"^(trunk|primary|secondary|tertiary|unclassified|residential)$"];out tags geom;`;
    const r = await pedirJSON(`${OVERPASS}?data=${encodeURIComponent(consulta)}`, PAUSA_OVERPASS_MS);
    if (!Array.isArray(r.elements)) throw new Error('Respuesta de Overpass inválida');
    return r.elements;
  }

  return { consultarRutas, consultarAltitudes, verificarRecorrido, consultarVias };
}
