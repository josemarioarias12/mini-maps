const ABIERTA = 'maplibregl-compact-show';

/**
 * Deja la atribución compacta de MapLibre cerrada (solo la «i») hasta que la persona la abra.
 * MapLibre la abre sola al cargar los datos del mapa y la cierra recién con el primer arrastre; aquí se
 * cierra cada vez que se abre sola, hasta el primer toque de la «i». Devuelve la función que deja de vigilarla.
 */
export function atribucionCerrada(el: HTMLElement): () => void {
  const cerrar = () => {
    if (el.classList.contains(ABIERTA)) el.classList.remove(ABIERTA);
  };
  cerrar();
  const vigilante = new MutationObserver(cerrar);
  vigilante.observe(el, { attributes: true, attributeFilter: ['class'] });
  const soltar = () => vigilante.disconnect();
  // Al tocar la «i» manda la persona: se deja de vigilar. En fase de CAPTURA del contenedor, para que corra antes
  // que el manejador de MapLibre sobre la «i»: con un clic real el navegador ejecuta las microtareas entre
  // manejadores y, si no, el vigilante alcanzaba a cerrar lo que MapLibre acababa de abrir (había que tocar dos veces).
  el.addEventListener('click', soltar, { once: true, capture: true });
  return soltar;
}
