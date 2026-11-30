/**
 * Copia o boletim preservando o negrito.
 *
 * A API moderna de área de transferência só existe em contexto seguro, e o
 * sistema roda em http na rede do quartel — por isso a seleção invisível com
 * execCommand continua sendo o caminho principal aqui.
 */
export type ResultadoCopia = 'formatado' | 'simples' | 'falhou';

export async function copiarComFormatacao(html: string, texto: string): Promise<ResultadoCopia> {
  // 1. Área de transferência moderna, quando o navegador permite (https).
  if (window.isSecureContext && navigator.clipboard && typeof ClipboardItem !== 'undefined') {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([texto], { type: 'text/plain' }),
        }),
      ]);
      return 'formatado';
    } catch {
      /* cai para o próximo caminho */
    }
  }

  // 2. Seleção de um bloco escondido: funciona em http e mantém o negrito.
  try {
    const bloco = document.createElement('div');
    bloco.innerHTML = html;
    bloco.setAttribute(
      'style',
      'position:fixed;left:-99999px;top:0;white-space:pre-wrap;font-family:inherit;',
    );
    document.body.appendChild(bloco);

    const intervalo = document.createRange();
    intervalo.selectNodeContents(bloco);
    const selecao = window.getSelection();
    selecao?.removeAllRanges();
    selecao?.addRange(intervalo);

    const deuCerto = document.execCommand('copy');
    selecao?.removeAllRanges();
    bloco.remove();
    if (deuCerto) return 'formatado';
  } catch {
    /* cai para o próximo caminho */
  }

  // 3. Último recurso: texto sem formatação.
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return 'simples';
    }
  } catch {
    /* nada mais a tentar */
  }
  return 'falhou';
}

/** Copia só o texto puro, para quem vai colar onde não há formatação. */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (window.isSecureContext && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    /* cai para o caminho antigo */
  }
  try {
    const area = document.createElement('textarea');
    area.value = texto;
    area.setAttribute('style', 'position:fixed;left:-99999px;top:0;');
    document.body.appendChild(area);
    area.select();
    const deuCerto = document.execCommand('copy');
    area.remove();
    return deuCerto;
  } catch {
    return false;
  }
}
