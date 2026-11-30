import { addDays, diaDaSemana, diffDays, fimDeSemana, intervaloDatas } from '../common/date-utils';
import { mesmaCompanhia } from '../common/texto';
import {
  FolgaRendicao,
  PreferenciaAntiguidade,
  SistemaFuncao,
  TipoEscala,
} from '../common/enums';

export interface PostoInfo {
  id: number;
  ordem: number;
  abreviacao: string;
}

export interface MilitarInfo {
  id: number;
  nomeGuerra: string;
  postoId: number;
  /** 1 = mais antigo do posto. */
  ordemAntiguidade: number;
  /** Serviço anterior a este dia não conta para a folga dele. */
  folgaDesde?: string | null;
  dataZeroPreta: string | null;
  dataZeroVermelha: string | null;
  dataZeroCorrida: string | null;
  habilitadoMotorista: boolean;
  /** Companhia a que pertence; casa com a companhia da vaga. */
  companhia: string;
  /**
   * Em que escala ESTE militar concorre, quando ele não segue a do serviço.
   *
   * `CORRIDA` faz todo serviço dele contar numa conta só, qualquer que seja o
   * dia; `PRETA_VERMELHA` separa por dia com e sem expediente. Nulo segue o
   * sistema da função, que é o padrão e o que valia antes de isto existir.
   *
   * Quem decide é o sargenteante da companhia dele: dentro da mesma companhia
   * há soldado em rodízio corrido e soldado que só concorre em dia de
   * expediente, e isso não é propriedade do serviço, é do militar.
   */
  sistemaEscala?: SistemaFuncao | null;
  /** A partir deste dia ele não entra mais em escala. Nulo = continua. */
  dataSaida?: string | null;
  /** Funções a que este militar NÃO concorre. Vazio = concorre a todas. */
  funcoesBloqueadas: number[];
  /**
   * Alterações excepcionais que alcançam este militar — dele ou do posto dele.
   * Ver `AlteracaoInfo` e `avaliarAlteracoes`.
   */
  alteracoes?: AlteracaoInfo[];
}

/**
 * Exceção à regra de quem concorre, com prazo.
 *
 * `PROIBE` tira da disputa: o militar em curso de segunda a quinta, quem não
 * entra na vermelha, quem parou de tirar um serviço por um tempo. `PERMITE`
 * acrescenta quem o posto não previa: falta cabo no Natal e os soldados passam
 * a tirar Cabo de Dia.
 *
 * Os filtros em branco significam "todos": sem `funcaoId` vale para qualquer
 * serviço, sem `escalas` para as três escalas, sem `diasSemana` para a semana
 * toda. `dataFim` nulo é sem prazo.
 */
export interface AlteracaoInfo {
  tipo: 'PROIBE' | 'PERMITE';
  /**
   * `true` quando a alteração nomeia o militar; `false` quando vale para o
   * posto inteiro. A diferença importa no bloqueio individual: liberar o
   * militar pelo nome vence o bloqueio dele, liberar o posto não.
   */
  nominal?: boolean;
  funcaoId?: number | null;
  escalas?: TipoEscala[] | null;
  diasSemana?: number[] | null;
  dataInicio: string;
  dataFim?: string | null;
}

/** A alteração alcança este serviço, nesta escala, neste dia? */
function alteracaoAlcanca(
  a: AlteracaoInfo,
  funcaoId: number,
  tipo: TipoEscala,
  data: string,
): boolean {
  if (a.dataInicio > data) return false;
  if (a.dataFim && data > a.dataFim) return false;
  if (a.funcaoId != null && a.funcaoId !== funcaoId) return false;
  if (a.escalas?.length && !a.escalas.includes(tipo)) return false;
  if (a.diasSemana?.length && !a.diasSemana.includes(diaDaSemana(data))) return false;
  return true;
}

/**
 * O que as alterações dizem sobre este militar neste serviço.
 *
 * `proibido` manda em qualquer caso — é a restrição, e restrição não se fura
 * por conveniência. `permitido` só serve para dispensar a conferência de posto.
 */
export function avaliarAlteracoes(
  m: MilitarInfo,
  funcaoId: number,
  tipo: TipoEscala,
  data: string,
): { proibido: boolean; permitido: boolean; permitidoNominal: boolean } {
  let proibido = false;
  let permitido = false;
  let permitidoNominal = false;
  for (const a of m.alteracoes ?? []) {
    if (!alteracaoAlcanca(a, funcaoId, tipo, data)) continue;
    if (a.tipo === 'PROIBE') {
      proibido = true;
    } else {
      permitido = true;
      if (a.nominal) permitidoNominal = true;
    }
  }
  return { proibido, permitido, permitidoNominal };
}

export interface FuncaoInfo {
  id: number;
  nome: string;
  sistema: SistemaFuncao;
  ordem: number;
  exigeHabilitacao: boolean;
  preferenciaAntiguidade: PreferenciaAntiguidade;
  /** Dias livres exigidos só nesta função; nulo usa o valor geral. */
  intervaloMinimo?: number | null;
  /**
   * Esta função exige militar **mais antigo** que o escalado na função
   * apontada, no mesmo dia.
   *
   * É hierarquia de serviço, não preferência: o Sargento de Dia comanda o
   * Comandante da Guarda, e o Cabo de Dia o Cabo da Guarda — pôr um moderno
   * mandando no antigo é erro de escala, não um detalhe estético.
   *
   * Vale para a geração automática. Troca de serviço lançada depois pode
   * desfazer a ordem, e aí é decisão de quem trocou: a conferência avisa,
   * mas não impede.
   */
  maisAntigoQueFuncaoId?: number | null;
  /**
   * `false` tira a função do sistema de folga por inteiro: ela não é gerada
   * automaticamente, não zera folga e não conta para o intervalo. É o caso do
   * Anotador, escolhido à mão.
   */
  contaFolga?: boolean;
  /**
   * Dias em que a função ocorre, quando ela não é de todo dia. Serviço externo
   * cai em poucas datas do mês, então o brigada marca os dias em vez de deixar
   * o sistema escalar sempre e apagar o resto.
   *
   * `undefined`/`null` = ocorre todo dia (o padrão). Lista vazia = não ocorre
   * em dia nenhum, que é como se desliga o serviço sem apagar a configuração.
   */
  diasMarcados?: string[] | null;
  /**
   * Períodos que ligam ou desligam o serviço:
   *   SUSPENSO — não ocorre entre as duas datas (efetivo em operação, reforma);
   *   SOMENTE  — só ocorre dentro dos períodos declarados (o Auxiliar do Cabo
   *              da Guarda, que existe apenas em época de curso).
   */
  periodos?: { tipo: 'SUSPENSO' | 'SOMENTE'; dataInicio: string; dataFim: string }[];
}

