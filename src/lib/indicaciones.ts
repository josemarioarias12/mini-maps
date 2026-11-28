import { calleEntre } from './calles';
import { esLugar } from './lugares';
import type { Calle, Grafo } from './tipos';

export interface Indicacion {
  texto: string;
  detalle?: string;
}

/** Tramo de la ruta por una misma vía (o varias, si se le sumaron conectores cortos). */
interface Tramo {
  d: number;
  t: number;
  porVia: Map<string, number>; // km por vía
}

/** Los tramos más cortos que esto (rampas, una cuadra) se suman a la vía principal siguiente o anterior. */
const CORTO_KM = 0.5;

const numero = (x: number): number => Number(x.toFixed(1));
const via = (t: Tramo): string => [...t.porVia].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
const medida = (t: Tramo): string => `${numero(t.d)} km · ${numero(t.t)} min`;

function sumar(a: Tramo, b: Tramo): Tramo {
  const porVia = new Map(a.porVia);
  b.porVia.forEach((km, nombre) => porVia.set(nombre, (porVia.get(nombre) ?? 0) + km));
  return { d: a.d + b.d, t: a.t + b.t, porVia };
}

/** Une los tramos cortos con el siguiente (o con el anterior si es el último antes de llegar a un lugar). */
function unirCortos(tramos: Tramo[]): Tramo[] {
  const salida: Tramo[] = [];
  let acarreo = null as Tramo | null; // «as»: sin él TypeScript lo estrecha a null dentro del ciclo
  tramos.forEach((t, i) => {
    const junto: Tramo = acarreo ? sumar(acarreo, t) : t;
    const esUltimo = i === tramos.length - 1;
    acarreo = null;
    if (junto.d < CORTO_KM && !esUltimo) acarreo = junto;
    else if (junto.d < CORTO_KM && salida.length) salida[salida.length - 1] = sumar(salida[salida.length - 1], junto);
    else salida.push(junto);
  });
  return salida;
}

/**
 * Indicaciones paso a paso de una ruta (índices de vértices), al estilo de una app de mapas.
 * Entre dos lugares, las calles seguidas de una misma vía se agrupan («Siga por Ruta 27»), los conectores
 * cortos se suman a la vía principal y las intersecciones no se nombran.
 */
export function indicaciones(g: Grafo, ruta: number[]): Indicacion[] {
  if (ruta.length < 2) return [];
  const vertice = (k: number) => g.lugares[ruta[k]];
  const nombre = (k: number): string => vertice(k).nombre.split(' – ')[0];
  const calle = (k: number): Calle | undefined => calleEntre(g, vertice(k).id, vertice(k + 1).id);

  const pasos: Indicacion[] = [{ texto: `Salga de ${nombre(0)}` }];
  let etapa: Tramo[] = []; // tramos desde el último lugar
  for (let k = 0; k < ruta.length - 1; k++) {
    const c = calle(k);
    const nuevo: Tramo = { d: c?.d ?? 0, t: c?.t ?? 0, porVia: new Map([[c?.corredor ?? '', c?.d ?? 0]]) };
    const previo = etapa[etapa.length - 1];
    etapa = previo && via(previo) === (c?.corredor ?? '') ? [...etapa.slice(0, -1), sumar(previo, nuevo)] : [...etapa, nuevo];
    if (!esLugar(vertice(k + 1))) continue;
    const tramos = unirCortos(etapa);
    tramos.slice(0, -1).forEach((t) => pasos.push({ texto: `Siga por ${via(t) || 'calles locales'}`, detalle: medida(t) }));
    const ultimo = tramos[tramos.length - 1];
    const detalle = c ? [medida(ultimo), ...(via(ultimo) ? [`por ${via(ultimo)}`] : [])].join(' · ') : undefined;
    pasos.push({ texto: `Continúe hacia ${nombre(k + 1)}`, detalle });
    etapa = [];
  }
  pasos.push({ texto: `Llegó a ${nombre(ruta.length - 1)}` });
  return pasos;
}
