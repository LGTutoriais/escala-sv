/** Formatação de datas em português, sem depender de biblioteca externa. */

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

/** 'YYYY-MM-DD' -> Date em UTC, para o fuso nunca deslocar o dia. */
export function paraData(ymd: string): Date {
  const [a, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

export function diaDaSemana(ymd: string): number {
  return paraData(ymd).getUTCDay();
}

export function nomeDoDia(ymd: string, curto = false): string {
  return (curto ? DIAS_CURTOS : DIAS)[diaDaSemana(ymd)];
}

/** '2026-11-17' -> '17/11' */
export function diaMes(ymd: string): string {
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
}

/** '2026-11-17' -> '17/11/2026' */
export function dataBr(ymd: string | null | undefined): string {
  if (!ymd) return '—';
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
}

/** '2026-11' -> 'Novembro de 2026' (só a primeira letra em maiúscula). */
export function nomeDoMes(mes: string): string {
  const [a, m] = mes.split('-').map(Number);
  const nome = MESES[m - 1];
  return `${nome.charAt(0).toUpperCase()}${nome.slice(1)} de ${a}`;
}

export function hojeYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function somarDias(ymd: string, n: number): string {
  const d = paraData(ymd);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Texto de folga por extenso: 12 -> '12 dias', null -> 'nunca tirou'. */
export function textoFolga(dias: number | null | undefined): string {
  if (dias === null || dias === undefined) return 'nunca tirou';
  if (dias === 0) return 'hoje';
  return `${dias} ${dias === 1 ? 'dia' : 'dias'}`;
}

/** Versão curta, para selos de tabela: 12 -> '12d', null -> 'nunca'. */
export function folgaCurta(dias: number | null | undefined): string {
  if (dias === null || dias === undefined) return 'nunca';
  if (dias === 0) return 'hoje';
  return `${dias}d`;
}

/** Frase da folga para o seletor de militar na edição do dia. */
export function frasesDeFolga(dias: number | null | undefined): string {
  if (dias === null || dias === undefined) return 'nunca tirou nesta escala';
  if (dias === 0) return 'tirou hoje';
  return `${dias} ${dias === 1 ? 'dia' : 'dias'} de folga`;
}

export function dataHoraBr(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} às ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Crédito exibido no rodapé das duas interfaces. */
export const CREDITO = 'Desenvolvido por Ten Luis Gustavo (LGTutoriais) e Sgt Jokobson';

export function creditoComAno(): string {
  return `${CREDITO} · © ${new Date().getFullYear()}`;
}

/**
 * Comparação tolerante de companhia: "1ª Cia", "1a cia" e "1ª CIA" são a mesma.
 *
 * Espelha `api/src/common/texto.ts` — aqui serve só para a tela **não oferecer**
 * o que o servidor vai recusar; quem decide continua sendo o servidor.
 */
export function mesmaCompanhia(a: string | null | undefined, b: string | null | undefined): boolean {
  const normalizar = (v: string) =>
    (v ?? '')
      .replace(/\u00aa/g, 'a')
      .replace(/\u00ba/g, 'o')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  return normalizar(a ?? '') === normalizar(b ?? '');
}