/**
 * A função ocorre neste dia?
 *
 * A leitura é: suspensão sempre ganha; depois, se a função declara *quando*
 * ocorre — por dias marcados ou por período SOMENTE —, ela só ocorre no que
 * foi declarado; sem declaração nenhuma, ocorre todo dia.
 */
export function ocorreNoDia(funcao: FuncaoInfo, data: string): boolean {
  const periodos = funcao.periodos ?? [];
  const cobre = (p: { dataInicio: string; dataFim: string }) =>
    p.dataInicio <= data && data <= p.dataFim;

  if (periodos.some((p) => p.tipo === 'SUSPENSO' && cobre(p))) return false;

  const somente = periodos.filter((p) => p.tipo === 'SOMENTE');
  const temDiasMarcados = funcao.diasMarcados != null;
  if (!temDiasMarcados && !somente.length) return true;

  return (
    (funcao.diasMarcados ?? []).includes(data) || somente.some((p) => cobre(p))
  );
}

export interface VagaInfo {
  funcaoId: number;
  /**
   * Postos que podem preencher esta vaga. A quantidade é da função, não do
   * posto: a sentinela é sempre 9, e quem tira pode ser Sd EV, Sd EP ou uma
   * mistura, conforme o que estiver marcado aqui.
   */
  postoIds: number[];
  qtdPreta: number;
  qtdVermelha: number;
  qtdCorrida: number;
  /** Companhia responsável. Ausente ou vazio = qualquer um do posto concorre. */
  companhia?: string;
  /**
   * Dias da semana em que a linha vale, 0 = domingo. Ausente/vazio = todos.
   * É o que permite a divisão por companhia mudar de um dia para o outro.
   */
  diasSemana?: number[] | null;
  /**
   * Quantidade dos dias de `diasSemana`, qualquer que seja o tipo do dia.
   * Ausente faz a linha usar as quantidades por tipo acima.
   */
  qtd?: number | null;
}

/** Cota diferente num dia específico, para o dia que fugiu do padrão semanal. */
export interface ExcecaoVagaInfo {
  funcaoId: number;
  /** Vazio = a linha "qualquer companhia". */
  companhia: string;
  data: string;
  qtd: number;
}

export interface DispensaInfo {
  militarId: number;
  dataInicio: string;
  dataFim: string;
  /**
   * Ao voltar, o militar tem de se apresentar antes de entrar em escala. A
   * apresentação só acontece em dia de expediente, e ele só concorre no dia
   * seguinte ao dela. Ver `fimDaIndisponibilidade`.
   */
  aguardaApresentacao?: boolean;
  /**
   * Ele já não tira serviço no dia **anterior** ao início. Ver
   * `inicioDaIndisponibilidade`.
   */
  dispensaDiaAnterior?: boolean;
}

/**
 * Primeiro dia em que o militar já não entra em escala.
 *
 * Normalmente é o próprio início da dispensa. Com `dispensaDiaAnterior`, a
 * véspera entra também: quem viaja no dia anterior não pode pegar serviço na
 * noite antes de sair.
 */
export function inicioDaIndisponibilidade(d: {
  dataInicio: string;
  dispensaDiaAnterior?: boolean;
}): string {
  return d.dispensaDiaAnterior ? addDays(d.dataInicio, -1) : d.dataInicio;
}

/**
 * Último dia em que o militar ainda está fora da escala, contando a
 * apresentação.
 *
 * Sem apresentação a conta é direta: ele volta no dia seguinte ao fim. Com
 * apresentação, ela só ocorre em dia de escala preta (de expediente) e ele
 * ainda não entra em escala nesse dia — entra no seguinte.
 *
 * Quatro dias de folga de terça a sexta: sábado e domingo não têm expediente,
 * ele se apresenta na segunda e volta a poder tirar serviço na terça.
 */
/**
 * Este serviço conta para a folga **dele**?
 *
 * Só não conta quando é anterior ao marco de recontagem do militar — o que a
 * promoção com folga resetada grava. Para intervalo mínimo e para o total do
 * ano, todo serviço continua contando: a pergunta aqui é só sobre a folga.
 */
export function contaParaFolga(
  militar: { folgaDesde?: string | null },
  servico: { data: string },
): boolean {
  return !militar.folgaDesde || servico.data >= militar.folgaDesde;
}

export function fimDaIndisponibilidade(
  d: { dataFim: string; aguardaApresentacao?: boolean },
  diasTipo: Record<string, TipoEscala>,
): string {
  if (!d.aguardaApresentacao) return d.dataFim;
  let apresentacao = addDays(d.dataFim, 1);
  // O teto evita laço infinito se o calendário vier inteiro vermelho; 31 dias
  // é muito mais do que qualquer sequência real de feriados.
  for (let i = 0; i < 31 && tipoDoDia(apresentacao, diasTipo) !== 'PRETA'; i++) {
    apresentacao = addDays(apresentacao, 1);
  }
  // No dia em que se apresenta ele ainda não entra em escala.
  return apresentacao;
}

