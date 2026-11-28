import { describe, expect, it } from 'vitest';
import { fuenteElevacion } from '../data/datasetActivo';

const meta = (fuentes: string[]) => ({ generado: '', fuentes, avisos: [], formulaE: '' });

describe('La atribución de la elevación sale de los datos generados', () => {
  it('nombra el servicio que se usó al generar (Open-Meteo u OpenTopoData)', () => {
    expect(fuenteElevacion(meta(['© OpenStreetMap contributors (OSRM, perfil driving)', 'Open-Meteo (Copernicus 90 m) (elevación)']))).toBe('Open-Meteo');
    expect(fuenteElevacion(meta(['© OpenStreetMap contributors (OSRM, perfil driving)', 'OpenTopoData (SRTM 90 m) (elevación)']))).toBe('OpenTopoData');
  });

  it('datos de antes (sin detalle) o sin datos reales: Open-Meteo', () => {
    expect(fuenteElevacion(meta(['Open-Meteo (elevación)']))).toBe('Open-Meteo');
    expect(fuenteElevacion(null)).toBe('Open-Meteo');
  });
});
