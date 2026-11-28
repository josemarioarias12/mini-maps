import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { Calculos } from '../../hooks/useCalculos';
import { accesibilidadDe, componentes, esConexo, lugaresAislados, recorridos, tramosMinimos } from '../../lib/accesibilidad';
import { T_MAX_ISOCRONA } from '../../lib/enlaces';
import { cruceFisico, esLugar, lugaresVisibles } from '../../lib/lugares';
import { potencia, submatriz } from '../../lib/matrices';
import { reproyectar } from '../../data/real';
import { FUENTE_ELEVACION, META_DATOS, DATOS_REALES } from '../../data/datasetActivo';
import { useApp } from '../../store/useApp';
import { TabEditor } from '../TabEditor';
import { TabMatrices } from '../TabMatrices';
import { TablaMatriz } from '../TablaMatriz';
import { Aviso, Seccion } from '../ui/basicos';
import { Boton } from '../ui/Boton';
import { BuscadorLugar } from './BuscadorLugar';
import { EncabezadoVista } from './EncabezadoVista';

/* ---------- ¿Hasta dónde llego? (isócronas) ---------- */
export function VistaAlcance({ calc }: { calc: Calculos }) {
  const s = useApp();
  const lugares = lugaresVisibles(s.grafo);
  const alcanzables = calc.alcanzables.filter((a) => esLugar(s.grafo.lugares[a.indice])); // las intersecciones no se listan
  return (
    <EncabezadoVista titulo="¿Hasta dónde llego?" subtitulo="Elija un punto de partida y un tiempo: el mapa sombrea todos los lugares a los que se llega en ese tiempo o menos.">
      <BuscadorLugar etiqueta="Punto de partida" valor={s.origen} lugares={lugares} onChange={s.setOrigen} color="verde" />
      <label className="mt-4 block text-sm">
        <span className="flex justify-between">
          <span className="font-medium">Tiempo disponible</span>
          <span className="font-mono text-xs">{s.tMax} min</span>
        </span>
        <input type="range" min={0} max={T_MAX_ISOCRONA} value={s.tMax} onChange={(e) => s.setTMax(Number(e.target.value))} className="w-full accent-amber-500" aria-label="Tiempo disponible en minutos" />
      </label>
      {!s.origen || calc.oi < 0 ? (
        <Aviso tipo="info">Elija un punto de partida para ver la zona de alcance.</Aviso>
      ) : (
        <Seccion titulo={`Con ${s.tMax} min llega a ${alcanzables.length} de ${lugares.length} lugares`}>
          <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-800">
            {alcanzables.map((a) => (
              <li key={a.indice} className="flex justify-between px-3 py-2">
                <span>{s.grafo.lugares[a.indice].nombre.split(' – ')[0]}</span>
                <span className="font-mono text-xs">{a.tiempo === 0 ? 'aquí' : `${a.tiempo.toFixed(0)} min`}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">Tiempos sin tráfico. La zona sombreada es una aproximación visual de los lugares alcanzables.</p>
        </Seccion>
      )}
    </EncabezadoVista>
  );
}

/* ---------- ¿De cuántas formas llego? (potencias y accesibilidad) ---------- */
const MAX_TRAMOS = 50; // en la red vial, entre dos lugares hay de 2 a ~40 calles (la ruta con menos tramos)
export function VistaCaminos({ calc }: { calc: Calculos }) {
  const s = useApp();
  const { modelo, oi, di } = calc;
  const R = useMemo(() => accesibilidadDe(s.grafo), [s.grafo]); // R = I + M + … + Mⁿ⁻¹ solo se calcula en esta vista
  // Las tablas muestran solo las filas y columnas de los lugares (la red completa también tiene intersecciones).
  const indicesLugar = s.grafo.lugares.flatMap((l, i) => (esLugar(l) ? [i] : []));
  const et = indicesLugar.map((i) => s.grafo.lugares[i].id);
  const Mk = useMemo(() => potencia(modelo.M, s.k), [modelo.M, s.k]);
  const par = oi >= 0 && di >= 0;
  const lista = par && s.k <= 3 ? recorridos(modelo.M, oi, di, s.k) : [];
  const minimo = par ? tramosMinimos(modelo.M, oi, di) : null;
  const resaltar: [number, number] | null = par ? [indicesLugar.indexOf(oi), indicesLugar.indexOf(di)] : null;
  const n = s.grafo.lugares.length;
  const notaTabla = indicesLugar.length < n ? ` (filas y columnas de los lugares; la matriz completa es ${n} × ${n})` : '';
  const conexo = esConexo(R);
  const aislados = lugaresAislados(modelo.M).filter((i) => esLugar(s.grafo.lugares[i]));
  const nombre = (i: number) => s.grafo.lugares[i].nombre.split(' – ')[0];
  return (
    <EncabezadoVista titulo="¿De cuántas formas llego?" subtitulo="Cuenta los recorridos que tienen exactamente el número de tramos que usted elija (un tramo = una calle entre dos vértices vecinos: lugares o intersecciones).">
      <div className="space-y-2">
        <BuscadorLugar etiqueta="Desde" valor={s.origen} lugares={lugaresVisibles(s.grafo)} onChange={s.setOrigen} color="verde" />
        <BuscadorLugar etiqueta="Hasta" valor={s.destino} lugares={lugaresVisibles(s.grafo)} onChange={s.setDestino} color="rojo" />
      </div>
      <label className="mt-4 block text-sm">
        <span className="flex justify-between">
          <span className="font-medium">Número de tramos</span>
          <span className="font-mono text-xs">{s.k}</span>
        </span>
        <input type="range" min={1} max={MAX_TRAMOS} value={s.k} onChange={(e) => s.setK(Number(e.target.value))} className="w-full accent-blue-600" aria-label="Número de tramos" />
      </label>
      {minimo !== null && minimo > 0 && (
        <p className="mb-2 text-xs text-slate-500">El recorrido con menos tramos usa {minimo}: con menos tramos no hay ninguna forma de llegar.</p>
      )}
      {par ? (
        <Aviso tipo="info">
          Hay <strong>{Mk[oi][di]}</strong> {Mk[oi][di] === 1 ? 'forma' : 'formas'} de ir de {nombre(oi)} a {nombre(di)} en exactamente {s.k} {s.k === 1 ? 'tramo' : 'tramos'}.
        </Aviso>
      ) : (
        <Aviso tipo="info">Elija «Desde» y «Hasta» para contar los recorridos.</Aviso>
      )}
      {lista.length > 0 && (
        <ul className="mb-3 max-h-44 overflow-y-auto rounded-xl border border-slate-200 p-2 text-xs dark:border-slate-800">
          {lista.map((c) => (
            <li key={c.join('-')} className="py-0.5">{c.map(nombre).join(' → ')}</li>
          ))}
        </ul>
      )}
      {par && s.k > 3 && <p className="mb-3 text-xs text-slate-500">Los recorridos solo se listan hasta 3 tramos.</p>}

      <Seccion titulo="¿Se puede llegar de cualquier lugar a cualquier otro?">
        {conexo ? (
          <Aviso tipo="ok">Sí: el mapa está completamente conectado.</Aviso>
        ) : (
          <Aviso tipo="error">
            No: hay {componentes(R).length} zonas separadas.
            {aislados.length > 0 && <> Lugares aislados: {aislados.map(nombre).join(', ')}.</>}
          </Aviso>
        )}
      </Seccion>
      <details className="rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
        <summary className="cursor-pointer font-medium">Ver el detalle matemático</summary>
        <p className="mb-2 mt-2 text-xs text-slate-600 dark:text-slate-300">
          La entrada (i, j) de M<sup>k</sup> cuenta los recorridos de exactamente k tramos de i a j (con calles reales, respetando las de una sola vía). La accesibilidad es R = I + M + M² + … + Mⁿ⁻¹: el grafo es conexo si todas sus entradas son positivas, es decir, si desde cada vértice se llega a todos los demás.
        </p>
        <TablaMatriz titulo={`M^${s.k}${notaTabla}`} etiquetas={et} datos={submatriz(Mk, indicesLugar)} resaltar={resaltar} />
        <TablaMatriz titulo={`R (accesibilidad)${notaTabla}`} etiquetas={et} datos={submatriz(R, indicesLugar)} />
      </details>
    </EncabezadoVista>
  );
}

/* ---------- Modo avanzado: fórmula, Dijkstra y matrices ---------- */
export function VistaAvanzada({ calc }: { calc: Calculos }) {
  const s = useApp();
  const ruta = calc.rutas?.[s.alternativa];
  const lugares = s.grafo.lugares;
  const n = lugares.length;
  // En la red vial hay decenas de vértices: se muestran los de la ruta y las iteraciones hasta fijar el destino.
  const columnas = ruta?.ruta ?? lugares.flatMap((l, i) => (esLugar(l) ? [i] : [])); // sin ruta: los lugares
  const todos = ruta?.pasos ?? [];
  const fin = todos.findIndex((p) => p.visitado === calc.di);
  const hastaDestino = fin >= 0 ? todos.slice(0, fin + 1) : todos;
  const parcial = columnas.length < n;
  // Con muchos vértices, las filas son las iteraciones que fijan un vértice de la ruta (el «it.» muestra los saltos).
  const enRuta = new Set(columnas);
  const pasos = parcial ? hastaDestino.filter((p) => enRuta.has(p.visitado)) : hastaDestino;
  return (
    <EncabezadoVista titulo="Modo avanzado: el álgebra detrás de la ruta" subtitulo="Estas son las matrices y los pasos del algoritmo con los valores reales del mapa.">
      <Seccion titulo="Pasos de Dijkstra sobre la matriz de costos C">
        {pasos.length === 0 ? (
          <Aviso tipo="info">Elija origen y destino para ver los pasos.</Aviso>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="border-collapse font-mono text-[10px]">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800">
                  <th className="px-1.5 py-1">it.</th>
                  <th className="px-1.5 py-1">visita</th>
                  {columnas.map((j) => <th key={lugares[j].id} className="px-1.5 py-1">{lugares[j].id}</th>)}
                </tr>
              </thead>
              <tbody>
                {pasos.map((p) => (
                  <tr key={p.iteracion} className="border-t border-slate-200 dark:border-slate-800">
                    <td className="px-1.5 py-1 text-center">{p.iteracion}</td>
                    <td className="px-1.5 py-1 text-center font-bold">{lugares[p.visitado].id}</td>
                    {columnas.map((j) => (
                      <td key={lugares[j].id} className={`px-1.5 py-1 text-center ${p.actualizados.includes(j) ? 'bg-amber-200 font-bold text-slate-900' : ''}`}>
                        {Number.isFinite(p.dist[j]) ? p.dist[j].toFixed(2) : '∞'}
                        <div className="text-slate-400">{p.pred[j] === null ? '' : `←${lugares[p.pred[j] as number].id}`}</div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-1 text-xs text-slate-500">
          Cada celda: costo acumulado y predecesor. En amarillo, lo que mejoró en esa iteración.
          {parcial &&
            ` Columnas: los ${columnas.length} vértices de la ruta; filas: las iteraciones en que se fija cada uno (de ${hastaDestino.length} iteraciones hasta fijar el destino), de la red completa (${n} × ${n}).`}
        </p>
      </Seccion>
      <TabMatrices grafo={s.grafo} modelo={calc.modelo} pesos={calc.pesos} indices={columnas} />
    </EncabezadoVista>
  );
}

/* ---------- Editor del grafo ---------- */
export function VistaEditor() {
  const s = useApp();
  return (
    <EncabezadoVista titulo="Editar el mapa" subtitulo="Agregue o quite lugares y calles, o cambie sus distancias, tiempos y esfuerzo. Todo se puede deshacer.">
      <div className="mb-3 flex gap-2">
        <Boton tamano="sm" disabled={s.historial.length === 0} onClick={s.deshacer}>↶ Deshacer</Boton>
        <Boton tamano="sm" onClick={() => { s.restablecer(); s.mostrarToast('Se restablecieron los datos de ejemplo'); }}>↺ Restablecer todo</Boton>
      </div>
      <TabEditor
        grafo={s.grafo}
        setGrafo={(g) => {
          const eliminado = g.lugares.length < s.grafo.lugares.length || g.calles.length < s.grafo.calles.length;
          s.editarGrafo(reproyectar(g));
          if (eliminado) s.mostrarToast('Elemento eliminado', { texto: 'Deshacer', fn: s.deshacer });
        }}
        onRestablecer={() => { s.restablecer(); s.mostrarToast('Se restablecieron los datos de ejemplo'); }}
      />
    </EncabezadoVista>
  );
}

/* ---------- Sobre los datos ---------- */
export function VistaDatos() {
  const s = useApp();
  const lugares = lugaresVisibles(s.grafo);
  const vertices = s.grafo.lugares.filter((l) => !esLugar(l));
  const idsLugar = new Set(lugares.map((l) => l.id));
  // Cruces físicos: sin contar las copias (I018~2) ni el acceso de cada lugar en la calle (SAB~1).
  const intersecciones = new Set(vertices.map((l) => cruceFisico(l.id)).filter((id) => !idsLugar.has(id))).size;
  const copiados = new Set(vertices.filter((l) => cruceFisico(l.id) !== l.id).map((l) => cruceFisico(l.id))).size;
  return (
    <EncabezadoVista titulo="Sobre los datos" subtitulo="Qué es real y qué es una estimación en este mapa.">
      {DATOS_REALES ? (
        <Aviso tipo="ok">Se usan calles reales de OpenStreetMap{META_DATOS ? ` (generado el ${META_DATOS.generado.slice(0, 10)})` : ''}.</Aviso>
      ) : (
        <Aviso tipo="info">Se usan datos <strong>ilustrativos</strong>. Con <code>npm run datos</code> se generan los reales.</Aviso>
      )}
      <ul className="mb-4 list-disc space-y-1.5 pl-5 text-sm">
        <li><strong>Distancia y trazado:</strong> reales (OpenStreetMap, OSRM).</li>
        <li><strong>Tiempo:</strong> sin tráfico en tiempo real.</li>
        <li><strong>Esfuerzo:</strong> estimación propia a partir de pendiente ({FUENTE_ELEVACION}), curvas y congestión asignada a mano.</li>
        <li><strong>Cálculo de rutas:</strong> lo hace este programa con matrices y el algoritmo de Dijkstra; ninguna API calcula la ruta.</li>
      </ul>
      {intersecciones > 0 && (
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">
          La red vial tiene {lugares.length} lugares, {intersecciones} intersecciones y {s.grafo.calles.length} calles (tramos entre vértices);{' '}
          {s.grafo.calles.filter((c) => c.unaVia).length} son de una sola vía (calles de un sentido, calzadas de una vía dividida o tramos que llegan a un
          cruce con giros prohibidos), así que con calles reales M no es simétrica (en los ejemplos del documento sí lo es). Cada lugar se une a la calle
          por su acceso, y las rutas empiezan o terminan en un lugar pero no lo atraviesan.
          {copiados > 0 &&
            ` ${copiados} ${copiados === 1 ? 'cruce con giros prohibidos se representa' : 'cruces con giros prohibidos se representan'} con más de un vértice en el mismo punto (p. ej. I018 e I018~2): cada copia solo deja seguir por las calles permitidas.`}
        </p>
      )}
      <Seccion titulo={`Lugares (${lugares.length})`}>
        <ul className="grid grid-cols-1 gap-1 text-sm">
          {lugares.map((l) => (
            <li key={l.id} className="flex items-center justify-between rounded-lg px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800">
              <span>{l.nombre.split(' – ')[0]}</span>
              <span className="flex gap-1">
                <button className="rounded-md bg-green-600 px-2 py-0.5 text-xs font-semibold text-white" onClick={() => { s.setOrigen(l.id); s.setVista('ruta'); }}>Origen</button>
                <button className="rounded-md bg-red-600 px-2 py-0.5 text-xs font-semibold text-white" onClick={() => { s.setDestino(l.id); s.setVista('ruta'); }}>Destino</button>
              </span>
            </li>
          ))}
        </ul>
      </Seccion>
      <p className="text-xs text-slate-500">© OpenStreetMap contributors · © CARTO · {FUENTE_ELEVACION}. <Link to="/guia" className="underline">Ver la guía de uso</Link></p>
    </EncabezadoVista>
  );
}
