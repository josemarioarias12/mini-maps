/**
 * MapLibre falso para pruebas en jsdom (sin WebGL). Imita SOLO los comportamientos reales
 * de maplibre-gl 4.x que importan a MapaGL (ver node_modules/maplibre-gl/src/ui/marker.ts y map.ts):
 *  - Marker agrega las clases `maplibregl-marker` y `maplibregl-marker-anchor-center` al elemento.
 *  - Marker.addTo() reemplaza el aria-label del elemento por «Map marker».
 *  - setStyle() con diff (por defecto) borra las fuentes/capas propias y NO emite 'style.load';
 *    con { diff: false } reconstruye el estilo y emite 'style.load' cuando termina de cargar.
 *  - Justo después de 'style.load' las teselas siguen cargando: isStyleLoaded() es false.
 */
type Manejador = (e?: unknown) => void;
type Punto = { x: number; y: number };
type LngLatLike = [number, number];

class Emisor {
  private manejadores = new globalThis.Map<string, Set<Manejador>>(); // `Map` es la clase falsa de abajo
  on(tipo: string, f: Manejador) {
    if (!this.manejadores.has(tipo)) this.manejadores.set(tipo, new Set());
    this.manejadores.get(tipo)!.add(f);
    return this;
  }
  once(tipo: string, f: Manejador) {
    const una = (e?: unknown) => {
      this.off(tipo, una);
      f(e);
    };
    return this.on(tipo, una);
  }
  off(tipo: string, f: Manejador) {
    this.manejadores.get(tipo)?.delete(f);
    return this;
  }
  fire(tipo: string, e?: unknown) {
    [...(this.manejadores.get(tipo) ?? [])].forEach((f) => f(e));
    return this;
  }
}

export class FuenteFalsa {
  constructor(public data: unknown) {}
  setData(data: unknown) {
    this.data = data;
    return this;
  }
}

export class Map extends Emisor {
  static ultimo: Map | null = null;
  estilo: unknown;
  fuentes = new globalThis.Map<string, FuenteFalsa>();
  capas = new globalThis.Map<string, { id: string }>();
  imagenes = new globalThis.Map<string, unknown>();
  controles: { control: unknown; posicion?: string }[] = [];
  encuadres: unknown[] = [];
  zoom = 10;
  removido = false;
  private estiloCargado = false;
  private teselasCargando = false;
  private recargaPendiente = false;
  private contenedorCanvas = document.createElement('div');
  /** Proyección lineal simple; las pruebas pueden reemplazarla. */
  proyectar: (ll: LngLatLike) => Punto = ([lng, lat]) => ({ x: (lng + 84.3) * 2000, y: (10.1 - lat) * 2000 });

  constructor(opciones: { container: HTMLElement; style: unknown }) {
    super();
    this.estilo = opciones.style;
    opciones.container.appendChild(this.contenedorCanvas);
    Map.ultimo = this;
  }

  // ---- Ayudas para las pruebas ----
  /** Primera carga: estilo + teselas listos. */
  cargar() {
    this.estiloCargado = true;
    this.fire('style.load');
    this.fire('load');
  }
  /** Termina una recarga completa de estilo (solo si hubo setStyle con diff: false). */
  terminarRecargaEstilo() {
    if (!this.recargaPendiente) return;
    this.recargaPendiente = false;
    this.estiloCargado = true;
    this.teselasCargando = true;
    this.fire('style.load');
  }

  // ---- API usada por MapaGL ----
  setStyle(estilo: unknown, opciones?: { diff?: boolean }) {
    this.estilo = estilo;
    this.fuentes.clear();
    this.capas.clear();
    this.imagenes.clear(); // las imágenes agregadas son parte del estilo: se pierden al cambiarlo
    if (opciones?.diff === false) {
      this.estiloCargado = false;
      this.recargaPendiente = true;
    }
    return this;
  }
  isStyleLoaded() {
    return this.estiloCargado && !this.teselasCargando;
  }
  addSource(id: string, spec: { data: unknown }) {
    if (this.fuentes.has(id)) throw new Error(`Ya existe la fuente ${id}`);
    this.fuentes.set(id, new FuenteFalsa(spec.data));
    return this;
  }
  getSource(id: string) {
    return this.fuentes.get(id);
  }
  addLayer(capa: { id: string }) {
    if (this.capas.has(capa.id)) throw new Error(`Ya existe la capa ${capa.id}`);
    this.capas.set(capa.id, capa);
    return this;
  }
  getLayer(id: string) {
    return this.capas.get(id);
  }
  addImage(id: string, imagen: unknown) {
    if (this.imagenes.has(id)) throw new Error(`Ya existe la imagen ${id}`);
    this.imagenes.set(id, imagen);
    return this;
  }
  hasImage(id: string) {
    return this.imagenes.has(id);
  }
  addControl(control: unknown, posicion?: string) {
    this.controles.push({ control, posicion });
    return this;
  }
  removeControl(control: unknown) {
    this.controles = this.controles.filter((c) => c.control !== control);
    return this;
  }
  fitBounds(caja: unknown, opciones?: unknown) {
    this.encuadres.push({ caja, opciones });
    return this;
  }
  flyTo(opciones: unknown) {
    this.encuadres.push(opciones);
    return this;
  }
  project(ll: LngLatLike) {
    return this.proyectar(ll);
  }
  getZoom() {
    return this.zoom;
  }
  getCanvasContainer() {
    return this.contenedorCanvas;
  }
  remove() {
    this.removido = true;
    this.contenedorCanvas.remove();
  }
}

export class Marker {
  private elemento: HTMLElement;
  lngLat: LngLatLike | null = null;
  constructor(opciones?: { element?: HTMLElement }) {
    this.elemento = opciones?.element ?? document.createElement('div');
    this.elemento.classList.add('maplibregl-marker', 'maplibregl-marker-anchor-center');
  }
  setLngLat(ll: LngLatLike) {
    this.lngLat = ll;
    return this;
  }
  addTo(mapa: Map) {
    this.elemento.setAttribute('aria-label', 'Map marker');
    mapa.getCanvasContainer().appendChild(this.elemento);
    return this;
  }
  getElement() {
    return this.elemento;
  }
  remove() {
    this.elemento.remove();
    return this;
  }
}

export class Popup {
  static ultimo: Popup | null = null;
  contenido: HTMLElement | null = null;
  constructor(public opciones?: { focusAfterOpen?: boolean; className?: string }) {
    Popup.ultimo = this;
  }
  setLngLat() {
    return this;
  }
  setDOMContent(el: HTMLElement) {
    this.contenido = el;
    return this;
  }
  addTo(mapa: Map) {
    if (this.contenido) mapa.getCanvasContainer().appendChild(this.contenido);
    return this;
  }
  remove() {
    this.contenido?.remove();
    return this;
  }
}

export class NavigationControl {
  constructor(public opciones?: unknown) {}
}
export class ScaleControl {
  constructor(public opciones?: unknown) {}
}
export class AttributionControl {
  constructor(public opciones?: unknown) {}
}

export default { Map, Marker, Popup, NavigationControl, ScaleControl, AttributionControl };
