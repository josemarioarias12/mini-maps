// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { atribucionCerrada } from '../components/mapa/atribucion';

/**
 * Atribución compacta como la arma MapLibre 4: <details> con un <summary> (la «i») y el texto. MapLibre la
 * ABRE sola al cargar (clase maplibregl-compact-show) y al tocar la «i» alterna esa clase.
 */
function atribucionDeMapLibre() {
  const el = document.createElement('details');
  el.className = 'maplibregl-ctrl maplibregl-ctrl-attrib';
  const boton = document.createElement('summary');
  boton.className = 'maplibregl-ctrl-attrib-button';
  boton.addEventListener('click', () => el.classList.toggle('maplibregl-compact-show')); // _toggleAttribution
  el.append(boton);
  document.body.append(el);
  const abrirSola = () => el.classList.add('maplibregl-compact', 'maplibregl-compact-show'); // _updateCompact
  return { el, boton, abrirSola };
}

const esperarMutaciones = () => new Promise((r) => setTimeout(r, 0));

describe('Atribución del mapa', () => {
  it('empieza cerrada aunque MapLibre la abra sola al cargar los datos', async () => {
    const { el, abrirSola } = atribucionDeMapLibre();
    atribucionCerrada(el);
    abrirSola();
    await esperarMutaciones();
    expect(el.classList.contains('maplibregl-compact')).toBe(true);
    expect(el.classList.contains('maplibregl-compact-show')).toBe(false);
  });

  it('al tocar la «i» se abre y se vuelve a cerrar con normalidad', async () => {
    const { el, boton, abrirSola } = atribucionDeMapLibre();
    atribucionCerrada(el);
    abrirSola();
    await esperarMutaciones();
    boton.click();
    await esperarMutaciones();
    expect(el.classList.contains('maplibregl-compact-show')).toBe(true);
    boton.click();
    await esperarMutaciones();
    expect(el.classList.contains('maplibregl-compact-show')).toBe(false);
  });
});