/**
 * Quem gasta a folga de um serviço. **A** regra, num lugar só — a folga é o
 * coração da escala, e cada lugar que a derivasse por conta própria seria uma
 * chance de divergir.
 *
 * Pode ser mais de um: na rendição, o brigada decide se a folga fica com o
 * titular, vai para quem rendeu, ou conta para os dois.
 */
export function donosDaFolga(e: {
  militarId?: number | null;
  militarFolgaId?: number | null;
  militarRendicaoId?: number | null;
  folgaRendicao?: FolgaRendicao | null;
}): number[] {
  // Numa troca, quem gasta a folga é o titular, não quem aparece na tabela.
  const titular = e.militarFolgaId ?? e.militarId ?? null;
  const rendeu = e.militarRendicaoId ?? null;
  if (!rendeu) return titular === null ? [] : [titular];
  // Sem a escolha declarada, a folga fica com quem a vaga era: é o padrão
  // conservador, e o que valia antes de a rendição existir.
  const politica = e.folgaRendicao ?? 'TITULAR';
  if (politica === 'RENDICAO') return [rendeu];
  if (politica === 'AMBOS') {
    return titular === null || titular === rendeu ? [rendeu] : [titular, rendeu];
  }
  return titular === null ? [] : [titular];
}

/** Quem está ocupado por este serviço e não pode pegar outro no mesmo dia. */
export function ocupadosPor(e: {
  militarId?: number | null;
  militarFolgaId?: number | null;
  militarRendicaoId?: number | null;
}): number[] {
  const ids = [e.militarId, e.militarFolgaId, e.militarRendicaoId];
  return [...new Set(ids.filter((x): x is number => x !== null && x !== undefined))];
}

export interface ServicoInfo {
  data: string;
  funcaoId: number;
  /**
   * Quem efetivamente tira o serviço e aparece na tabela. Nulo quando a vaga
   * foi preenchida com texto livre ("A Cargo da 3ª Cia"): ela conta como
   * ocupada, mas não zera folga de ninguém.
   */
  militarId: number | null;
  /**
   * Troca de serviço: de quem é a folga. Quando um militar ocupa o lugar de
   * outro, quem aparece na tabela é o substituto, mas a folga é zerada no
   * titular. `null` significa que não houve troca.
   */
  militarFolgaId?: number | null;
  /** Rendição: quem assumiu o serviço no meio do dia. */
  militarRendicaoId?: number | null;
  /** Para quem a folga conta quando houve rendição. Ver `donosDaFolga`. */
  folgaRendicao?: FolgaRendicao | null;
  /**
   * `false` quando o serviço é de uma função fora do sistema de folga: ele
   * ocupa o militar no dia, mas não zera folga nem conta para o intervalo.
   */
  contaFolga?: boolean;
  postoId: number;
  /** Companhia da vaga que este serviço ocupa. */
  companhia?: string;
  tipoEscala: TipoEscala;
  zeraFolga: boolean;
}

export interface NovaEscalacao {
  data: string;
  funcaoId: number;
  militarId: number;
  postoId: number;
  companhia: string;
  tipoEscala: TipoEscala;
}

export interface Alerta {
  data: string;
  funcaoId: number;
  funcaoNome: string;
  /** Postos que podiam preencher a vaga. */
  postoIds: number[];
  /** Como aparece na tela: "Sd EP / Sd EV". */
  postoAbrev: string;
  /** Companhia responsável pela vaga, quando houver divisão. */
  companhia: string;
  faltando: number;
  motivo: string;
}

export interface EntradaGeracao {
  inicio: string;
  fim: string;
  postos: PostoInfo[];
  militares: MilitarInfo[];
  funcoes: FuncaoInfo[];
  vagas: VagaInfo[];
  /** Cotas trocadas em dias específicos; vencem o padrão da vaga naquele dia. */
  excecoesVaga?: ExcecaoVagaInfo[];
  dispensas: DispensaInfo[];
  /** Exceções de calendário: 'YYYY-MM-DD' -> PRETA | VERMELHA. */
  diasTipo: Record<string, TipoEscala>;
  /** Serviços anteriores a `inicio`: semeiam a contagem de folga. */
  historico: ServicoInfo[];
  /** Serviços dentro da janela que devem ser mantidos (manuais / travados). */
  preservadas: ServicoInfo[];
  /** Dias livres desejados entre dois serviços (requisito 7). Padrão 2. */
  intervaloMinimo: number;
}

export interface ResultadoGeracao {
  novas: NovaEscalacao[];
  /** Vagas que não foi possível preencher. */
  vagasEmAberto: Alerta[];
  /** Vagas preenchidas violando o intervalo mínimo desejado. */
  intervalosRelaxados: Alerta[];
}

type Folgas = Record<TipoEscala, string | null>;

/**
 * Quantos lançamentos já existentes no dia servem a esta vaga. Como a vaga
 * aceita vários postos, a conta é por função + companhia + posto elegível.
 */
function contarPreenchidas(
  doDia: ServicoInfo[],
  funcaoId: number,
  companhia: string,
  postoIds: number[],
): number {
  return doDia.filter(
    (s) =>
      s.funcaoId === funcaoId &&
      (s.companhia ?? '').toLowerCase() === companhia.toLowerCase() &&
      postoIds.includes(s.postoId),
  ).length;
}

/** Tipo de escala de um dia: a exceção manda; sem exceção, fim de semana é vermelha. */
export function tipoDoDia(data: string, diasTipo: Record<string, TipoEscala>): TipoEscala {
  const excecao = diasTipo[data];
  if (excecao === 'PRETA' || excecao === 'VERMELHA') return excecao;
  return fimDeSemana(data) ? 'VERMELHA' : 'PRETA';
}

