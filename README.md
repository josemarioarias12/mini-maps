# 🗺️ Mini Maps · Álgebra Lineal (CENFOTEC)

Mini Google Maps basado en **grafos y matrices de adyacencia**. Aplicación 100 % frontend (sin backend ni API keys).

## Qué hace
- Modela lugares e intersecciones como vértices y calles como aristas: un grafo no dirigido, como en el documento (los ejercicios y el dataset ilustrativo tienen M simétrica). Con calles reales hay calles de una sola vía (`unaVia`), que solo se recorren de A hacia B: en esas entradas M deja de ser simétrica, para que ninguna ruta vaya en contravía.
- Matriz de adyacencia **M**, matrices ponderadas **D** (km), **T** (min) y **E** (esfuerzo 1-10).
- Matriz de costos como **combinación lineal**: `C = α·D′ + β·T′ + γ·E′` (α+β+γ = 1, `X′ = X / máx(X)`).
- Ruta de menor costo con **Dijkstra** (con tabla de iteraciones) y comparador de rutas.
- **Isócronas**: lugares alcanzables dentro de un tiempo máximo.
- **Potencias Mᵏ** (k = 1…6), conteo/listado de recorridos y **matriz de accesibilidad** `R = I + M + … + Mⁿ⁻¹`.
- Pestaña «Ejemplos del documento» que verifica los 3 ejercicios del Avance 1.
- Editor de grafo (agregar/eliminar lugares y calles, editar D, T, E).

## Estructura
```
src/lib/        lógica matemática en TypeScript puro (matrices, dijkstra, isocronas, accesibilidad, modelo)
src/components/ interfaz React (mapa SVG, pestañas)
src/data/       dataset de Costa Rica y ejercicios del documento
src/tests/      pruebas con Vitest
```

## Ejecutar en local
```bash
npm install
npm run dev      # http://localhost:5173
npm test         # pruebas unitarias
npm run build    # compilación de producción (carpeta dist)
```

## Desplegar gratis en Vercel
1. Subir el proyecto a GitHub (`git init`, `git add .`, `git commit -m "Mini Maps"`, crear repo y `git push`).
2. En https://vercel.com: **Add New → Project → importar el repositorio**.
3. Vercel detecta Vite automáticamente (Build: `npm run build`, Output: `dist`). Pulsar **Deploy**.
4. El link `https://<proyecto>.vercel.app` es el que se entrega al profesor. Cada `git push` lo actualiza.

> Los valores de distancia, tiempo y esfuerzo del mapa de Costa Rica son ilustrativos.

---

## Datos reales: red vial

Por defecto la app usa un dataset **ilustrativo**. Para usar calles reales de Costa Rica:

```bash
npm run datos          # descarga y genera src/data/real.json (≈ 3-5 minutos)
npm run dev            # la app detecta el archivo y lo usa automáticamente
```

