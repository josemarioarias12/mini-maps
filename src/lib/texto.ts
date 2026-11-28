/** Une palabras como en español: «a», «a y b», «a, b y c». */
export function listaNatural(partes: string[]): string {
  if (partes.length <= 1) return partes.join('');
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
}
