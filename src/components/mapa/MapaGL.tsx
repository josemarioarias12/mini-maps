import 'maplibre-gl/dist/maplibre-gl.css';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { Map as MLMap, Marker, Popup, StyleSpecification } from 'maplibre-gl';
import type { Grafo, Lugar } from '../../lib/tipos';
import type { LngLat, Zona } from '../../lib/geo';
import { distanciaKm, interpolar, limites, trozoHasta } from '../../lib/geo';
import { esLugar } from '../../lib/lugares';
import type { Vista } from '../../lib/enlaces';
import { prefiereMenosMovimiento } from '../../hooks/useCapacidades';
import { callesGeoJSON, fijarDatos, instalarCapas, lineaGeoJSON, lineasGeoJSON, zonaGeoJSON } from './capasMapa';
import { atribucionCerrada } from './atribucion';
import { FUENTE_ELEVACION } from '../../data/datasetActivo';
import { aplicarEstado, crearMarcador, ordenarEtiquetas } from './marcadores';
import type { EstadoMarcador, Marcador } from './marcadores';

type MapLibre = typeof import('maplibre-gl');

const ESTILO_CLARO = 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json';
const ESTILO_OSCURO = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
// OSM y CARTO ya los declaran los estilos base (vectorial y raster); aquí solo lo que no viene en ellos.
const ATRIBUCION = [FUENTE_ELEVACION];

/** Plan B: teselas raster de CARTO si el estilo vectorial no carga. */
const estiloRaster = (oscuro: boolean): StyleSpecification => ({
  version: 8,
  sources: {
    base: {
      type: 'raster',
      tiles: ['a', 'b', 'c', 'd'].map((s) => `https://${s}.basemaps.cartocdn.com/rastertiles/${oscuro ? 'dark_all' : 'voyager'}/{z}/{x}/{y}.png`),
      tileSize: 256,
      attribution: '© OpenStreetMap contributors © CARTO',
    },
  },
  layers: [{ id: 'base', type: 'raster', source: 'base' }],
});

export interface MapaGLRef {
  vistaInicial: () => void;
}

interface Props {
  grafo: Grafo;
  oscuro: boolean;
  origen: string | null;
  destino: string | null;
  vista: Vista;
  ruta: LngLat[] | null;
  alternativas: LngLat[][];
  isoPoligono: Zona | null;
  alcanzables: Set<string> | null;
  reproduciendo: boolean;
  ciclo: number;
  onFin: () => void;
  onElegir: (id: string, rol: 'origen' | 'destino') => void;
  relleno: { izq: number; abajo: number };
  escritorio: boolean;
  onListo: () => void;
  onError: (mensaje: string) => void;
}

const DURACION_MS = 9000;
const MIN_TRAMO_A_PIE_M = 15;

/**
 * Trazos a pie del marcador del origen y del destino hasta donde el carro arranca o se detiene: el primer y el
 * último punto de la ruta (un lugar puede tener varios accesos y cada ruta usa el que le queda de frente). Sin
 * ruta, hasta su acceso principal.
 */
function tramosAPie(q: Pick<Props, 'grafo' | 'origen' | 'destino' | 'vista' | 'ruta'>): LngLat[][] {
  const extremos: [string | null, LngLat | undefined][] = [
    [q.origen, q.ruta?.[0]],
    [q.vista === 'alcance' ? null : q.destino, q.ruta?.[q.ruta.length - 1]],
  ];
  return extremos
    .flatMap(([id, enRuta]): LngLat[][] => {
      const l = q.grafo.lugares.find((x) => x.id === id);
      const calle = enRuta ?? l?.acceso;
      return l && calle && l.lat !== undefined && l.lng !== undefined ? [[[l.lng, l.lat], calle]] : [];
    })
    .filter(([a, b]) => distanciaKm(a, b) * 1000 > MIN_TRAMO_A_PIE_M);
}
/** Al mover el tiempo de la isócrona se espera a que el control se quede quieto antes de reencuadrar. */
const ESPERA_ENCUADRE_ISOCRONA_MS = 350;