/**
 * Dias de folga de uma escala entre duas datas — **contados na própria escala**.
 *
 * É assim que a tropa conta, e era assim na planilha de parede: quem tirou
 * serviço numa quinta tem 1 dia de folga preta na sexta, não 1 e depois 3 na
 * segunda. Sábado e domingo não entram na conta da preta; dia de expediente não
 * entra na conta da vermelha. Na corrida todo dia conta, então ela coincide com
 * a diferença de calendário.
 *
 * O dia do próprio serviço não conta: a contagem é do dia seguinte até `ate`.
 *
 * Isto é só a **apresentação** da folga. O que ordena a fila continua sendo a
 * data do último serviço, e a ordem é a mesma: quem serviu mais cedo tem mais
 * dias da escala acumulados, qualquer que seja a unidade.
 */
export function diasDeFolgaNaEscala(
  ultimoServico: string,
  ate: string,
  tipo: TipoEscala,
  diasTipo: Record<string, TipoEscala>,
): number {
  const total = diffDays(ultimoServico, ate);
  if (total <= 0) return 0;
  if (tipo === 'CORRIDA') return total;
  let conta = 0;
  for (let i = 1; i <= total; i++) {
    if (tipoDoDia(addDays(ultimoServico, i), diasTipo) === tipo) conta++;
  }
  return conta;
}

/**
 * O inverso de `diasDeFolgaNaEscala`: a data que, contada até `ate`, dá
 * exatamente `dias` de folga **naquela escala**.
 *
 * É o que o brigada informa quando corrige à mão — "este militar está com 5 de
 * folga preta hoje" — e tem de ser o inverso exato da conta que a tela mostra.
 * Subtrair dias de calendário, como era antes, devolvia outro número na tela:
 * 5 dias de calendário para trás caem num fim de semana e viram 3 de folga
 * preta. Era por isso que a correção "não atualizava".
 *
 * O teto de 3650 voltas evita laço se o calendário vier inteiro de um tipo.
 */
export function dataComFolgaDeEscala(
  dias: number,
  ate: string,
  tipo: TipoEscala,
  diasTipo: Record<string, TipoEscala>,
): string {
  if (dias <= 0) return ate;
  if (tipo === 'CORRIDA') return addDays(ate, -dias);
  // Recua um dia por vez. Cada passo traz o dia que estava em `data` para
  // DENTRO do intervalo (data, ate] — é esse dia que conta, e é o que faz a
  // conta fechar também quando `ate` não é um dia daquela escala (pedir folga
  // preta num sábado, por exemplo).
  let data = ate;
  let contados = 0;
  for (let i = 0; i < 3650 && contados < dias; i++) {
    if (tipoDoDia(data, diasTipo) === tipo) contados++;
    data = addDays(data, -1);
  }
  return data;
}

/** Escala efetiva de uma função num dia: função corrida ignora o calendário (requisito 17). */
export function tipoEscalaDaFuncao(
  funcao: FuncaoInfo,
  data: string,
  diasTipo: Record<string, TipoEscala>,
): TipoEscala {
  return funcao.sistema === 'CORRIDA' ? 'CORRIDA' : tipoDoDia(data, diasTipo);
}

/**
 * A escala em que ESTE militar concorre neste dia — qual das três contas de
 * folga dele é olhada e qual será zerada.
 *
 * O militar manda; o serviço é o padrão. Sem a escolha do militar, cai no
 * sistema da função, que é como funcionava antes de a escolha existir.
 */
export function tipoEscalaDoMilitar(
  militar: Pick<MilitarInfo, 'sistemaEscala'>,
  tipoDaFuncao: TipoEscala,
  data: string,
  diasTipo: Record<string, TipoEscala>,
): TipoEscala {
  if (militar.sistemaEscala === 'CORRIDA') return 'CORRIDA';
  if (militar.sistemaEscala === 'PRETA_VERMELHA') return tipoDoDia(data, diasTipo);
  return tipoDaFuncao;
}

/** Chave das exceções de cota: função + companhia + data. */
export function chaveExcecaoVaga(funcaoId: number, companhia: string, data: string): string {
  return `${funcaoId}:${(companhia ?? '').toLowerCase()}:${data}`;
}

/** Índice das exceções, para consulta por chave dentro dos laços. */
export function indexarExcecoesVaga(lista: ExcecaoVagaInfo[]): Map<string, number> {
  const mapa = new Map<string, number>();
  for (const e of lista) {
    mapa.set(chaveExcecaoVaga(e.funcaoId, e.companhia ?? '', e.data), e.qtd);
  }
  return mapa;
}

/**
 * Quantos esta linha pede neste dia. **A regra de cota do sistema** — toda tela
 * que mostra "previsto" tem de passar por aqui, ou mostra número diferente do
 * que a geração usa.
 *
 * Em ordem:
 *
 * 1. **Exceção de data** vence tudo, inclusive para zerar: "neste dia a 2ª Cia
 *    não põe ninguém" é informação, não ausência de cota.
 * 2. Com `diasSemana`, a cota é `qtd` nos dias declarados e **zero** nos
 *    outros, qualquer que seja o tipo do dia — é o que permite repartir
 *    companhia por dia da semana.
 * 3. Sem `diasSemana`, a cota vem do tipo do dia, como antes: segue o
 *    calendário sozinha, então feriado no meio da semana já puxa a cota de dia
 *    sem expediente.
 */
