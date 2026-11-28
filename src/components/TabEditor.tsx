import { useState } from 'react';
import type { Calle, Grafo } from '../lib/tipos';
import { Aviso, Seccion, clBoton, clBotonPrimario, clInput } from './ui/basicos';
import { tieneCoordenadas } from '../lib/geo';
import { esLugar, lugaresVisibles } from '../lib/lugares';
import { CampoNumero } from './ui/CampoNumero';
import { calleEntre } from '../lib/calles';

interface Props {
  grafo: Grafo;
  setGrafo: (g: Grafo) => void;
  onRestablecer: () => void;
}

/** Genera una sigla única de 3 letras a partir del nombre. */
function siglaUnica(nombre: string, existentes: string[]): string {
  const base = (nombre.normalize('NFD').replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 3) || 'LUG').padEnd(3, 'X');
  let s = base;
  let n = 2;
  while (existentes.includes(s)) s = `${base.slice(0, 2)}${n++}`;
  return s;
}

/**
 * Quita las intersecciones que ya no sirven para pasar: sin calle por la que llegar, sin calle por la que salir
 * (respetando las de una vía) o con un solo vecino. Repite hasta que no quede ninguna.
 */
function sinCrucesColgando(g: Grafo): Grafo {
  const llegan = new Map<string, Set<string>>();
  const salen = new Map<string, Set<string>>();
  const unir = (de: string, a: string) => {
    salen.set(de, (salen.get(de) ?? new Set()).add(a));
    llegan.set(a, (llegan.get(a) ?? new Set()).add(de));
  };
  g.calles.forEach((c) => {
    unir(c.a, c.b);
    if (!c.unaVia) unir(c.b, c.a);
  });
  const colgado = (id: string): boolean => {
    const [entrada, salida] = [llegan.get(id) ?? new Set<string>(), salen.get(id) ?? new Set<string>()];
    return !entrada.size || !salida.size || new Set([...entrada, ...salida]).size < 2;
  };
  const colgando = new Set(g.lugares.filter((l) => !esLugar(l) && colgado(l.id)).map((l) => l.id));
  if (colgando.size === 0) return g;
  return sinCrucesColgando({ lugares: g.lugares.filter((l) => !colgando.has(l.id)), calles: g.calles.filter((c) => !colgando.has(c.a) && !colgando.has(c.b)) });
}