/** Mapa real con MapLibre GL: calles reales, ruta animada, isócrona y marcadores. */
export const MapaGL = forwardRef<MapaGLRef, Props>(function MapaGL(props, refExterna) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<MLMap | null>(null);
  const mlRef = useRef<MapLibre | null>(null);
  const marcadores = useRef<Map<string, Marcador>>(new Map());
  const popupRef = useRef<Popup | null>(null);
  const cocheRef = useRef<Marker | null>(null);
  const progreso = useRef(0);
  const raf = useRef(0);
  const ultimo = useRef(0);
  const p = useRef(props);
  p.current = props;
  const [listo, setListo] = useState(false);
  // Cada recálculo entrega un arreglo nuevo aunque el trazado sea el mismo: los efectos que reencuadran
  // o reinician la animación dependen del contenido, no de la identidad del arreglo.
  const firmaRuta = useMemo(() => props.ruta?.map((c) => c.join(',')).join(';') ?? '', [props.ruta]);

  const limitesTodos = (): [number, number, number, number] | null =>
    limites(p.current.grafo.lugares.filter((l) => esLugar(l) && l.lat !== undefined && l.lng !== undefined).map((l) => [l.lng as number, l.lat as number] as LngLat));

  const encuadrar = (caja: [number, number, number, number] | null, instantaneo = false) => {
    const mapa = mapaRef.current;
    if (!mapa || !caja) return;
    const { izq, abajo } = p.current.relleno;
    mapa.fitBounds([[caja[0], caja[1]], [caja[2], caja[3]]], {
      padding: { top: 90, right: 50, bottom: 50 + abajo, left: 50 + izq },
      maxZoom: 14,
      duration: instantaneo || prefiereMenosMovimiento() ? 0 : 1200,
    });
  };

  useImperativeHandle(refExterna, () => ({ vistaInicial: () => encuadrar(limitesTodos()) }));

  const estadoDe = (id: string): EstadoMarcador => {
    const q = p.current;
    return { origen: id === q.origen, destino: id === q.destino && q.vista !== 'alcance', alcanzable: q.vista === 'alcance' && (q.alcanzables?.has(id) ?? false) };
  };
  const reordenarEtiquetas = () => {
    if (mapaRef.current) ordenarEtiquetas(mapaRef.current, marcadores.current, estadoDe);
  };

  const actualizarDatos = () => {
    const mapa = mapaRef.current;
    if (!mapa) return;
    const q = p.current;
    fijarDatos(mapa, 'ruta', lineaGeoJSON(q.ruta));
    fijarDatos(mapa, 'alt', lineasGeoJSON(q.alternativas));
    fijarDatos(mapa, 'iso', zonaGeoJSON(q.isoPoligono));
    fijarDatos(mapa, 'accesos', lineasGeoJSON(tramosAPie(q)));
    fijarDatos(mapa, 'progreso', lineaGeoJSON(q.ruta && progreso.current > 0 ? trozoHasta(q.ruta, progreso.current) : null));
  };

  /** (Re)crea capas propias y datos: al cargar cada estilo y cuando cambia el grafo. */
  const dibujarTodo = () => {
    const mapa = mapaRef.current;
    if (!mapa) return;
    instalarCapas(mapa, p.current.oscuro);
    fijarDatos(mapa, 'calles', callesGeoJSON(p.current.grafo));
    actualizarDatos();
  };

  // ---- Crear el mapa (una vez) ----
  useEffect(() => {
    let cancelado = false;
    let rasterAplicado = false;
    (async () => {
      const mod = await import('maplibre-gl');
      if (cancelado || !contenedor.current) return;
      const ml = (mod.default ?? mod) as MapLibre;
      mlRef.current = ml;
      const mapa = new ml.Map({
        container: contenedor.current,
        style: p.current.oscuro ? ESTILO_OSCURO : ESTILO_CLARO,
        center: [-84.08, 9.93],
        zoom: 10,
        attributionControl: false,
        pitchWithRotate: true,
      });
      mapaRef.current = mapa;
      mapa.addControl(new ml.NavigationControl({ visualizePitch: true }), 'top-right');
      mapa.addControl(new ml.ScaleControl({ unit: 'metric' }), 'bottom-right');
      mapa.on('style.load', dibujarTodo);
      mapa.on('move', reordenarEtiquetas);
      mapa.once('load', () => {
        setListo(true);
        p.current.onListo();
        encuadrar(limitesTodos(), true);
      });
      mapa.on('error', (e) => {
        const msg = String((e as { error?: Error }).error?.message ?? 'Error de mapa');
        if (!mapa.isStyleLoaded() && !rasterAplicado) {
          rasterAplicado = true; // el estilo vectorial no cargó: se prueba el plan B (raster)
          mapa.setStyle(estiloRaster(p.current.oscuro), { diff: false });
          return;
        }
        if (/style|tile|fetch|network|Failed/i.test(msg)) p.current.onError('No se pudieron cargar las teselas del mapa.');
      });
    })().catch(() => p.current.onError('No se pudo iniciar el mapa (WebGL no disponible).'));

    return () => {
      cancelado = true;
      cancelAnimationFrame(raf.current);
      marcadores.current.forEach((m) => m.marker.remove());
      marcadores.current.clear();
      mapaRef.current?.remove();
      mapaRef.current = null;
      setListo(false);
    };
  }, []);

  // ---- Cambio de tema: se cambia el estilo base ----
  // diff: false fuerza una recarga completa que emite 'style.load' (ahí se vuelven a poner las capas).
  // Con el diff por defecto MapLibre borraba la ruta y las calles sin avisar.
  const primerTema = useRef(true);
  useEffect(() => {
    if (primerTema.current) {
      primerTema.current = false;
      return;
    }
    mapaRef.current?.setStyle(props.oscuro ? ESTILO_OSCURO : ESTILO_CLARO, { diff: false });
  }, [props.oscuro]);

  // ---- Datos del grafo (calles) cuando cambia ----
  useEffect(() => {
    if (listo) dibujarTodo();
  }, [listo, props.grafo]);

  useEffect(actualizarDatos, [props.ruta, props.alternativas, props.isoPoligono, props.origen, props.destino, props.vista, props.grafo, listo]);

  // ---- Marcadores ----
  useEffect(() => {
    const ml = mlRef.current;
    const mapa = mapaRef.current;
    if (!ml || !mapa || !listo) return;
    const actuales = marcadores.current;
    const ids = new Set(props.grafo.lugares.filter(esLugar).map((l) => l.id)); // las intersecciones no llevan marcador
    actuales.forEach((m, id) => {
      if (!ids.has(id)) {
        m.marker.remove();
        actuales.delete(id);
      }
    });
    props.grafo.lugares.filter(esLugar).forEach((l: Lugar, i) => {
      if (l.lat === undefined || l.lng === undefined || actuales.has(l.id)) return;
      actuales.set(l.id, crearMarcador(ml, mapa, l, i, (conTeclado) => abrirTarjeta(l, conTeclado)));
    });
  }, [props.grafo.lugares, listo]);

  /** Tarjeta del lugar (estilos .pp-* en styles.css). Con el teclado el foco pasa a la tarjeta; con el mouse no. */
  const abrirTarjeta = (l: Lugar, conTeclado: boolean) => {
    const ml = mlRef.current;
    const mapa = mapaRef.current;
    if (!ml || !mapa || l.lat === undefined || l.lng === undefined) return;
    popupRef.current?.remove();
    const cont = document.createElement('div');
    cont.className = 'pp';
    const titulo = document.createElement('p');
    titulo.className = 'pp-titulo';
    titulo.textContent = l.nombre;
    const fila = document.createElement('div');
    fila.className = 'pp-acciones';
    (['origen', 'destino'] as const).forEach((rol) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `pp-boton pp-${rol}`;
      b.textContent = rol === 'origen' ? 'Usar como origen' : 'Usar como destino';
      b.addEventListener('click', () => {
        p.current.onElegir(l.id, rol);
        popupRef.current?.remove();
      });
      fila.appendChild(b);
    });
    cont.append(titulo, fila);
    popupRef.current = new ml.Popup({ offset: 18, closeButton: true, maxWidth: '320px', className: 'pp-popup', focusAfterOpen: conTeclado })
      .setLngLat([l.lng, l.lat])
      .setDOMContent(cont)
      .addTo(mapa);
  };

  // Estilo de los marcadores según origen/destino/alcanzables, y nombres sin encimarse
  useEffect(() => {
    marcadores.current.forEach((m, id) => aplicarEstado(m, estadoDe(id)));
    reordenarEtiquetas();
  }, [props.origen, props.destino, props.vista, props.alcanzables, props.grafo.lugares, listo]);

  // ---- Atribución: donde el panel no la tapa (a la izquierda está el panel; en celular, la hoja inferior) ----
  useEffect(() => {
    const ml = mlRef.current;
    const mapa = mapaRef.current;
    if (!ml || !mapa || !listo) return;
    const control = new ml.AttributionControl({ compact: true, customAttribution: ATRIBUCION });
    mapa.addControl(control, props.escritorio ? 'bottom-right' : 'top-left');
    const elemento = contenedor.current?.querySelector<HTMLElement>('.maplibregl-ctrl-attrib');
    const soltar = elemento ? atribucionCerrada(elemento) : () => undefined; // empieza cerrada: solo la «i»
    return () => {
      soltar();
      if (mapaRef.current === mapa) mapa.removeControl(control); // si el mapa ya se destruyó, no hay nada que quitar
    };
  }, [listo, props.escritorio]);

  // ---- Encuadre automático ----
  useEffect(() => {
    if (!listo) return;
    if (props.vista === 'alcance' && props.isoPoligono) {
      const caja = limites(props.isoPoligono.flat(2));
      const espera = setTimeout(() => encuadrar(caja), ESPERA_ENCUADRE_ISOCRONA_MS);
      return () => clearTimeout(espera);
    }
    if (props.ruta && props.ruta.length > 1) return encuadrar(limites(props.ruta));
    const o = props.grafo.lugares.find((l) => l.id === props.origen);
    if (o?.lat !== undefined && o.lng !== undefined) {
      mapaRef.current?.flyTo({ center: [o.lng, o.lat], zoom: 12, duration: prefiereMenosMovimiento() ? 0 : 1000 });
    }
  }, [firmaRuta, props.origen, props.vista, props.isoPoligono, listo]);

  // ---- Animación de la ruta: línea que se dibuja + vehículo que recorre el trayecto ----
  // Se reinicia con `ciclo` («Repetir») o si cambia el trazado; recalcular la misma ruta no borra lo ya dibujado.
  useEffect(() => {
    cancelAnimationFrame(raf.current);
    progreso.current = 0;
    cocheRef.current?.remove();
    cocheRef.current = null;
    actualizarDatos();
    if (prefiereMenosMovimiento() && !p.current.reproduciendo && p.current.ruta) {
      progreso.current = 1; // movimiento reducido: la ruta se ve completa hasta que se pida reproducirla
      actualizarDatos();
    }
  }, [props.ciclo, firmaRuta]);

  useEffect(() => {
    const ml = mlRef.current;
    const mapa = mapaRef.current;
    const ruta = props.ruta;
    if (!ruta) {
      // Sin ruta (p. ej. vista «¿Hasta dónde llego?»): el vehículo no debe quedar flotando en el mapa.
      cocheRef.current?.remove();
      cocheRef.current = null;
    }
    if (!props.reproduciendo || !ml || !mapa || !ruta || ruta.length < 2 || !listo) return;
    if (progreso.current >= 1) progreso.current = 0; // pedir reproducir una ruta ya completa la anima desde el inicio
    if (!cocheRef.current) {
      const el = document.createElement('div');
      el.className = 'mk-coche';
      cocheRef.current = new ml.Marker({ element: el }).setLngLat(ruta[0]).addTo(mapa);
    }
    ultimo.current = performance.now();
    const paso = (t: number) => {
      progreso.current = Math.min(1, progreso.current + (t - ultimo.current) / DURACION_MS);
      ultimo.current = t;
      fijarDatos(mapa, 'progreso', lineaGeoJSON(trozoHasta(ruta, progreso.current)));
      cocheRef.current?.setLngLat(interpolar(ruta, progreso.current));
      if (progreso.current < 1) {
        raf.current = requestAnimationFrame(paso);
        return;
      }
      // Terminado: el vehículo se quita para no tapar el marcador de destino.
      cocheRef.current?.remove();
      cocheRef.current = null;
      p.current.onFin();
    };
    raf.current = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf.current);
  }, [props.reproduciendo, firmaRuta, props.ciclo, listo]);

  // MapLibre agrega `position: relative` a su contenedor y eso anulaba `absolute inset-0`:
  // el mapa se encogía a su alto por defecto. Por eso el contenedor real va dentro de un envoltorio.
  return (
    <div className="mapa-gl absolute inset-0" role="application" aria-label="Mapa interactivo">
      <div ref={contenedor} className="h-full w-full" />
    </div>
  );
});