export function cotaDaVaga(
  vaga: VagaInfo,
  tipo: TipoEscala,
  data: string,
  excecoes?: Map<string, number>,
): number {
  const trocada = excecoes?.get(chaveExcecaoVaga(vaga.funcaoId, vaga.companhia ?? '', data));
  if (trocada !== undefined) return trocada;
  if (vaga.diasSemana?.length) {
    return vaga.diasSemana.includes(diaDaSemana(data)) ? (vaga.qtd ?? 0) : 0;
  }
  if (tipo === 'CORRIDA') return vaga.qtdCorrida;
  return tipo === 'PRETA' ? vaga.qtdPreta : vaga.qtdVermelha;
}

/**
 * Monta a escala do período, em ordem cronológica.
 *
 * Função pura: recebe o retrato do banco e devolve as escalações a inserir, sem
 * tocar em I/O. É o que permite testá-la isoladamente.
 *
 * O preenchimento de cada dia é feito por grupo (posto + tipo de escala), em
 * duas fases, porque as duas perguntas têm critérios diferentes:
 *
 *   Fase A — QUEM entra de serviço hoje: o mais folgado naquela escala
 *            (requisitos 5, 19 e 22), respeitando dispensa, intervalo mínimo
 *            e as funções a que o militar concorre.
 *   Fase B — EM QUAL FUNÇÃO cada um fica: dentro do conjunto já escalado, a
 *            habilitação e a antiguidade decidem (requisito 28). O Sd mais
 *            antigo habilitado vira motorista; nos dias em que ele folga, outro
 *            habilitado dirige. Ninguém é puxado para o serviço só por ser
 *            antigo — isso continua sendo decidido pela folga.
 */
