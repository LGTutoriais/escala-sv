/**
 * Leitor de CSV sem dependência externa. Aceita vírgula ou ponto e vírgula como
 * separador (planilhas em português costumam gravar com ponto e vírgula), campos
 * entre aspas, BOM e quebras de linha CRLF.
 */

export function detectarSeparador(primeiraLinha: string): string {
  const candidatos = [';', ',', '\t'];
  let melhor = ';';
  let maior = -1;
  for (const sep of candidatos) {
    // Conta apenas separadores fora de aspas.
    let n = 0;
    let dentro = false;
    for (const ch of primeiraLinha) {
      if (ch === '"') dentro = !dentro;
      else if (ch === sep && !dentro) n++;
    }
    if (n > maior) {
      maior = n;
      melhor = sep;
    }
  }
  return melhor;
}

export function lerCsv(texto: string): string[][] {
  const limpo = texto.replace(/^\ufeff/, '');
  const primeiraQuebra = limpo.search(/\r?\n/);
  const cabecalho = primeiraQuebra === -1 ? limpo : limpo.slice(0, primeiraQuebra);
  const sep = detectarSeparador(cabecalho);

  const linhas: string[][] = [];
  let campo = '';
  let linha: string[] = [];
  let dentroAspas = false;

  for (let i = 0; i < limpo.length; i++) {
    const ch = limpo[i];
    if (dentroAspas) {
      if (ch === '"') {
        if (limpo[i + 1] === '"') {
          campo += '"';
          i++;
        } else dentroAspas = false;
      } else campo += ch;
      continue;
    }
    if (ch === '"') {
      dentroAspas = true;
    } else if (ch === sep) {
      linha.push(campo.trim());
      campo = '';
    } else if (ch === '\n') {
      linha.push(campo.trim());
      campo = '';
      if (linha.some((c) => c !== '')) linhas.push(linha);
      linha = [];
    } else if (ch !== '\r') {
      campo += ch;
    }
  }
  linha.push(campo.trim());
  if (linha.some((c) => c !== '')) linhas.push(linha);
  return linhas;
}

export { normalizar } from '../common/texto';
import { normalizar } from '../common/texto';

export interface ColunasCsv {
  posto: number;
  nomeGuerra: number;
  companhia: number;
  /** Colunas opcionais: último dia em que o militar zerou cada escala. */
  ultimaPreta: number;
  ultimaVermelha: number;
  ultimaCorrida: number;
}

/**
 * Lê uma data da planilha aceitando o formato brasileiro (31/12/2026), que é o
 * que o Excel em português grava, e o ISO (2026-12-31). Devolve 'YYYY-MM-DD',
 * `null` para célula vazia e `false` quando o texto não é uma data.
 */
export function lerData(texto: string | undefined): string | null | false {
  const valor = (texto ?? '').trim();
  if (!valor) return null;

  const br = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/.exec(valor);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(valor);
  let ano: number, mes: number, dia: number;
  if (br) {
    dia = Number(br[1]);
    mes = Number(br[2]);
    ano = Number(br[3]);
    if (ano < 100) ano += 2000;
  } else if (iso) {
    ano = Number(iso[1]);
    mes = Number(iso[2]);
    dia = Number(iso[3]);
  } else {
    return false;
  }

  const dt = new Date(Date.UTC(ano, mes - 1, dia));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== ano ||
    dt.getUTCMonth() !== mes - 1 ||
    dt.getUTCDate() !== dia
  ) {
    return false;
  }
  const p = (n: number) => String(n).padStart(2, '0');
  return `${ano}-${p(mes)}-${p(dia)}`;
}

/** Localiza as colunas exigidas, tolerando variações de escrita no cabeçalho. */
export function mapearColunas(cabecalho: string[]): ColunasCsv | { erro: string } {
  const norm = cabecalho.map(normalizar);
  const achar = (teste: (c: string) => boolean) => norm.findIndex(teste);

  const posto = achar((c) => c.includes('posto') || c.includes('graduacao'));
  const nomeGuerra = achar((c) => c.includes('nomedeguerra') || c.includes('nomeguerra') || c === 'nome');
  // `secao` continua sendo aceito: a coluna já se chamou "Companhia/Seção" e
  // há planilha antiga por aí. O que a aplicação pede hoje é "Companhia".
  const companhia = achar(
    (c) => c.includes('companhia') || c.includes('secao') || c.includes('cia'),
  );
  // Opcionais: qualquer cabeçalho que cite a escala serve ("Última Preta",
  // "Ultima escala preta", "Zerou Preta"...).
  const ultimaPreta = achar((c) => c.includes('preta'));
  const ultimaVermelha = achar((c) => c.includes('vermelha'));
  const ultimaCorrida = achar((c) => c.includes('corrida'));

  const faltando: string[] = [];
  if (posto === -1) faltando.push('Posto/Graduação');
  if (nomeGuerra === -1) faltando.push('Nome de Guerra');
  if (companhia === -1) faltando.push('Companhia');
  if (faltando.length) {
    return {
      erro: `Coluna(s) não encontrada(s) no cabeçalho: ${faltando.join(', ')}. Cabeçalho lido: ${cabecalho.join(' | ')}`,
    };
  }
  return { posto, nomeGuerra, companhia, ultimaPreta, ultimaVermelha, ultimaCorrida };
}