- `scripts/lugares.json` es la entrada editable: el **centro** de cada lugar (donde va el marcador; `punto` dice cuál es: la catedral, el parque central…) y la congestión estimada por corredor (1.0–1.6). Las calles **no** se escriben a mano.
- **Accesos en carro:** el carro no entra al centro de una cuadra o de un parque (sus calles internas son de uso restringido). Para cada lugar, el generador pide a **Overpass** (OpenStreetMap) las vías cercanas y elige como accesos los puntos más cercanos al centro sobre las **calles públicas** de alrededor (`trunk` a `residential`, sin acceso restringido; nunca `service`, peatonales, rampas ni autopistas, que se reconocen por el nombre «Autopista …» o por ir a 80 km/h o más: una calle urbana como la Calle 42 sí sirve aunque sea parte de la Ruta 27). Hay uno por calle cercana (hasta 3, a lo sumo 60 m más lejos que el más cercano), p. ej. uno en cada calzada de una vía dividida: cada ruta usa el que le queda de frente según de dónde viene, sin dar vueltas para llegar a un punto fijo. El mapa une el marcador con el acceso que usa la ruta con un trazo punteado. Se puede fijar a mano con `"acceso": { "lat": …, "lng": … }` (entonces es el único).
- `scripts/generar-datos.mjs` arma la **red vial**: como define el documento, los vértices son **lugares o intersecciones** y las aristas son las **calles** entre ellos.
  1. Pide a **OSRM** las rutas en carro (con alternativas) entre todos los pares **ordenados** de accesos: de A a B y de B a A, porque con calles de una sola vía la vuelta puede ir por otras calles.
  2. Las une (`scripts/lib-red.mjs`): donde las vías se separan o se juntan hay una intersección y cada tramo entre dos vértices es una calle, con su distancia, tiempo (incluye giros y semáforos) y trazado reales. Así una ruta sigue la carretera y no pasa por lugares que no son su origen ni su destino. Un tramo solo existe en el sentido en que OSRM lo recorrió: si la ida y la vuelta van por el mismo trazado, es una calle de doble sentido; si no (calle de un sentido, vía de dos calzadas), queda como calle de una vía. Como muchas calles de doble sentido solo aparecen recorridas en un sentido, cada calle de una vía se prueba **al revés** con OSRM sobre su trazado exacto (a ≤ 3 m, para no confundirla con la otra calzada); si se puede, es de doble sentido.
  3. **Lugares terminales:** cada lugar se une con un conector a cada uno de sus accesos en la calle (`SAB@1`, `SAB@2`…); una ruta empieza o termina en un lugar, pero no lo atraviesa (Dijkstra no sigue desde un lugar que no es el origen). Así ninguna ruta usa otro lugar como punto de paso.
  4. **Giros:** revisa con OSRM cada giro de la red (llegar a un vértice por una calle y salir por otra, también salir de un lugar y llegar a él). Donde uno no se puede hacer manejando (giro prohibido, calzadas sin cruce), el cruce se representa con varios vértices en el mismo punto (`I018`, `I018~2`, …; técnica de **expansión de vértices**, `scripts/lib-giros.mjs`): cada calle que llega entra a la copia cuyas salidas son justo las permitidas. Las copias crean giros nuevos (por ejemplo, esquivar el giro prohibido con una vuelta en U en el cruce vecino): se revisan con OSRM en rondas, y cada prohibición vale para todas las copias del mismo cruce físico, así que las copias no se multiplican. Termina cuando una ronda, que revisa todos los giros de la red final, no encuentra ninguno prohibido. Las calles largas se recorren por dentro y el sentido que no se puede se quita. Las matrices y Dijkstra no cambian; solo el grafo. Los cruces se agrupan a ≤ 40 m (las dos calzadas de una vía dividida), menos que una cuadra, y solo si dentro del cruce hay un camino real entre los nodos en el sentido necesario: nunca se inventa una recta para unirlos.
  5. Pide a **Open-Meteo** la altitud cada ~200 m de calle y estima el esfuerzo E (1–10) de cada calle. Si Open-Meteo agotó su cuota del día (pide esperar horas), no se queda esperando: todas las altitudes salen de **OpenTopoData** (SRTM, también de ~90 m), y `meta.fuentes` dice cuál se usó.
  Resultado actual: 16 lugares con 34 accesos, 351 cruces (33 con giros prohibidos, representados con copias) y 697 calles, 574 de ellas de una vía. Todas las piezas pasan `npm run datos:verificar` y, comparada con OSRM, la ruta más rápida tarda en promedio lo mismo (la peor, 1.25 veces). Pausas entre llamadas, reintentos con backoff y caché en `scripts/cache/`.
- `npm run datos:verificar` comprueba con OSRM que **todas las rutas que la app puede armar se puedan manejar legalmente** (sin contravía, giros prohibidos ni vueltas en U donde no se permiten), con cualquier combinación de pesos: revisa cada **giro** de la red (entrar a un vértice por una calle y salir por otra, de un punto a ≤ 150 m antes del cruce a otro a ≤ 150 m después, con el rumbo del viaje; también salir de un lugar y llegar a él) y cada calle larga en su sentido. Si todas esas piezas son legales, cualquier ruta de Dijkstra también lo es.
- `npm run datos:offline` solo usa la caché. `npm run datos -- --salida otro.json` cambia el destino.
- Al final valida: ids únicos, a lo sumo una calle por sentido entre dos vértices, grafo conexo respetando los sentidos (desde cada vértice se llega a todos, también sin atravesar lugares) y disperso, distancia ≥ línea recta (desde el acceso de cada lugar), esfuerzo entero en [1, 10]. Si algo falla, no escribe el archivo.
- En la app las intersecciones no tienen marcador ni se eligen como origen o destino; las tablas del modo avanzado muestran las filas y columnas de los vértices de la ruta (la matriz completa es n × n).
- Después de generarlo, **suba `src/data/real.json` a GitHub** para que Vercel lo use (no necesita internet ni llaves).

