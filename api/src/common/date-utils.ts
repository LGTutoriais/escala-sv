import { ValueTransformer } from 'typeorm';

/**
 * Toda data "lógica" do sistema é uma string 'YYYY-MM-DD'. A aritmética é feita
 * em UTC para que horário de verão e fuso nunca desloquem um dia de serviço.
 */

const RE_YMD = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Valida formato E existência da data: '2026-13-45' e '2026-02-30' casam com a
 * expressão regular mas não são datas, e chegariam ao banco como lixo.
 */
export function isYmd(v: unknown): v is string {
  if (typeof v !== 'string' || !RE_YMD.test(v)) return false;
  const dt = ymdToUtc(v);
  return !Number.isNaN(dt.getTime()) && utcToYmd(dt) === v;
}

export function assertYmd(v: unknown, campo = 'data'): string {
  if (!isYmd(v)) throw new Error(`${campo} inválida (esperado YYYY-MM-DD): ${String(v)}`);
  return v;
}

export function ymdToUtc(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function utcToYmd(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Normaliza o que vier do driver MySQL (Date ou string) para 'YYYY-MM-DD'. */
export function toYmd(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === 'string') return v.length >= 10 ? v.slice(0, 10) : null;
  if (v instanceof Date) {
    // Date vindo de coluna DATE do MySQL é meia-noite local; usa getters locais.
    const y = v.getFullYear();
    const m = String(v.getMonth() + 1).padStart(2, '0');
    const d = String(v.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return null;
}

export function addDays(ymd: string, n: number): string {
  const dt = ymdToUtc(ymd);
  dt.setUTCDate(dt.getUTCDate() + n);
  return utcToYmd(dt);
}

/** Dias de `de` até `ate` (ate - de). Negativo se `ate` for anterior. */
export function diffDays(de: string, ate: string): number {
  return Math.round((ymdToUtc(ate).getTime() - ymdToUtc(de).getTime()) / 86400000);
}

/** 0 = domingo ... 6 = sábado */
export function diaDaSemana(ymd: string): number {
  return ymdToUtc(ymd).getUTCDay();
}

export function fimDeSemana(ymd: string): boolean {
  const d = diaDaSemana(ymd);
  return d === 0 || d === 6;
}

export function hojeYmd(): string {
  const agora = new Date();
  const y = agora.getFullYear();
  const m = String(agora.getMonth() + 1).padStart(2, '0');
  const d = String(agora.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Lista inclusiva de datas entre `inicio` e `fim`. */
export function intervaloDatas(inicio: string, fim: string): string[] {
  const out: string[] = [];
  for (let d = inicio; diffDays(d, fim) >= 0; d = addDays(d, 1)) out.push(d);
  return out;
}

export function primeiroDiaDoMes(mes: string): string {
  return `${mes}-01`;
}

export function ultimoDiaDoMes(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return utcToYmd(new Date(Date.UTC(y, m, 0)));
}

/** Soma `n` meses a 'YYYY-MM'. */
export function addMeses(mes: string, n: number): string {
  const [y, m] = mes.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function mesDe(ymd: string): string {
  return ymd.slice(0, 7);
}

/**
 * Agrupa as datas do mês em semanas de domingo a sábado, incluindo as datas
 * vizinhas necessárias para fechar a primeira e a última semana.
 */
export function semanasDoMes(mes: string): { inicio: string; fim: string; dias: string[] }[] {
  const primeiro = primeiroDiaDoMes(mes);
  const ultimo = ultimoDiaDoMes(mes);
  const inicioGrade = addDays(primeiro, -diaDaSemana(primeiro));
  const fimGrade = addDays(ultimo, 6 - diaDaSemana(ultimo));
  const semanas: { inicio: string; fim: string; dias: string[] }[] = [];
  for (let d = inicioGrade; diffDays(d, fimGrade) >= 0; d = addDays(d, 7)) {
    semanas.push({ inicio: d, fim: addDays(d, 6), dias: intervaloDatas(d, addDays(d, 6)) });
  }
  return semanas;
}

/**
 * Transformer TypeORM para colunas DATE tratadas como 'YYYY-MM-DD'.
 *
 * `to` precisa deixar passar o que não for string: em cláusulas `where` o
 * TypeORM entrega o FindOperator inteiro (Between, LessThan...) ao transformer,
 * e fatiá-lo quebraria a consulta. Os valores dentro do operador já estão no
 * formato certo, então repassá-los intactos é o comportamento correto.
 */
export const dataTransformer: ValueTransformer = {
  to: (v: unknown): unknown => (typeof v === 'string' ? v.slice(0, 10) : (v ?? null)),
  from: (v: unknown): string | null => toYmd(v),
};

/** "quinta-feira" — o dia da semana por extenso, como sai nos documentos. */
const DIAS_DA_SEMANA = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
];

export function nomeDoDiaBr(ymd: string): string {
  return DIAS_DA_SEMANA[diaDaSemana(ymd)] ?? '';
}
