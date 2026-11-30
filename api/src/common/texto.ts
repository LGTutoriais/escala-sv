/**
 * Comparação tolerante de texto livre — usada para casar nomes de posto e de
 * companhia vindos de planilha, onde "1ª Cia", "1a cia" e "1ª CIA" são a mesma
 * coisa. Remove acento, pontuação, espaço e caixa.
 */
export function normalizar(v: string): string {
  return (v ?? '')
    // Indicador ordinal vira letra: sem isto, "3º Sgt" e "3o Sgt" não casariam,
    // nem "1ª Cia" e "1a Cia" — e a planilha do brigada tem os dois jeitos.
    .replace(/\u00aa/g, 'a')
    .replace(/\u00ba/g, 'o')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Vazio dos dois lados conta como "sem companhia definida", logo iguais. */
export function mesmaCompanhia(a: string | null | undefined, b: string | null | undefined): boolean {
  return normalizar(a ?? '') === normalizar(b ?? '');
}