### Qué es real y qué es estimado
| Dato | Origen |
|---|---|
| Distancia (km) y trazado de la calle | Real (OpenStreetMap vía OSRM) |
| Tiempo (min) | Real **sin tráfico** (velocidades libres de OSRM) |
| Ascenso / descenso | Real, de un modelo de elevación de ~90 m de resolución (Open-Meteo u OpenTopoData, según `meta.fuentes`) |
| Esfuerzo E (1–10) | **Estimación** con fórmula propia |
| Congestión por corredor | **Estimación** manual (solo afecta a E) |
| Coordenadas de los lugares | Aproximadas: corríjalas en `lugares.json` |

**Fórmula del esfuerzo:** `E = round(clamp(1 + Ep + Es + Ec, 1, 10))`
- `Ep = 4·min(g/6, 1)`, con `g = (ascenso + descenso) / distancia · 100`
- `Es = 2·min((sin − 1)/0.6, 1)`, con `sin = distancia de ruta / distancia en línea recta`
- `Ec = 3·min((c − 1)/0.6, 1)`, con `c` = congestión del corredor

Atribuciones: © OpenStreetMap contributors · Open-Meteo u OpenTopoData (elevación, según los datos generados).

---

## Aplicación completa (landing + mapa + guía)

| Ruta | Contenido |
|---|---|
| `/` | Landing con escena 3D, explicación del álgebra lineal y 7 demostraciones interactivas |
| `/mapa` | El mapa (MapLibre GL + OpenStreetMap/CARTO) con rutas, alternativas, isócronas, conexiones y editor |
| `/guia` | Cómo se usa, atajos de teclado y preguntas frecuentes |
| `/verificacion` | Los 3 ejercicios del Avance 1 resueltos por el programa y comparados con el documento |

- **Botones de volver:** «← Inicio» en el mapa, «← Volver» en guía, verificación y 404 (con respaldo al inicio) y «← Volver» dentro del panel del mapa. `Esc` cierra la vista secundaria.
- **Enlaces profundos:** `/mapa?o=CEN&d=CAR&a=40&b=40&g=20&v=alcance&t=30` → origen, destino, pesos (a = ruta corta/α, b = llegar rápido/β, g = camino tranquilo/γ), vista y tiempo de la isócrona.
- **Sin WebGL, con movimiento reducido o en equipos limitados:** el hero usa un grafo 2D y el mapa cae al modo esquemático (SVG).
- **Rendimiento:** `three` y `maplibre-gl` están en chunks propios y se cargan solo en la página que los usa.
- **Cálculo:** todo en `src/lib` (TypeScript puro). Ninguna API externa calcula rutas: el Dijkstra y la combinación lineal C = α·D′ + β·T′ + γ·E′ son propios. OSRM/Open-Meteo solo se usaron una vez para generar `real.json`.
- **Pruebas:** `npm test` (242 pruebas, 3 de ellas dependen de que exista `real.json`: ejercicios del documento, modelo, datos, red vial (sentidos de vía, giros, accesos, lugares terminales), geometría e isócronas, enlaces, flujo origen→destino, editor, recorrido guiado, mapa MapLibre con un doble de pruebas, navegación y renderizado de todas las páginas).

### Decisiones técnicas
- Normalización `X′ = X / máx X` (escala pura) en lugar de min-max, para que con un solo criterio la ruta sea exactamente la óptima de ese criterio.
- Estado global con zustand; páginas con `React.lazy`; animaciones con Framer Motion respetando `prefers-reduced-motion`.
- `vercel.json` reescribe todas las rutas a `index.html` para que recargar `/mapa` o `/guia` funcione.
