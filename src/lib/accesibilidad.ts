import { matrizAdyacencia } from './matrices';
import type { Grafo, Matriz } from './tipos';

/**
 * R = I + M + M² + ... + M^(n-1). r_ij > 0 ⇔ existe algún recorrido de i a j.
 * Se calcula M^k = M·M^(k-1) recorriendo solo las entradas no nulas de cada fila de M (la red vial tiene pocas calles
 * por vértice) y sobre dos matrices que se reutilizan: con cientos de vértices son cientos de productos.
 */
export function accesibilidad(M: Matriz): Matriz {
  const n = M.length;
  const noNulas = M.map((fila) => fila.flatMap((m, k) => (m !== 0 ? [[k, m] as const] : [])));
  const unoEn = (i: number) => {
    const fila = new Float64Array(n);
    fila[i] = 1;
    return fila;
  };
  const R = Array.from({ length: n }, (_, i) => unoEn(i)); // I
  let P = Array.from({ length: n }, (_, i) => unoEn(i)); // M^0
  let Q = Array.from({ length: n }, () => new Float64Array(n));
  for (let paso = 1; paso <= n - 1; paso++) {
    for (let i = 0; i < n; i++) {
      const fila = Q[i];
      fila.fill(0);
      for (const [k, m] of noNulas[i]) {
        const Pk = P[k];
        for (let j = 0; j < n; j++) fila[j] += m * Pk[j];
      }
      const Ri = R[i];
      for (let j = 0; j < n; j++) Ri[j] += fila[j];
    }
    [P, Q] = [Q, P]; // P = M^paso
  }
  return R.map((fila) => Array.from(fila));
}

const yaCalculadas = new WeakMap<Grafo, Matriz>();

/** R del grafo: se calcula la primera vez que se pide y se reutiliza mientras el grafo sea el mismo objeto. */
export function accesibilidadDe(g: Grafo): Matriz {
  const guardada = yaCalculadas.get(g);
  if (guardada) return guardada;
  const R = accesibilidad(matrizAdyacencia(g));
  yaCalculadas.set(g, R);
  return R;
}

/** El grafo es conexo si todas las entradas de R son positivas (con calles de una vía: desde cada vértice se llega a todos). */
export function esConexo(R: Matriz): boolean {
  return R.every((fila) => fila.every((v) => v > 0));
}

/** Lugares sin ninguna calle que salga o llegue (fila y columna de M en cero). */
export function lugaresAislados(M: Matriz): number[] {
  return M.map((fila, i) => ({ i, grado: fila.reduce((s, v) => s + v, 0) + M.reduce((s, f) => s + f[i], 0) }))
    .filter((x) => x.grado === 0)
    .map((x) => x.i);
}

/** Zonas a partir de R: grupos de lugares mutuamente accesibles (de i se llega a j y de j a i). */
export function componentes(R: Matriz): number[][] {
  const visto = new Set<number>();
  const grupos: number[][] = [];
  R.forEach((fila, i) => {
    if (visto.has(i)) return;
    const grupo = fila.map((v, j) => (v > 0 && R[j][i] > 0 ? j : -1)).filter((j) => j >= 0);
    grupo.forEach((j) => visto.add(j));
    grupos.push(grupo);
  });
  return grupos;
}

/** Menor k con (M^k)ij > 0: cuántos tramos tiene el recorrido con menos tramos de i a j (búsqueda en anchura). */
export function tramosMinimos(M: Matriz, i: number, j: number): number | null {
  const tramos = new Map([[i, 0]]);
  const cola = [i];
  while (cola.length) {
    const u = cola.shift() as number;
    if (u === j) return tramos.get(u) as number;
    M[u].forEach((v, w) => {
      if (v > 0 && !tramos.has(w)) {
        tramos.set(w, (tramos.get(u) as number) + 1);
        cola.push(w);
      }
    });
  }
  return null;
}

/** Lista todos los recorridos de EXACTAMENTE k tramos de i a j (se permiten repeticiones). */
export function recorridos(M: Matriz, i: number, j: number, k: number): number[][] {
  if (k === 0) return i === j ? [[i]] : [];
  const resultado: number[][] = [];
  const explorar = (actual: number, camino: number[]): void => {
    if (camino.length === k + 1) {
      if (actual === j) resultado.push(camino);
      return;
    }
    M[actual].forEach((v, siguiente) => {
      if (v > 0) explorar(siguiente, [...camino, siguiente]);
    });
  };
  explorar(i, [i]);
  return resultado;
}
