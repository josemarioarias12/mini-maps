import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearServicios } from '../../scripts/servicios.mjs';

const respuesta = (status: number, cuerpo: unknown, cabeceras: Record<string, string> = {}) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json', ...cabeceras } });

afterEach(() => vi.unstubAllGlobals());

describe('Altitudes: si Open-Meteo agotó su cuota diaria, no se queda esperando horas', () => {
  it('usa OpenTopoData (SRTM 90 m) para todos los puntos y dice qué fuente usó', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      if (url.includes('open-meteo')) return respuesta(429, { reason: 'Daily API request limit exceeded' }, { 'retry-after': '60699' });
      return respuesta(200, { status: 'OK', results: [{ elevation: 1150 }, { elevation: 1162.5 }] });
    });
    const { consultarAltitudes } = crearServicios({ cacheDir: null });
    const inicio = Date.now();
    const r = await consultarAltitudes([[-84.1, 9.93], [-84.09, 9.94]]);
    expect(r).toEqual({ alturas: [1150, 1162.5], fuente: 'OpenTopoData (SRTM 90 m)' });
    expect(Date.now() - inicio).toBeLessThan(10_000);
    expect(urls.filter((u) => u.includes('open-meteo'))).toHaveLength(1); // no reintenta lo que no va a funcionar hoy
    expect(urls[urls.length - 1]).toContain('9.93000,-84.10000%7C9.94000,-84.09000');
  });

  it('también si el 429 no trae Retry-After pero dice que se agotó el límite diario', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.includes('open-meteo')
        ? respuesta(429, { error: true, reason: 'Daily API request limit exceeded. Please try again tomorrow.' })
        : respuesta(200, { status: 'OK', results: [{ elevation: 1150 }, { elevation: 1162.5 }] }),
    );
    const { consultarAltitudes } = crearServicios({ cacheDir: null });
    const inicio = Date.now();
    expect((await consultarAltitudes([[-84.1, 9.93], [-84.09, 9.94]])).fuente).toBe('OpenTopoData (SRTM 90 m)');
    expect(Date.now() - inicio).toBeLessThan(10_000);
  });

  it('con cuota disponible usa Open-Meteo', async () => {
    vi.stubGlobal('fetch', async () => respuesta(200, { elevation: [1100, 1105] }));
    const { consultarAltitudes } = crearServicios({ cacheDir: null });
    expect(await consultarAltitudes([[-84.1, 9.93], [-84.09, 9.94]])).toEqual({ alturas: [1100, 1105], fuente: 'Open-Meteo (Copernicus 90 m)' });
  });
});
