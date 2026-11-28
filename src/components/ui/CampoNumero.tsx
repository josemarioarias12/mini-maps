import { useState } from 'react';
import type { InputHTMLAttributes, KeyboardEvent } from 'react';

/** Número decimal simple; acepta coma o punto («10,05», «-84.1», «10.»). Rechaza «1e2», «0x10»… */
const NUMERO_DECIMAL = /^-?(\d+([.,]\d*)?|[.,]\d+)$/;

type AtributosInput = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'onBlur' | 'min' | 'max' | 'step' | 'inputMode'>;

interface Props extends AtributosInput {
  valor: number;
  min: number;
  max: number;
  /** Se llama al salir del campo o con Enter, con el número ya acotado a [min, max] (solo si cambió). */
  onConfirmar: (n: number) => void;
}

/**
 * Campo numérico que deja escribir libremente («-», «10.», un campo vacío…) y valida al confirmar.
 * Validar en cada tecla impedía escribir valores como 10.05 o -84.1: el texto parcial se corregía al instante.
 * Es type="text" (con teclado numérico) porque type="number" descarta textos intermedios como «10.».
 */
export function CampoNumero({ valor, min, max, onConfirmar, onKeyDown, ...resto }: Props) {
  const [borrador, setBorrador] = useState<string | null>(null);

  const confirmar = () => {
    if (borrador === null) return;
    setBorrador(null);
    const texto = borrador.trim();
    if (!NUMERO_DECIMAL.test(texto)) return; // vacío o inválido: vuelve al valor anterior
    const acotado = Math.min(max, Math.max(min, Number(texto.replace(',', '.'))));
    if (acotado !== valor) onConfirmar(acotado);
  };

  const tecla = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') confirmar();
    onKeyDown?.(e);
  };

  return (
    <input
      {...resto}
      type="text"
      // Teclado numérico en celulares; el decimal de iOS no trae «-», así que solo se usa si no hay negativos.
      inputMode={min < 0 ? undefined : 'decimal'}
      value={borrador ?? String(valor)}
      onChange={(e) => setBorrador(e.target.value)}
      onBlur={confirmar}
      onKeyDown={tecla}
    />
  );
}
