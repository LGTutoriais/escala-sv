import { diaDaSemana, ymdToUtc } from '../common/date-utils';
import { SecaoBI } from '../common/enums';

const MESES = [
  'JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO',
  'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO',
];
const DIAS_SEMANA = [
  'domingo', 'segunda-feira', 'terça-feira', 'quarta-feira',
  'quinta-feira', 'sexta-feira', 'sábado',
];

export interface FuncaoBI {
  id: number;
  nome: string;
  rotuloBI: string;
  secaoBI: SecaoBI;
  mostrarVazioBI: boolean;
  ordemBI: number;
  ordem: number;
}

export interface EscaladoBI {
  funcaoId: number;
  postoId: number;
  postoAbrev: string;
  nomeGuerra: string;
  textoLivre: string | null;
  /** Hierarquia do posto e antiguidade, para ordenar os nomes da linha. */
  postoOrdem: number;
  ordemAntiguidade: number;
}

export interface LinhaBI {
  funcaoId: number;
  rotulo: string;
  conteudo: string;
  secao: SecaoBI;
}

export interface Boletim {
  data: string;
  cabecalho: string;
  secoes: { titulo: string; linhas: LinhaBI[] }[];
  texto: string;
  html: string;
}

/** "PARA O DIA 19 DE NOVEMBRO DE 2026 (quinta-feira)" */
export function cabecalhoDoDia(data: string): string {
  const dt = ymdToUtc(data);
  const dia = dt.getUTCDate();
  const mes = MESES[dt.getUTCMonth()];
  const ano = dt.getUTCFullYear();
  return `PARA O DIA ${dia} DE ${mes} DE ${ano} (${DIAS_SEMANA[diaDaSemana(data)]})`;
}

/**
 * Monta a relação de nomes de uma função como o boletim pede: a sigla do posto
 * aparece uma vez e vale para os nomes seguintes, até mudar de posto; o último
 * nome entra com "e" no lugar da vírgula.
 *
 *   Sd EP ALVES, BARROS, Sd EV CASTRO, JARDIM e PINTO
 */
export function relacionarNomes(escalados: EscaladoBI[]): string {
  if (!escalados.length) return '';

  const ordenados = [...escalados].sort(
    (a, b) =>
      a.postoOrdem - b.postoOrdem ||
      a.postoId - b.postoId ||
      a.ordemAntiguidade - b.ordemAntiguidade ||
      a.nomeGuerra.localeCompare(b.nomeGuerra),
  );

  // Agrupa em sequência: a sigla só reaparece quando o posto muda.
  const pedacos: string[] = [];
  let postoCorrente: number | null = null;
  for (const e of ordenados) {
    if (e.textoLivre) {
      pedacos.push(e.textoLivre);
      postoCorrente = null; // texto livre interrompe a sequência de siglas
      continue;
    }
    if (e.postoId !== postoCorrente) {
      pedacos.push(`${e.postoAbrev} ${e.nomeGuerra}`.trim());
      postoCorrente = e.postoId;
    } else {
      pedacos.push(e.nomeGuerra);
    }
  }

  if (pedacos.length === 1) return pedacos[0];
  return `${pedacos.slice(0, -1).join(', ')} e ${pedacos[pedacos.length - 1]}`;
}

const escaparHtml = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Monta o boletim do dia. No modelo da OM, tudo vai em negrito menos o posto e
 * o nome dos militares, então o HTML marca só os rótulos.
 */
export function montarBoletim(
  data: string,
  funcoes: FuncaoBI[],
  escalados: EscaladoBI[],
): Boletim {
  const porFuncao = new Map<number, EscaladoBI[]>();
  for (const e of escalados) {
    const lista = porFuncao.get(e.funcaoId);
    if (lista) lista.push(e);
    else porFuncao.set(e.funcaoId, [e]);
  }

  const ordenadas = [...funcoes].sort(
    (a, b) => a.ordemBI - b.ordemBI || a.ordem - b.ordem || a.id - b.id,
  );

  const linhas: LinhaBI[] = [];
  for (const f of ordenadas) {
    if (f.secaoBI === 'OCULTA') continue;
    const doDia = porFuncao.get(f.id) ?? [];
    // Sem ninguém e sem ordem de publicar vazio, a linha nem aparece.
    if (!doDia.length && !f.mostrarVazioBI) continue;
    linhas.push({
      funcaoId: f.id,
      rotulo: f.rotuloBI?.trim() || f.nome,
      conteudo: relacionarNomes(doDia),
      secao: f.secaoBI,
    });
  }

  const secoes = (['EXTERNA', 'INTERNA'] as const)
    .map((secao) => ({ titulo: secao, linhas: linhas.filter((l) => l.secao === secao) }))
    .filter((s) => s.linhas.length > 0);

  const cabecalho = cabecalhoDoDia(data);

  const texto = [
    cabecalho,
    ...secoes.flatMap((s) => ['', `${s.titulo}:`, ...s.linhas.map((l) => `- ${l.rotulo}: ${l.conteudo}`.trimEnd())]),
  ].join('\n');

  const html = [
    `<div><b>${escaparHtml(cabecalho)}</b></div>`,
    ...secoes.flatMap((s) => [
      '<div><br></div>',
      `<div><b>${escaparHtml(s.titulo)}:</b></div>`,
      ...s.linhas.map(
        (l) =>
          `<div><b>- ${escaparHtml(l.rotulo)}:</b>${l.conteudo ? ` ${escaparHtml(l.conteudo)}` : ''}</div>`,
      ),
    ]),
  ].join('');

  return { data, cabecalho, secoes, texto, html };
}