export function planejar(entrada: EntradaGeracao): ResultadoGeracao {
  const {
    inicio,
    fim,
    postos,
    militares,
    funcoes,
    vagas,
    excecoesVaga = [],
    dispensas,
    diasTipo,
    historico,
    preservadas,
    intervaloMinimo,
  } = entrada;

  const postoPorId = new Map(postos.map((p) => [p.id, p]));
  const militaresPorPosto = new Map<number, MilitarInfo[]>();
  for (const m of militares) {
    const lista = militaresPorPosto.get(m.postoId);
    if (lista) lista.push(m);
    else militaresPorPosto.set(m.postoId, [m]);
  }

  const vagasPorFuncao = new Map<number, VagaInfo[]>();
  for (const v of vagas) {
    const lista = vagasPorFuncao.get(v.funcaoId);
    if (lista) lista.push(v);
    else vagasPorFuncao.set(v.funcaoId, [v]);
  }

  const dispensasPorMilitar = new Map<number, DispensaInfo[]>();
  for (const d of dispensas) {
    const lista = dispensasPorMilitar.get(d.militarId);
    if (lista) lista.push(d);
    else dispensasPorMilitar.set(d.militarId, [d]);
  }

  // Estado de folga: última data em que cada militar zerou cada escala.
  const ultimoZero = new Map<number, Folgas>();
  // Último serviço de qualquer natureza: base do intervalo mínimo (requisito 7).
  const ultimoServico = new Map<number, string>();

  const marcoDaFolga = new Map<number, string | null>();
  for (const m of militares) {
    ultimoZero.set(m.id, {
      PRETA: m.dataZeroPreta,
      VERMELHA: m.dataZeroVermelha,
      CORRIDA: m.dataZeroCorrida,
    });
    marcoDaFolga.set(m.id, m.folgaDesde ?? null);
  }

  const registrar = (s: ServicoInfo) => {
    // Função fora do sistema de folga (Anotador): nem zera, nem conta intervalo.
    if (s.contaFolga === false) return;
    // Quem conta é quem gasta a folga: o titular numa troca, e um, outro ou os
    // dois numa rendição. Vaga de texto livre não tem folga para zerar.
    for (const dono of donosDaFolga(s)) {
      const marco = marcoDaFolga.get(dono) ?? null;
      // Serviço anterior ao marco não conta para a FOLGA dele; para o intervalo
      // mínimo conta sempre, porque ele tirou o serviço de verdade.
      if (s.zeraFolga && (!marco || s.data >= marco)) {
        const folgas = ultimoZero.get(dono);
        if (folgas) {
          const atual = folgas[s.tipoEscala];
          if (!atual || s.data > atual) folgas[s.tipoEscala] = s.data;
        }
      }
      const ult = ultimoServico.get(dono);
      if (!ult || s.data > ult) ultimoServico.set(dono, s.data);
    }
  };

  // Semeia o estado com o histórico anterior à janela de geração.
  for (const s of [...historico].sort((a, b) => (a.data < b.data ? -1 : 1))) registrar(s);

  const preservadasPorDia = new Map<string, ServicoInfo[]>();
  for (const s of preservadas) {
    const lista = preservadasPorDia.get(s.data);
    if (lista) lista.push(s);
    else preservadasPorDia.set(s.data, [s]);
  }

  const funcoesOrdenadas = [...funcoes].sort((a, b) => a.ordem - b.ordem || a.id - b.id);
  const novas: NovaEscalacao[] = [];
  const vagasEmAberto: Alerta[] = [];
  const intervalosRelaxados: Alerta[] = [];

  const dispensado = (militarId: number, data: string): boolean => {
    const lista = dispensasPorMilitar.get(militarId);
    if (!lista) return false;
    return lista.some(
      (d) =>
        inicioDaIndisponibilidade(d) <= data && data <= fimDaIndisponibilidade(d, diasTipo),
    );
  };

  const folgaEm = (militarId: number, tipo: TipoEscala, data: string): number => {
    const zero = ultimoZero.get(militarId)?.[tipo] ?? null;
    return zero ? diffDays(zero, data) : Number.POSITIVE_INFINITY;
  };

  /** O militar pode preencher esta vaga? */
  const concorre = (
    m: MilitarInfo,
    item: { funcao: FuncaoInfo; companhia: string; postoIds: number[] },
    data: string,
    tipo: TipoEscala,
  ): boolean => {
    const { proibido, permitido, permitidoNominal } = avaliarAlteracoes(
      m,
      item.funcao.id,
      tipo,
      data,
    );
    // Proibição excepcional tira da disputa seja qual for o resto.
    if (proibido) return false;
    // Posto fora da lista da vaga não concorre — salvo permissão com prazo.
    if (!item.postoIds.includes(m.postoId) && !permitido) return false;
    if (item.funcao.exigeHabilitacao && !m.habilitadoMotorista) return false;
    // Bloqueio individual do militar. Uma permissão que o nomeia vence o
    // bloqueio — é mais recente e mais específica. Permissão do posto inteiro
    // não vence: quem foi tirado nome por nome continua fora.
    if (m.funcoesBloqueadas.includes(item.funcao.id) && !permitidoNominal) return false;
    // Vaga a cargo de uma companhia só aceita militar daquela companhia.
    if (item.companhia && !mesmaCompanhia(m.companhia, item.companhia)) return false;
    return true;
  };

  const nomeDosPostos = (ids: number[]) =>
    ids.map((id) => postoPorId.get(id)?.abreviacao ?? String(id)).join(' / ');

  const alerta = (
    data: string,
    funcao: FuncaoInfo,
    postoIds: number[],
    companhia: string,
    faltando: number,
    motivo: string,
  ): Alerta => ({
    data,
    funcaoId: funcao.id,
    funcaoNome: funcao.nome,
    postoIds,
    postoAbrev: nomeDosPostos(postoIds),
    companhia,
    faltando,
    motivo,
  });

  /**
   * Antiguidade comparável entre postos diferentes: primeiro a hierarquia do
   * posto, depois a antiguidade dentro dele. Sem isto, o "3º da lista" de um
   * posto seria comparado com o "3º" de outro, que não quer dizer nada.
   */
  const antiguidade = (m: MilitarInfo): [number, number] => [
    postoPorId.get(m.postoId)?.ordem ?? 999,
    m.ordemAntiguidade,
  ];
  const compararAntiguidade = (a: MilitarInfo, b: MilitarInfo): number => {
    const [pa, aa] = antiguidade(a);
    const [pb, ab] = antiguidade(b);
    return pa - pb || aa - ab || a.id - b.id;
  };

  const excecaoPorChave = indexarExcecoesVaga(excecoesVaga);

  for (const data of intervaloDatas(inicio, fim)) {
    const doDia = preservadasPorDia.get(data) ?? [];
    // Sai da disputa tanto quem aparece na tabela quanto o titular da folga:
    // nenhum dos dois pode ser pego de novo no mesmo dia.
    const ocupados = new Set<number>();
    for (const s of doDia) for (const id of ocupadosPor(s)) ocupados.add(id);
    // Vagas já tomadas por escalações preservadas, por função+posto.


    // Agrupa as vagas pendentes do dia por posto + tipo de escala. A folga só é
    // comparável dentro do mesmo tipo, por isso ele entra na chave do grupo.
    interface Item {
      funcao: FuncaoInfo;
      faltam: number;
      /** Companhia responsável pela vaga; vazio quando não há divisão. */
      companhia: string;
      /** Postos que podem preencher esta vaga. */
      postoIds: number[];
    }
    // O grupo é só o tipo de escala: a folga só é comparável dentro dele, e é
    // ele que permite distribuir motorista, plantão e sentinela entre quem já
    // está de serviço. Posto e companhia entram como filtro de cada vaga.
    const grupos = new Map<TipoEscala, { tipo: TipoEscala; itens: Item[] }>();
    for (const funcao of funcoesOrdenadas) {
      // Função fora da folga é preenchida só à mão: não há critério de folga
      // para o algoritmo escolher alguém, então ela é simplesmente pulada.
      if (funcao.contaFolga === false) continue;
      // Função de dia marcado só entra nas datas que ela declara.
      if (!ocorreNoDia(funcao, data)) continue;
      const tipo = tipoEscalaDaFuncao(funcao, data, diasTipo);
      for (const vaga of vagasPorFuncao.get(funcao.id) ?? []) {
        const companhia = vaga.companhia ?? '';
        const alvo = cotaDaVaga(vaga, tipo, data, excecaoPorChave);
        if (alvo <= 0) continue;
        const postoIds = vaga.postoIds ?? [];
        if (!postoIds.length) continue; // vaga sem posto elegível não escala ninguém
        const faltam = alvo - contarPreenchidas(doDia, funcao.id, companhia, postoIds);
        if (faltam <= 0) continue;
        const grupo = grupos.get(tipo) ?? { tipo, itens: [] };
        grupo.itens.push({ funcao, faltam, companhia, postoIds });
        grupos.set(tipo, grupo);
      }
    }

    const criadasHoje: ServicoInfo[] = [];

    /**
     * A escala de cada militar neste dia. O grupo é formado pelo tipo da
     * função — é ele que diz quantas vagas o dia tem —, mas qual conta de
     * folga olhar é do militar: na mesma vaga pode disputar quem está em
     * rodízio corrido e quem concorre só em dia de expediente.
     */
    const tipoDe = (m: MilitarInfo, tipoDaFuncao: TipoEscala) =>
      tipoEscalaDoMilitar(m, tipoDaFuncao, data, diasTipo);
    const folgaDe = (m: MilitarInfo, tipoDaFuncao: TipoEscala) =>
      folgaEm(m.id, tipoDe(m, tipoDaFuncao), data);

    for (const grupo of grupos.values()) {
      const disponiveis = militares
        // Quem já saiu da OM não entra em escala nova; o histórico dele fica.
        .filter((m) => !m.dataSaida || data < m.dataSaida)
        .filter((m) => !ocupados.has(m.id) && !dispensado(m.id, data))
        .sort((a, b) => {
          const fa = folgaDe(a, grupo.tipo);
          const fb = folgaDe(b, grupo.tipo);
          if (fa !== fb) return fb - fa; // mais folgado primeiro
          // Requisito 24: empate de folga vai para o mais moderno.
          return -compararAntiguidade(a, b);
        });

      // Função mais restrita primeiro: garante que motorista não perca o único
      // habilitado disponível para uma sentinela qualquer.
      const itens = [...grupo.itens].sort((a, b) => {
        const ea = disponiveis.filter((m) => concorre(m, a, data, tipoDe(m, grupo.tipo))).length;
        const eb = disponiveis.filter((m) => concorre(m, b, data, tipoDe(m, grupo.tipo))).length;
        return ea - eb || a.funcao.ordem - b.funcao.ordem || a.funcao.id - b.funcao.id;
      });

      // A mesma função pode ter mais de um item no grupo, um por companhia
      // responsável, então a chave do arranjo precisa dos dois.
      const chaveItem = (item: Item) =>
        `${item.funcao.id}:${item.companhia}:${[...item.postoIds].sort((a, b) => a - b).join('-')}`;

      // ---------------------------------------------------------------- Fase A
      const usados = new Set<number>();
      const faseA = new Map<string, MilitarInfo[]>();
      for (const item of itens) {
        // A folga manda em quem entra; o desempate segue a preferência da função
        // (motorista empatado em folga vai para o mais antigo), e sem preferência
        // declarada cai no padrão do requisito 24: o mais moderno.
        const candidatos = disponiveis
          .filter((m) => !usados.has(m.id) && concorre(m, item, data, tipoDe(m, grupo.tipo)))
          .sort((a, b) => {
            const fa = folgaDe(a, grupo.tipo);
            const fb = folgaDe(b, grupo.tipo);
            if (fa !== fb) return fb - fa;
            if (item.funcao.preferenciaAntiguidade === 'ANTIGO') {
              return compararAntiguidade(a, b);
            }
            return -compararAntiguidade(a, b);
          });
        const escolhidos: MilitarInfo[] = [];
        const jaEscolhido = new Set<number>();
        let relaxados = 0;
        const gapDe = (m: MilitarInfo) => {
          const ult = ultimoServico.get(m.id);
          return ult ? diffDays(ult, data) : Number.POSITIVE_INFINITY;
        };
        // A função pode exigir um intervalo próprio, menor ou maior que o geral.
        const intervaloDaFuncao = item.funcao.intervaloMinimo ?? intervaloMinimo;
        const gapDesejado = intervaloDaFuncao + 1;

        while (escolhidos.length < item.faltam) {
          const restantes = candidatos.filter((m) => !jaEscolhido.has(m.id));
          if (!restantes.length) break;

          // `restantes` já vem ordenado por folga, então o primeiro que
          // satisfaz o intervalo é o melhor candidato "limpo".
          const melhorLivre = restantes.find((m) => gapDe(m) >= gapDesejado);

          let escolhido: MilitarInfo | undefined;
          let relaxou = false;
          if (melhorLivre) {
            escolhido = melhorLivre;
          } else {
            // Ninguém cumpre o intervalo: pega quem está mais perto de cumprir,
            // desempatando pela folga, para não deixar o posto vazio.
            escolhido = [...restantes].sort(
              (a, b) =>
                gapDe(b) - gapDe(a) ||
                folgaDe(b, grupo.tipo) - folgaDe(a, grupo.tipo),
            )[0];
            relaxou = true;
          }
          if (!escolhido) break;

          escolhidos.push(escolhido);
          jaEscolhido.add(escolhido.id);
          if (relaxou) relaxados++;
        }

        for (const m of escolhidos) usados.add(m.id);
        faseA.set(chaveItem(item), escolhidos);

        if (relaxados > 0) {
          intervalosRelaxados.push(
            alerta(
              data,
              item.funcao,
              item.postoIds,
              item.companhia,
              relaxados,
              `${relaxados} militar(es) escalado(s) com menos de ${intervaloDaFuncao} dia(s) de intervalo — efetivo insuficiente`,
            ),
          );
        }
        if (escolhidos.length < item.faltam) {
          vagasEmAberto.push(
            alerta(
              data,
              item.funcao,
              item.postoIds,
              item.companhia,
              item.faltam - escolhidos.length,
              item.companhia
                ? `Sem militares da ${item.companhia} disponíveis (efetivo, dispensas, habilitação ou já escalados no dia)`
                : 'Sem militares disponíveis (efetivo, dispensas, habilitação ou já escalados no dia)',
            ),
          );
        }
      }

      // ---------------------------------------------------------------- Fase B
      // Redistribui o mesmo conjunto entre as funções por habilitação e
      // antiguidade. Como a fase A já provou que existe arranjo viável, qualquer
      // falha aqui faz cair de volta no arranjo dela.
      const conjunto = [...faseA.values()].flat();
      const porId = new Map(conjunto.map((m) => [m.id, m]));
      const livres = new Set(conjunto.map((m) => m.id));
      const faseB = new Map<string, MilitarInfo[]>();
      let viavel = true;

      for (const item of itens) {
        const alvo = (faseA.get(chaveItem(item)) ?? []).length;
        if (alvo === 0) {
          faseB.set(chaveItem(item), []);
          continue;
        }
        const candidatos = [...livres]
          .map((id) => porId.get(id)!)
          .filter((m) => concorre(m, item, data, tipoDe(m, grupo.tipo)))
          .sort((a, b) =>
            ordenarPorPreferencia(
              a,
              b,
              item.funcao,
              (m) => folgaDe(m, grupo.tipo),
              compararAntiguidade,
            ),
          );
        if (candidatos.length < alvo) {
          viavel = false;
          break;
        }
        const selecionados = candidatos.slice(0, alvo);
        for (const m of selecionados) livres.delete(m.id);
        faseB.set(chaveItem(item), selecionados);
      }

      const arranjo = viavel ? faseB : faseA;

      // ------------------------------------------- antiguidade entre funções
      //
      // As duas fases escolhem por folga e por antiguidade dentro de cada
      // função, e isso pode deixar o moderno mandando no antigo entre duas
      // funções. Aqui o par é corrigido trocando os dois de lugar, o que não
      // mexe em quem está de serviço nem na folga de ninguém — só em qual
      // posto cada um ocupa.
      for (const itemA of itens) {
        const idB = itemA.funcao.maisAntigoQueFuncaoId;
        if (!idB) continue;
        for (const itemB of itens.filter((i) => i.funcao.id === idB)) {
          const listaA = arranjo.get(chaveItem(itemA)) ?? [];
          const listaB = arranjo.get(chaveItem(itemB)) ?? [];
          // Uma passada por par de vagas basta: cada troca acerta o pior caso
          // (o mais moderno de A contra o mais antigo de B), e o limite
          // impede laço se duas funções se apontarem em círculo.
          for (let volta = 0; volta < listaA.length * listaB.length + 1; volta++) {
            if (!listaA.length || !listaB.length) break;
            const moderno = [...listaA].sort(compararAntiguidade).at(-1)!;
            const antigo = [...listaB].sort(compararAntiguidade)[0];
            if (compararAntiguidade(antigo, moderno) >= 0) break;
            // Trocar só vale se cada um puder tirar o serviço do outro: posto
            // elegível, companhia da vaga, bloqueios e alterações.
            if (
              !concorre(antigo, itemA, data, tipoDe(antigo, grupo.tipo)) ||
              !concorre(moderno, itemB, data, tipoDe(moderno, grupo.tipo))
            ) {
              break;
            }
            listaA[listaA.indexOf(moderno)] = antigo;
            listaB[listaB.indexOf(antigo)] = moderno;
          }
        }
      }

      for (const item of itens) {
        for (const m of arranjo.get(chaveItem(item)) ?? []) {
          ocupados.add(m.id);
          const nova: NovaEscalacao = {
            data,
            funcaoId: item.funcao.id,
            militarId: m.id,
            // Guarda o posto de quem foi escalado, não o da vaga: a vaga pode
            // aceitar mais de um posto.
            postoId: m.postoId,
            companhia: item.companhia,
            // A escala do MILITAR: é a conta de folga dele que este serviço
            // zera, não a do tipo do dia.
            tipoEscala: tipoDe(m, grupo.tipo),
          };
          novas.push(nova);
          criadasHoje.push({ ...nova, militarFolgaId: null, zeraFolga: true });
        }
      }
    }

    // O serviço de hoje só passa a contar a partir de hoje: aplica no fim do dia.
    for (const s of doDia) registrar(s);
    for (const s of criadasHoje) registrar(s);
  }

  return { novas, vagasEmAberto, intervalosRelaxados };
}

