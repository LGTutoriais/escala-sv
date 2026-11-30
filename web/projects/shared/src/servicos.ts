import type { Funcao, Militar } from './tipos';
import { hojeYmd } from './formato';

/**
 * O serviço está ligado hoje?
 *
 * Mesma leitura do servidor (`ocorreNoDia`): suspensão sempre ganha; depois, se
 * a função declara quando ocorre — por dias marcados ou por período "só neste
 * período" —, ocorre apenas no declarado; sem declaração, todo dia.
 */
export function funcaoOcorreEm(f: Funcao, data = hojeYmd()): boolean {
  const periodos = f.periodos ?? [];
  const cobre = (p: { dataInicio: string; dataFim: string }) =>
    p.dataInicio <= data && data <= p.dataFim;

  if (periodos.some((p) => p.tipo === 'SUSPENSO' && cobre(p))) return false;

  const somente = periodos.filter((p) => p.tipo === 'SOMENTE');
  if (!f.somenteDiasMarcados && !somente.length) return true;
  return (f.dias ?? []).includes(data) || somente.some((p) => cobre(p));
}

/** Tem vaga com quantidade, ou seja, alguém é previsto por dia? */
export function funcaoTemVaga(f: Funcao): boolean {
  return (f.vagas ?? []).some(
    (v) => (v.postoIds ?? []).length > 0 && v.qtdPreta + v.qtdVermelha + v.qtdCorrida > 0,
  );
}

/**
 * Serviços que um militar pode tirar hoje.
 *
 * Só entram os que estão de fato ligados: anunciar um serviço desligado — o
 * Auxiliar do Cabo da Guarda fora de época de curso, um plantão suspenso —
 * daria a entender que o militar entra nele, e ele não entra.
 */
export function servicosDoMilitar(
  m: Militar,
  funcoes: Funcao[],
  opcoes: {
    /** Funções liberadas por alteração excepcional, apesar do posto. */
    liberadas?: Set<number>;
    /** Funções impedidas hoje por alteração excepcional. */
    impedidas?: Set<number>;
    /** `true` quando uma alteração impede qualquer serviço. */
    impedeTudo?: boolean;
    data?: string;
  } = {},
): Funcao[] {
  const { liberadas, impedidas, impedeTudo, data } = opcoes;
  const bloqueadas = new Set((m.funcoesBloqueadas ?? []).map((f) => f.id));
  if (impedeTudo) return [];

  return funcoes
    .filter((f) => f.ativo)
    .filter((f) => funcaoTemVaga(f) && funcaoOcorreEm(f, data))
    .filter((f) => !bloqueadas.has(f.id) && !impedidas?.has(f.id))
    .filter(
      (f) =>
        (f.vagas ?? []).some((v) => (v.postoIds ?? []).includes(m.postoId)) ||
        liberadas?.has(f.id),
    )
    .filter((f) => !f.exigeHabilitacao || m.habilitadoMotorista);
}
