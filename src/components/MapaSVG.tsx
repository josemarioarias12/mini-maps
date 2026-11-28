import { esLugar } from '../lib/lugares';
import type { Calle, Grafo } from '../lib/tipos';

interface Props {
  grafo: Grafo;
  origen: string | null;
  destino: string | null;
  ruta: string[] | null; // ids en orden
  isocrona: Map<string, number> | null; // id → tiempo
  etiquetaCalle: (c: Calle) => string;
  onSeleccionar: (id: string) => void;
}

const MAX_CALLES_CON_ETIQUETA = 40; // en la red vial (cientos de calles) solo se rotulan las de la ruta
const DESPLAZAMIENTO_UNA_VIA = 5; // px a la derecha del sentido: dos calles de una vía opuestas no se tapan

const clave = (c: Calle): string => `${c.a}>${c.b}`; // a lo sumo una calle por sentido

interface Punto {
  x: number;
  y: number;
}

/** Extremos de la línea de una calle; las de una vía se corren a la derecha de su sentido (como se circula en CR). */
function extremos(c: Calle, A: Punto, B: Punto): [Punto, Punto] {
  if (!c.unaVia) return [A, B];
  const largo = Math.hypot(B.x - A.x, B.y - A.y) || 1;
  const [nx, ny] = [(-(B.y - A.y) / largo) * DESPLAZAMIENTO_UNA_VIA, ((B.x - A.x) / largo) * DESPLAZAMIENTO_UNA_VIA];
  return [{ x: A.x + nx, y: A.y + ny }, { x: B.x + nx, y: B.y + ny }];
}

/** Trazo A → mitad → B: el vértice del medio lleva la flecha de sentido (marker-mid). */
const puntos = (A: Punto, B: Punto): string => `${A.x},${A.y} ${(A.x + B.x) / 2},${(A.y + B.y) / 2} ${B.x},${B.y}`;

/** Mapa dibujado con SVG propio: calles, ruta animada, isócrona y marcadores. */
export function MapaSVG({ grafo, origen, destino, ruta, isocrona, etiquetaCalle, onSeleccionar }: Props) {
  const pos = new Map(grafo.lugares.map((l) => [l.id, l] as const));
  const pasos = new Set<string>();
  if (ruta) for (let k = 0; k < ruta.length - 1; k++) pasos.add(`${ruta[k]}>${ruta[k + 1]}`);
  // La ruta usa la calle si va de A a B, o de B a A cuando la calle es de doble sentido.
  const enRuta = (c: Calle): boolean => pasos.has(`${c.a}>${c.b}`) || (!c.unaVia && pasos.has(`${c.b}>${c.a}`));

  return (
    <svg viewBox="0 0 1000 620" className="h-full w-full" role="group" aria-label="Mapa de lugares y calles">
      <defs>
        <pattern id="rejilla" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M40 0H0V40" fill="none" stroke="var(--rejilla)" strokeWidth="1" />
        </pattern>
        <marker id="flecha-sentido" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto">
          <path d="M2.5 1.5 L7.5 5 L2.5 8.5" fill="none" stroke="var(--texto-mapa)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>
      <rect width="1000" height="620" fill="var(--mapa-bg)" />
      <rect width="1000" height="620" fill="url(#rejilla)" />

      {/* Zona sombreada de la isócrona */}
      {isocrona &&
        grafo.lugares
          .filter((l) => isocrona.has(l.id))
          .map((l) => <circle key={`iso-${l.id}`} cx={l.x} cy={l.y} r={95} fill="var(--iso)" fillOpacity={0.16} />)}

      {/* Calles */}
      {grafo.calles.map((c) => {
        const [centroA, centroB] = [pos.get(c.a), pos.get(c.b)];
        if (!centroA || !centroB) return null;
        const [A, B] = extremos(c, centroA, centroB);
        const isoCalle = isocrona?.has(c.a) && isocrona.has(c.b);
        return (
          <g key={clave(c)}>
            <polyline
              points={puntos(A, B)}
              fill="none"
              stroke={isoCalle ? 'var(--iso)' : 'var(--arista)'}
              strokeWidth={isoCalle ? 4 : 3}
              strokeLinecap="round"
              markerMid={c.unaVia ? 'url(#flecha-sentido)' : undefined}
            />
            {enRuta(c) && <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke="#2563eb" strokeWidth={7} strokeLinecap="round" className="ruta-animada" />}
          </g>
        );
      })}

      {/* Etiquetas de peso (encima de las calles) */}
      {grafo.calles.map((c) => {
        const [centroA, centroB] = [pos.get(c.a), pos.get(c.b)];
        if (!centroA || !centroB || (grafo.calles.length > MAX_CALLES_CON_ETIQUETA && !enRuta(c))) return null;
        const [A, B] = extremos(c, centroA, centroB);
        return (
          <text
            key={`et-${clave(c)}`}
            x={(A.x + B.x) / 2}
            y={(A.y + B.y) / 2 + 4}
            textAnchor="middle"
            fontSize={12}
            fontWeight={600}
            fill="var(--texto-mapa)"
            stroke="var(--mapa-bg)"
            strokeWidth={4}
            paintOrder="stroke"
          >
            {etiquetaCalle(c)}
          </text>
        );
      })}

      {/* Intersecciones: puntos de la red, sin nombre ni botón */}
      {grafo.lugares
        .filter((l) => !esLugar(l))
        .map((l) => <circle key={l.id} cx={l.x} cy={l.y} r={3} fill="var(--arista)" aria-hidden />)}

      {/* Lugares */}
      {grafo.lugares.filter(esLugar).map((l) => {
        const esOrigen = l.id === origen;
        const esDestino = l.id === destino;
        const alcanzable = isocrona?.has(l.id) ?? false;
        const rol = esOrigen ? ', origen' : esDestino ? ', destino' : '';
        return (
          <g
            key={l.id}
            className="nodo cursor-pointer"
            tabIndex={0}
            role="button"
            aria-label={`${l.nombre}${rol}`}
            onClick={() => onSeleccionar(l.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSeleccionar(l.id);
              }
            }}
          >
            <circle className="anillo" cx={l.x} cy={l.y} r={26} fill="none" stroke="#3b82f6" strokeWidth={3} />
            {esDestino ? (
              <rect className="cuerpo" x={l.x - 16} y={l.y - 16} width={32} height={32} rx={8} fill="#dc2626" stroke="#fff" strokeWidth={3} />
            ) : (
              <circle
                className="cuerpo"
                cx={l.x}
                cy={l.y}
                r={esOrigen ? 18 : 13}
                fill={esOrigen ? '#16a34a' : alcanzable ? '#f59e0b' : 'var(--nodo)'}
                stroke="#fff"
                strokeWidth={3}
              />
            )}
            {(esOrigen || esDestino) && (
              <text x={l.x} y={l.y + 5} textAnchor="middle" fontSize={14} fontWeight={700} fill="#fff" pointerEvents="none">
                {esOrigen ? 'O' : 'D'}
              </text>
            )}
            <text
              x={l.x}
              y={l.y + 38}
              textAnchor="middle"
              fontSize={14}
              fontWeight={600}
              fill="var(--texto-mapa)"
              stroke="var(--mapa-bg)"
              strokeWidth={4}
              paintOrder="stroke"
              pointerEvents="none"
            >
              {l.nombre}
              {isocrona?.has(l.id) ? ` · ${Math.round((isocrona.get(l.id) ?? 0) * 10) / 10} min` : ''}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