/**
 * Requisito 28: dentro do conjunto que já está de serviço, a função puxa para a
 * ponta antiga (motorista, plantão) ou deixa sobrar para os mais modernos
 * (sentinela). Sem preferência declarada, mantém o critério da folga.
 */
function ordenarPorPreferencia(
  a: MilitarInfo,
  b: MilitarInfo,
  funcao: FuncaoInfo,
  /** Folga do militar na escala DELE; cada um pode estar numa conta diferente. */
  folgaDe: (m: MilitarInfo) => number,
  /**
   * Antiguidade comparável **entre postos**: hierarquia primeiro, ordem dentro
   * do posto depois. Comparar `ordemAntiguidade` cru era errado numa vaga que
   * aceita mais de um posto — o "1º da fila" dos Sd EV saía como mais antigo
   * que o "5º" dos 3º Sgt, e `ordemAntiguidade` é numerada dentro de cada
   * posto. É o mesmo comparador que o pareamento por antiguidade usa.
   */
  compararAntiguidade: (x: MilitarInfo, y: MilitarInfo) => number,
): number {
  if (funcao.preferenciaAntiguidade === 'ANTIGO') return compararAntiguidade(a, b);
  if (funcao.preferenciaAntiguidade === 'MODERNO') return compararAntiguidade(b, a);
  const fa = folgaDe(a);
  const fb = folgaDe(b);
  if (fa !== fb) return fb - fa;
  return compararAntiguidade(b, a);
}

/** Folga atual de um militar por escala, derivada das sementes e do histórico. */
export function folgaAtual(
  servicos: ServicoInfo[],
  militar: MilitarInfo,
  referencia: string,
): Record<TipoEscala, { ultimoZero: string | null; dias: number | null }> {
  const base: Record<TipoEscala, string | null> = {
    PRETA: militar.dataZeroPreta,
    VERMELHA: militar.dataZeroVermelha,
    CORRIDA: militar.dataZeroCorrida,
  };
  for (const s of servicos) {
    if (s.contaFolga === false) continue;
    if (!s.zeraFolga || s.data > referencia) continue;
    if (!donosDaFolga(s).includes(militar.id)) continue;
    const atual = base[s.tipoEscala];
    if (!atual || s.data > atual) base[s.tipoEscala] = s.data;
  }
  const out = {} as Record<TipoEscala, { ultimoZero: string | null; dias: number | null }>;
  for (const tipo of ['PRETA', 'VERMELHA', 'CORRIDA'] as TipoEscala[]) {
    const zero = base[tipo];
    out[tipo] = { ultimoZero: zero, dias: zero ? diffDays(zero, referencia) : null };
  }
  return out;
}
