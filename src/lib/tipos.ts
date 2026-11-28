/** Matriz cuadrada de números (Infinity representa "sin conexión directa"). */
export type Matriz = number[][];

/**
 * Un vértice del grafo: un LUGAR (lo que la persona elige como origen o destino) o una INTERSECCIÓN de la red
 * vial (donde se cruzan o separan las calles). `id` es una sigla corta única. Sin `tipo`, es un lugar.
 */
export interface Lugar {
  id: string;
  nombre: string;
  tipo?: 'lugar' | 'interseccion';
  x: number; // posición en el mapa SVG (0-1000)
  y: number; // posición en el mapa SVG (0-620)
  lat?: number; // latitud real (solo con datos reales)
  lng?: number; // longitud real (solo con datos reales)
  acceso?: [number, number]; // [lng, lat] donde entra el carro (la vía pública más cercana al centro); el marcador va en lat/lng
  terminal?: boolean; // datos reales: las rutas empiezan o terminan en este lugar, pero no lo atraviesan
}

/**
 * Una calle = arista con tres pesos. Es de doble sentido, como en el documento (grafo no dirigido). Con calles reales
 * puede ser de una sola vía (`unaVia`): solo se recorre de A hacia B y la matriz deja de ser simétrica en esa entrada.
 */
export interface Calle {
  a: string; // id del lugar A
  b: string; // id del lugar B
  unaVia?: boolean; // datos reales: solo de A hacia B (calle de un solo sentido o una calzada de una vía dividida)
  conector?: boolean; // datos reales: une un lugar con su acceso en la calle (unos metros)
  d: number; // distancia (km)
  t: number; // tiempo (min)
  e: number; // esfuerzo (1-10): pendiente, tráfico, calidad de la vía
  ascenso?: number; // metros de subida acumulada (datos reales)
  descenso?: number; // metros de bajada acumulada (datos reales)
  corredor?: string; // nombre de la vía principal (datos reales)
  geometria?: [number, number][]; // trazado real [lng, lat] de A hacia B (datos reales)
}

export interface Grafo {
  lugares: Lugar[];
  calles: Calle[];
}

/** Pesos de la combinación lineal C = α·D' + β·T' + γ·E'. */
export interface Pesos {
  alfa: number;
  beta: number;
  gamma: number;
}

export type Metrica = 'd' | 't' | 'e';
