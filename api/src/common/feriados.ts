import { addDays, intervaloDatas, utcToYmd } from './date-utils';

export interface Feriado {
  data: string;
  nome: string;
  /** Móvel = calculado a partir da Páscoa, muda de data a cada ano. */
  movel: boolean;
}

/**
 * Domingo de Páscoa pelo algoritmo de Meeus/Jones/Butcher (calendário
 * gregoriano). É dele que saem Carnaval, Sexta-feira Santa e Corpus Christi.
 */
export function pascoa(ano: number): string {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return utcToYmd(new Date(Date.UTC(ano, mes - 1, dia)));
}

const FIXOS: { mes: number; dia: number; nome: string; desde?: number }[] = [
  { mes: 1, dia: 1, nome: 'Confraternização Universal' },
  { mes: 4, dia: 21, nome: 'Tiradentes' },
  { mes: 5, dia: 1, nome: 'Dia do Trabalho' },
  { mes: 9, dia: 7, nome: 'Independência do Brasil' },
  { mes: 10, dia: 12, nome: 'Nossa Senhora Aparecida' },
  { mes: 11, dia: 2, nome: 'Finados' },
  { mes: 11, dia: 15, nome: 'Proclamação da República' },
  // Feriado nacional desde a Lei 14.759/2023.
  { mes: 11, dia: 20, nome: 'Consciência Negra', desde: 2024 },
  { mes: 12, dia: 25, nome: 'Natal' },
];

/**
 * Feriados nacionais de um ano, fixos e móveis. Carnaval e Corpus Christi são
 * ponto facultativo na lei, mas na prática não há expediente no quartel, então
 * entram como dia sem expediente — e o brigada pode cancelar qualquer um deles.
 */
export function feriadosNacionais(ano: number): Feriado[] {
  const lista: Feriado[] = FIXOS.filter((f) => !f.desde || ano >= f.desde).map((f) => ({
    data: utcToYmd(new Date(Date.UTC(ano, f.mes - 1, f.dia))),
    nome: f.nome,
    movel: false,
  }));

  const dom = pascoa(ano);
  lista.push(
    { data: addDays(dom, -48), nome: 'Carnaval', movel: true },
    { data: addDays(dom, -47), nome: 'Carnaval', movel: true },
    { data: addDays(dom, -2), nome: 'Sexta-feira Santa', movel: true },
    { data: addDays(dom, 60), nome: 'Corpus Christi', movel: true },
  );

  return lista.sort((a, b) => a.data.localeCompare(b.data));
}

/** Feriados que caem dentro de um período, indexados pela data. */
export function feriadosNoPeriodo(inicio: string, fim: string): Map<string, Feriado> {
  const anos = new Set<number>();
  for (const d of [inicio, fim]) anos.add(Number(d.slice(0, 4)));
  // Período longo pode atravessar vários anos.
  for (let a = Number(inicio.slice(0, 4)); a <= Number(fim.slice(0, 4)); a++) anos.add(a);

  const mapa = new Map<string, Feriado>();
  for (const ano of anos) {
    for (const f of feriadosNacionais(ano)) {
      if (f.data >= inicio && f.data <= fim) mapa.set(f.data, f);
    }
  }
  return mapa;
}

/** Só para conferência rápida em testes. */
export function datasNoPeriodo(inicio: string, fim: string): string[] {
  return intervaloDatas(inicio, fim);
}
