import { describe, expect, it } from 'vitest';
import css from '../styles.css?raw';

/** Reglas simples «selector { declaraciones }» (también las que están dentro de @media). */
const reglas = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, cuerpo]) => ({ selector: selector.trim(), cuerpo }));

/** ¿El selector apunta al elemento del marcador (.mk o .mk-coche), no a un hijo como .mk-etiqueta? */
const esElementoMarcador = (selector: string): boolean =>
  selector.split(',').some((s) => {
    const compuestos = s.trim().split(/\s+|>|\+|~/).filter(Boolean);
    return /\.mk(-coche)?(?![\w-])/.test(compuestos[compuestos.length - 1] ?? '');
  });

describe('Estilos de los marcadores del mapa', () => {
  it('no usan transform/scale/translate/rotate: MapLibre posiciona el marcador con su propio transform', () => {
    const delMarcador = reglas.filter((r) => esElementoMarcador(r.selector));
    expect(delMarcador.length).toBeGreaterThan(0); // la hoja de estilos se leyó de verdad
    const prohibidas = delMarcador
      .filter((r) => /(^|;)\s*(transform|scale|translate|rotate)\s*:/.test(r.cuerpo))
      .map((r) => r.selector);
    expect(prohibidas).toEqual([]);
  });
});