export function TabEditor({ grafo, setGrafo, onRestablecer }: Props) {
  const [nombre, setNombre] = useState('');
  const geo = tieneCoordenadas(grafo);
  const [x, setX] = useState(500);
  const [y, setY] = useState(300);
  const [lat, setLat] = useState(() => grafo.lugares[0]?.lat ?? 9.93);
  const [lng, setLng] = useState(() => grafo.lugares[0]?.lng ?? -84.08);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [nueva, setNueva] = useState({ d: 5, t: 10, e: 3 });
  const [unaVia, setUnaVia] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const agregarLugar = () => {
    if (!nombre.trim()) return setError('Escriba un nombre para el lugar.');
    const id = siglaUnica(nombre, grafo.lugares.map((l) => l.id));
    setGrafo({ ...grafo, lugares: [...grafo.lugares, geo ? { id, nombre: nombre.trim(), x, y, lat, lng } : { id, nombre: nombre.trim(), x, y }] });
    setNombre('');
    setError(null);
  };

  const eliminarLugar = (id: string) => setGrafo(sinCrucesColgando({ lugares: grafo.lugares.filter((l) => l.id !== id), calles: grafo.calles.filter((c) => c.a !== id && c.b !== id) }));

  const agregarCalle = () => {
    if (!a || !b) return setError('Elija los dos lugares que conecta la calle.');
    if (a === b) return setError('Una calle debe conectar dos lugares distintos.');
    // Cada sentido admite una sola calle: una de una vía solo choca con otra que ya permita ir de Lugar 1 a Lugar 2.
    if (calleEntre(grafo, a, b) || (!unaVia && calleEntre(grafo, b, a))) return setError('Esa calle ya existe: edite sus valores abajo.');
    setGrafo({ ...grafo, calles: [...grafo.calles, { a, b, ...nueva, ...(unaVia ? { unaVia: true } : {}) }] });
    setError(null);
  };

  const editarCalle = (i: number, campo: 'd' | 't' | 'e', valor: number) =>
    setGrafo({ ...grafo, calles: grafo.calles.map((c, k): Calle => (k === i ? { ...c, [campo]: valor } : c)) });

  const eliminarCalle = (i: number) => setGrafo({ ...grafo, calles: grafo.calles.filter((_, k) => k !== i) });
  const nom = (id: string) => grafo.lugares.find((l) => l.id === id)?.id ?? id;
  const lugares = lugaresVisibles(grafo);
  const intersecciones = grafo.lugares.filter((l) => !esLugar(l));

  return (
    <div>
      {error && <Aviso tipo="error">{error}</Aviso>}
      <Seccion titulo="Agregar lugar">
        <div className="grid grid-cols-3 gap-2">
          <label className="col-span-3 text-xs">Nombre
            <input className={clInput} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Museo Nacional" />
          </label>
          {geo ? (
            <>
              <label className="text-xs">Latitud
                <CampoNumero className={clInput} min={9} max={11} valor={lat} onConfirmar={setLat} />
              </label>
              <label className="text-xs">Longitud
                <CampoNumero className={clInput} min={-86} max={-83} valor={lng} onConfirmar={setLng} />
              </label>
            </>
          ) : (
            <>
              <label className="text-xs">X (0-1000)
                <CampoNumero className={clInput} min={0} max={1000} valor={x} onConfirmar={setX} />
              </label>
              <label className="text-xs">Y (0-620)
                <CampoNumero className={clInput} min={0} max={620} valor={y} onConfirmar={setY} />
              </label>
            </>
          )}
          <div className="flex items-end"><button className={clBotonPrimario} onClick={agregarLugar}>Agregar</button></div>
        </div>
      </Seccion>

      <Seccion titulo="Agregar calle">
        <div className="grid grid-cols-2 gap-2">
          {[['Lugar 1', a, setA], ['Lugar 2', b, setB]].map(([et, val, set]) => (
            <label key={et as string} className="text-xs">{et as string}
              <select className={clInput} value={val as string} onChange={(e) => (set as (v: string) => void)(e.target.value)}>
                <option value="">— elegir —</option>
                {lugares.map((l) => <option key={l.id} value={l.id}>{l.nombre}</option>)}
                {intersecciones.length > 0 && (
                  <optgroup label="Intersecciones de la red">
                    {intersecciones.map((l) => <option key={l.id} value={l.id}>{`${l.id} · ${l.nombre}`}</option>)}
                  </optgroup>
                )}
              </select>
            </label>
          ))}
          <label className="text-xs">Distancia (km)
            <CampoNumero className={clInput} min={0.001} max={999} valor={nueva.d} onConfirmar={(d) => setNueva({ ...nueva, d })} />
          </label>
          <label className="text-xs">Tiempo (min)
            <CampoNumero className={clInput} min={0.01} max={999} valor={nueva.t} onConfirmar={(t) => setNueva({ ...nueva, t })} />
          </label>
          <label className="text-xs">Esfuerzo (1-10)
            <CampoNumero className={clInput} min={1} max={10} valor={nueva.e} onConfirmar={(e) => setNueva({ ...nueva, e })} />
          </label>
          <div className="flex items-end"><button className={clBotonPrimario} onClick={agregarCalle}>Agregar calle</button></div>
          <label className="col-span-2 flex items-center gap-2 text-xs">
            <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={unaVia} onChange={(e) => setUnaVia(e.target.checked)} />
            Una sola vía (solo se puede ir de Lugar 1 a Lugar 2)
          </label>
        </div>
      </Seccion>

      <Seccion titulo={`Calles (${grafo.calles.length})`}>
        <div className="space-y-1">
          {grafo.calles.map((c, i) => (
            <div key={`${c.a}-${c.b}`} className="flex items-center gap-1 text-xs">
              <span className="w-16 shrink-0 font-mono" title={c.unaVia ? `Una sola vía: de ${c.a} a ${c.b}` : 'Doble sentido'}>{`${nom(c.a)}${c.unaVia ? '→' : '–'}${nom(c.b)}`}</span>
              {(['d', 't', 'e'] as const).map((campo) => (
                <CampoNumero
                  key={campo}
                  aria-label={`${campo === 'd' ? 'Distancia' : campo === 't' ? 'Tiempo' : 'Esfuerzo'} de ${c.a} a ${c.b}`}
                  className="w-14 rounded border border-slate-300 bg-white px-1 py-0.5 dark:border-slate-700 dark:bg-slate-900"
                  min={campo === 'd' ? 0.001 : campo === 't' ? 0.01 : 1} // en la red vial hay calles de pocos metros y segundos
                  max={campo === 'e' ? 10 : 999}
                  valor={c[campo]}
                  onConfirmar={(n) => editarCalle(i, campo, n)}
                />
              ))}
              <button className="px-1 text-red-600" aria-label={`Eliminar calle ${c.a}-${c.b}`} onClick={() => eliminarCalle(i)}>✕</button>
            </div>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-slate-500">Orden de los campos: km · min · esfuerzo. «A→B»: una sola vía; «A–B»: doble sentido.</p>
      </Seccion>

      <Seccion titulo={`Lugares (${lugares.length})`}>
        <ul className="space-y-1 text-sm">
          {lugares.map((l) => (
            <li key={l.id} className="flex items-center justify-between">
              <span><span className="mr-2 font-mono text-xs text-slate-500">{l.id}</span>{l.nombre}</span>
              <button className="px-1 text-red-600" aria-label={`Eliminar ${l.nombre}`} onClick={() => eliminarLugar(l.id)}>✕</button>
            </li>
          ))}
        </ul>
      </Seccion>
      <button className={clBoton} onClick={onRestablecer}>↺ Restablecer datos de ejemplo</button>
    </div>
  );
}
