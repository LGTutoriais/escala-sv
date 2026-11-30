/** Contratos devolvidos pela API da escala. */

export type TipoEscala = 'PRETA' | 'VERMELHA' | 'CORRIDA';
export type SistemaFuncao = 'PRETA_VERMELHA' | 'CORRIDA';
export type PreferenciaAntiguidade = 'ANTIGO' | 'MODERNO' | 'INDIFERENTE';
export type Papel = 'ADMIN' | 'OPERADOR';

/**
 * Para quem conta a folga quando o serviço foi rendido no meio: o titular, quem
 * rendeu, ou os dois. Espelha `api/src/common/enums.ts`.
 */
export type FolgaRendicao = 'TITULAR' | 'RENDICAO' | 'AMBOS';

/**
 * Funcionalidades que o gerente pode liberar por usuário. Espelha
 * `api/src/common/permissoes.ts` — mexeu numa, mexa na outra.
 */
export type Permissao =
  | 'ESCALA_DIA'
  | 'VISAO_GERAL'
  | 'BAIXAR_ESCALA'
  | 'GERAR_PUBLICAR'
  | 'EFETIVO'
  | 'POSTOS'
  | 'COMPANHIAS'
  | 'FUNCOES'
  | 'RETIRAR_ESCALA'
  | 'ESCALA_MILITAR'
  | 'ALTERACOES'
  | 'CALENDARIO'
  | 'TROCAS'
  | 'SOLICITACOES'
  | 'USUARIOS'
  | 'PARAMETROS'
  | 'BACKUP';

/** O que a API devolve para montar as caixas de seleção da tela de usuários. */
export interface CatalogoPermissoes {
  permissoes: { chave: Permissao; rotulo: string; ajuda: string }[];
  padraoOperador: Permissao[];
}
export type SecaoBI = 'EXTERNA' | 'INTERNA' | 'OCULTA';

export interface Posto {
  id: number;
  nome: string;
  abreviacao: string;
  ordem: number;
  ativo: boolean;
  /**
   * Só o gerente da escala mexe em militar desta graduação — de cabo para
   * cima. O sargenteante responde pelos soldados da companhia dele e pede o
   * resto pela aba de solicitações.
   */
  soGerenteEdita?: boolean;
}

export interface Folga {
  ultimoZero: string | null;
  dias: number | null;
}

export interface Militar {
  id: number;
  nomeGuerra: string;
  nomeCompleto: string;
  companhia: string;
  /**
   * Escala em que ele concorre; nulo segue a do serviço. Quem define no dia a
   * dia é o sargenteante da companhia dele, em tela própria.
   */
  sistemaEscala?: SistemaFuncao | null;
  postoId: number;
  posto?: Posto;
  ordemAntiguidade: number;
  ativo: boolean;
  habilitadoMotorista: boolean;
  funcoesBloqueadas?: { id: number; nome: string }[];
  dataZeroPreta: string | null;
  dataZeroVermelha: string | null;
  dataZeroCorrida: string | null;
  /** A partir deste dia ele não entra mais em escala. */
  dataSaida: string | null;
  observacao: string;
  folgas?: Record<TipoEscala, Folga>;
}

export interface Vaga {
  id?: number;
  /**
   * Postos que podem preencher esta vaga. A quantidade é da função, não do
   * posto: sentinela são 9, e esses 9 podem ser Sd EV, Sd EP ou uma mistura,
   * conforme o que estiver marcado aqui — muda conforme a época do ano.
   */
  postoIds: number[];
  qtdPreta: number;
  qtdVermelha: number;
  qtdCorrida: number;
  /**
   * Dias da semana em que a linha vale, 0 = domingo. Nulo/vazio = todos, e aí
   * valem as quantidades por tipo de dia acima.
   */
  diasSemana?: number[] | null;
  /** Quantidade dos dias de `diasSemana`, qualquer que seja o tipo do dia. */
  qtd?: number | null;
  /** Companhia responsável. Vazio = qualquer um dos postos concorre. */
  companhia: string;
  /** Nome livre da linha, para o brigada se orientar ("Guarda do quartel"). */
  rotulo?: string;
}

export interface Funcao {
  id: number;
  nome: string;
  sistema: SistemaFuncao;
  ordem: number;
  ativo: boolean;
  exigeHabilitacao: boolean;
  preferenciaAntiguidade: PreferenciaAntiguidade;
  /** Dias livres entre serviços só nesta função; nulo usa o valor geral. */
  intervaloMinimo: number | null;
  /**
   * Função cujo escalado deve ser mais **moderno** que o desta, no mesmo dia —
   * é a hierarquia de serviço (Sgt de Dia sobre Cmt da Guarda).
   */
  maisAntigoQueFuncaoId: number | null;
  /** `false` tira a função do sistema de folga: preenchida só à mão. */
  contaFolga: boolean;
  /** Como a função é nomeada no Boletim Interno. */
  rotuloBI: string;
  secaoBI: SecaoBI;
  mostrarVazioBI: boolean;
  ordemBI: number;
  vagas?: Vaga[];
  /**
   * `true` faz a função ocorrer só nas datas de `dias` — é o caso do serviço
   * externo, que cai em poucos dias do mês. Lista vazia com isto ligado
   * significa que ela não ocorre em dia nenhum.
   */
  somenteDiasMarcados?: boolean;
  /** Datas (AAAA-MM-DD) em que a função ocorre, quando não é de todo dia. */
  dias?: string[];
  /**
   * Períodos que ligam ou desligam o serviço: `SUSPENSO` não ocorre no
   * período, `SOMENTE` ocorre apenas dentro dele.
   */
  periodos?: PeriodoFuncao[];
}

export interface Dispensa {
  id: number;
  militarId: number;
  militar?: Militar;
  dataInicio: string;
  dataFim: string;
  motivo: string;
  /**
   * Ao voltar, o militar tem de se apresentar antes de entrar em escala. A
   * apresentação é em dia de expediente e ele só concorre no dia seguinte.
   */
  aguardaApresentacao?: boolean;
  /** Também não tira serviço na véspera: quem viaja no dia anterior. */
  dispensaDiaAnterior?: boolean;
}

export interface DiaCalendario {
  data: string;
  diaSemana: number;
  tipo: TipoEscala;
  padrao: TipoEscala;
  excecao: boolean;
  descricao: string;
  /** Nome do feriado nacional, quando houver. */
  feriado?: string | null;
  feriadoMovel?: boolean;
  /** Feriado nacional que o brigada mandou ter expediente. */
  feriadoCancelado?: boolean;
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

export interface ResultadoAplicar {
  inicio: string;
  fim: string;
  criadas: number;
  preservadas: number;
  publicadas: number;
  publicadoEm: string;
  vagasEmAberto: Alerta[];
  intervalosRelaxados: Alerta[];
}

/** O que a API devolve ao refazer um serviço a partir de um dia. */
export interface ResultadoRegerar {
  funcaoId: number;
  funcao: string;
  inicio: string;
  fim: string;
  /** Lançamentos removidos no período antes de refazer. */
  apagadas: number;
  criadas: number;
  vagasEmAberto: Alerta[];
  intervalosRelaxados: Alerta[];
  /** A função tem par de antiguidade: vale conferir no Painel depois. */
  confiraAntiguidade: boolean;
}

export interface StatusEscala {
  hoje: string;
  titulo: string;
  publicadoEm: string | null;
  /** A escala de trabalho mudou depois da última publicação. */
  pendentePublicacao: boolean;
  escalacoesTrabalho: number;
  escalacoesPublicadas: number;
  ultimoDiaGerado: string | null;
  edicoesManuaisFuturas: number;
  horizonteDias: number;
  intervaloMinimo: number;
}

export interface Escalado {
  id: number;
  /** Nulo quando a vaga foi preenchida com texto livre. */
  militarId: number | null;
  nomeGuerra: string;
  textoLivre: string | null;
  militarFolgaId: number | null;
  /** Rendição: quem assumiu o serviço no meio do dia. */
  militarRendicaoId: number | null;
  nomeRendicao: string;
  /** Para quem a folga conta quando houve rendição. */
  folgaRendicao: FolgaRendicao | null;
  postoId: number;
  postoAbrev: string;
  /** Companhia responsável pela vaga; vazio quando não há divisão. */
  companhia: string;
  /** Este usuário pode mexer neste lançamento? */
  podeEditar: boolean;
  tipoEscala: TipoEscala;
  zeraFolga: boolean;
  origem: 'AUTO' | 'MANUAL';
  travado: boolean;
}

export interface FuncaoDoDia {
  funcaoId: number;
  nome: string;
  sistema: SistemaFuncao;
  exigeHabilitacao: boolean;
  preferenciaAntiguidade: PreferenciaAntiguidade;
  intervaloMinimo: number | null;
  contaFolga: boolean;
  /** Serviço de ocorrência eventual, preenchido só nos dias marcados. */
  somenteDiasMarcados: boolean;
  /** `false` = função eventual que não acontece nesta data. */
  ocorreHoje: boolean;
  tipoEscala: TipoEscala;
  podeEditar: boolean;
  vagas: {
    id: number;
    postoIds: number[];
    /** "Sd EP / Sd EV" — os postos elegíveis desta linha. */
    postoAbrev: string;
    rotulo: string;
    companhia: string;
    previsto: number;
    podeEditar: boolean;
  }[];
  escalados: Escalado[];
}

export interface Candidato {
  /** Graduação que só o gerente altera; a tela não oferece ao sargenteante. */
  soGerenteEdita?: boolean;
  militarId: number;
  nomeGuerra: string;
  postoId: number;
  postoAbrev: string;
  companhia: string;
  ordemAntiguidade: number;
  habilitadoMotorista: boolean;
  funcoesBloqueadas: number[];
  /**
   * Funções que ele pode tirar hoje apesar de o posto não prever — a
   * autorização com prazo, para cobrir falta de efetivo.
   */
  funcoesAutorizadas?: number[];
  /** Funções que ele está impedido de tirar hoje, com o motivo. */
  funcoesImpedidas?: {
    funcaoId: number | null;
    funcaoNome: string | null;
    escalas: TipoEscala[] | null;
    motivo: string;
  }[];
  folgas: Record<TipoEscala, number | null>;
  ultimoServico: string | null;
  diasDesdeUltimoServico: number | null;
  dispensado: boolean;
  motivoDispensa: string | null;
  jaEscaladoNoDia: boolean;
}

export interface DiaDaEscala {
  data: string;
  dia: DiaCalendario;
  funcoes: FuncaoDoDia[];
  candidatos: Candidato[];
}

/** Linha da tela em que o sargenteante define a escala dos seus militares. */
export interface MilitarParaEscala {
  id: number;
  nomeGuerra: string;
  postoId: number;
  postoAbrev: string;
  companhia: string;
  /** Nulo = segue a escala do serviço. */
  sistemaEscala: SistemaFuncao | null;
  ordemAntiguidade: number;
}

/** Cota trocada num dia específico, para o dia que fugiu do padrão semanal. */
export interface ExcecaoVaga {
  id: number;
  funcaoId: number;
  /** Vazio = a linha "qualquer companhia". */
  companhia: string;
  data: string;
  qtd: number;
  motivo: string;
}

export interface Companhia {
  id: number;
  nome: string;
  ordem: number;
  ativo: boolean;
  /** Quantos militares ativos estão nela; vem da listagem. */
  militares: number;
  /** Quantas vagas de serviço são a cargo dela. */
  vagas: number;
}

export interface Usuario {
  id: number;
  login: string;
  nome: string;
  papel: Papel;
  secao: string;
  ativo: boolean;
  funcoes?: { id: number; nome: string }[];
  /** Companhias cujas vagas ele pode editar. Vazio = sem recorte. */
  companhias?: string[] | null;
  /** Funcionalidades liberadas. Vazio/nulo = o padrão do papel. */
  permissoes?: Permissao[] | null;
}

export interface Solicitacao {
  id: number;
  usuarioId: number;
  usuario?: Usuario;
  dataServico: string | null;
  funcaoId: number | null;
  funcao?: Funcao | null;
  descricao: string;
  status: 'ABERTA' | 'ACEITA' | 'RECUSADA';
  resposta: string | null;
  /** Quando o gerente marcou como lida. Nulo = ainda não vista. */
  lidaEm: string | null;
  criadoEm: string;
  respondidoEm: string | null;
}

// ------------------------------------------------------------ tela da tropa

export interface MilitarNaCelula {
  /** Nulo quando a célula é um texto livre em vez de um militar. */
  militarId: number | null;
  /** Nome de guerra, ou o texto livre quando não há militar nomeado. */
  nomeGuerra: string;
  textoLivre: string | null;
  postoAbrev: string;
  postoId: number;
  /** Nome do titular quando este militar está cobrindo o serviço de outro. */
  trocaCom: string | null;
  /** Rendição: quem assumiu o serviço no meio do dia. */
  rendidoPor: string | null;
}

export interface DiaPublico {
  data: string;
  diaSemana: number;
  tipo: TipoEscala;
  excecao: boolean;
  doMes: boolean;
  hoje: boolean;
  /** Fora da janela que o brigada liberou, o dia vem sem nomes. */
  visivel: boolean;
  /** Nome do feriado nacional, quando for o caso. */
  feriado?: string | null;
  funcoes: { funcaoId: number; militares: MilitarNaCelula[] }[];
}

export interface SemanaPublica {
  inicio: string;
  fim: string;
  dias: DiaPublico[];
}

export interface EscalaPublica {
  mes: string;
  titulo: string;
  publicadoEm: string | null;
  hoje: string;
  meses: {
    anterior: string;
    atual: string;
    proximo: string;
    permitidos: string[];
    politica: string;
    de: string;
    ate: string;
  };
  janela: { politica: string; de: string; ate: string; mesesPermitidos: string[] };
  /** Domingo da semana corrente: é por ela que a tela abre. */
  semanaAtual: string;
  funcoes: { id: number; nome: string; sistema: SistemaFuncao }[];
  semanas: SemanaPublica[];
}

export interface MilitarPublico {
  id: number;
  nomeGuerra: string;
  postoAbrev: string;
  companhia: string;
}

export interface Previsao {
  militar: {
    id: number;
    nomeGuerra: string;
    postoAbrev: string;
    companhia: string;
    /** `CORRIDA` = uma contagem só; nulo/`PRETA_VERMELHA` = preta e vermelha. */
    sistemaEscala: SistemaFuncao | null;
  };
  hoje: string;
  /** Dias de folga contados **na própria escala**: sábado não acumula preta. */
  folgas: Record<TipoEscala, Folga>;
  proximos: { data: string; funcao: string; tipoEscala: TipoEscala; emDias: number; cobrindo: boolean | null }[];
}


/** Conferência da escala que está gravada agora, sem gerar nada. */
export interface Problemas {
  inicio: string;
  fim: string;
  total: number;
  emDispensa: { data: string; funcao: string; militar: string; periodo: string }[];
  inativos: { data: string; funcao: string; militar: string }[];
  /** Lançado à mão onde uma alteração excepcional não permite. */
  impedidos: { data: string; funcao: string; militar: string; motivo: string }[];
  vagasEmAberto: { data: string; funcao: string; posto: string; companhia: string; faltando: number }[];
  intervalosCurtos: { militar: string; de: string; para: string; dias: number }[];
  /**
   * O moderno no serviço que comanda o do antigo. Vem de lançamento à mão ou de
   * troca: a geração respeita a ordem configurada em Funções de serviço.
   */
  antiguidadeInvertida: {
    data: string;
    funcao: string;
    militar: string;
    funcaoSubordinada: string;
    militarSubordinado: string;
    troca: boolean;
  }[];
}


// ------------------------------------------------------- troca de serviço

export type StatusTroca =
  | 'PENDENTE'
  /** O outro lado aceitou; falta a confirmação do gerente. */
  | 'AGUARDANDO_GERENTE'
  | 'ACEITA'
  | 'RECUSADA'
  | 'CANCELADA';

/**
 * `SIMPLES`: um militar assume o serviço de outro — um serviço, dois militares.
 * `DIRETA`: dois militares de dias diferentes trocam de lugar.
 * Nos dois, a folga fica com o titular.
 */
export type TipoTroca = 'SIMPLES' | 'DIRETA';

export interface LadoDaTroca {
  id: number;
  data: string;
  militarId: number | null;
  companhia: string;
  militar?: { nomeGuerra: string; posto?: { abreviacao: string } } | null;
  funcao?: { nome: string } | null;
}

export interface Troca {
  id: number;
  tipo: TipoTroca;
  escalacaoAId: number;
  /** Só na troca direta. */
  escalacaoBId: number | null;
  escalacaoA?: LadoDaTroca;
  escalacaoB?: LadoDaTroca | null;
  /** Só na troca simples: quem assume o serviço. */
  militarEntraId: number | null;
  militarEntra?: { id: number; nomeGuerra: string; posto?: Posto } | null;
  manterFolga: boolean;
  justificativa: string;
  status: StatusTroca;
  solicitanteId: number;
  solicitante?: Usuario;
  respondidoPor?: Usuario | null;
  /** Quem deu o aceite do outro lado, antes de subir ao gerente. */
  aceiteOutroPor?: Usuario | null;
  aceiteOutroEm: string | null;
  resposta: string | null;
  resumo: string;
  criadoEm: string;
  respondidoEm: string | null;
  /** Verdadeiro quando é esta pessoa que está devendo a resposta. */
  aguardandoVoce?: boolean;
  /** Inconsistências achadas no pedido; não impedem, avisam. */
  avisos?: string[];
}


// --------------------------------------------------------- Boletim Interno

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
  /** Pronto para colar onde não houver formatação. */
  texto: string;
  /** Mesma coisa com negrito, menos nos postos e nomes. */
  html: string;
}


/** Uma célula da Previsão: nome, ou texto livre ("A Cargo da 2ª Cia"). */
export interface CelulaPrevisao {
  texto: string;
  /** Quem responde pela folga — é o nome que sai em cima no documento. */
  titular: string;
  /** Quem de fato tira o serviço, quando houve troca; sai entre parênteses. */
  substituto: string;
}

export interface ServicoPrevisao {
  funcaoId: number;
  rotulo: string;
  efetivo: number;
  celulas: CelulaPrevisao[][];
}

/** O documento semanal que o sargenteante assina. */
export interface PrevisaoSemanal {
  inicio: string;
  fim: string;
  numero: number;
  cabecalho: string[];
  observacao: string;
  brigadaNome: string;
  brigadaFuncao: string;
  publicadoEm: string | null;
  dias: { data: string; diaSemana: number; tipo: TipoEscala; feriado: string | null }[];
  servicos: ServicoPrevisao[];
}


/** Troca que está valendo na escala, venha de pedido ou de lançamento direto. */
export interface TrocaEmVigor {
  escalacaoId: number;
  data: string;
  funcao: string;
  companhia: string;
  /** Quem aparece na tabela e de fato tira o serviço. */
  quemTira: string;
  quemTiraId: number | null;
  /** De quem é a folga. */
  titular: string;
  titularId: number | null;
  origem: 'AUTO' | 'MANUAL';
  podeEditar: boolean;
}

/**
 * Alteração excepcional na disputa por serviço, com prazo.
 *
 * `PROIBE` tira da disputa (curso de segunda a quinta, só concorre na preta);
 * `PERMITE` acrescenta quem o posto não previa (falta cabo e os soldados
 * passam a tirar). Filtro em branco vale para todos.
 */
export interface Alteracao {
  id: number;
  tipo: 'PROIBE' | 'PERMITE';
  militarId: number | null;
  nomeGuerra: string | null;
  postoAbrev: string | null;
  companhia: string | null;
  /** Preenchido quando a alteração vale para o posto inteiro. */
  postoId: number | null;
  postoNome: string | null;
  funcaoId: number | null;
  funcaoNome: string | null;
  escalas: TipoEscala[];
  diasSemana: number[];
  dataInicio: string;
  dataFim: string | null;
  motivo: string;
  emVigor: boolean;
  /**
   * Esta pessoa pode editar/remover esta alteração? Vem resolvido do servidor:
   * alteração de posto inteiro é do gerente, e a de um militar segue a
   * companhia e a graduação dele.
   */
  podeEditar?: boolean;
}


/** Período que liga (SOMENTE) ou desliga (SUSPENSO) um serviço. */
export interface PeriodoFuncao {
  id?: number;
  tipo: 'SUSPENSO' | 'SOMENTE';
  dataInicio: string;
  dataFim: string;
  motivo?: string;
}


// ----------------------------------------------- Visualização Geral
/** Uma célula da planilha: militar × dia. Só traz o que não é o caso comum. */
export interface CelulaVisao {
  /** Dias de folga na escala daquele dia; nulo = nunca tirou. */
  folga: number | null;
  /**
   * O "X": é a folga **dele** que este serviço gasta.
   *
   * Numa troca o X fica com o titular, mesmo que quem tenha ido ao serviço
   * seja outro — é o que o X sempre quis dizer na planilha de papel.
   */
  escalado?: boolean;
  /** Entrou neste serviço **rendendo** outro militar no meio do dia — o "R". */
  rendeu?: boolean;
  /**
   * Está **fisicamente** lançado no serviço.
   *
   * Separado do X: quem edita precisa saber quem está no serviço, e numa troca
   * isso não é quem leva o X.
   */
  deServico?: boolean;
  /**
   * O "T": foi ao serviço no lugar de outro. Traz o nome de quem conta a folga.
   * Vazio quando o titular não está mais no efetivo ativo.
   */
  cobrindoPara?: string;
  /** No X do titular: quem foi ao serviço no lugar dele. */
  cobertoPor?: string;
  /** No R: o militar cujo serviço ele rendeu. */
  rendicaoDe?: string;
  /** No X de quem foi rendido: quem assumiu no meio do serviço. */
  rendidoPor?: string;
  /** Está em outra função neste dia; não pode receber o X aqui. */
  outraFuncao?: string;
  /** Impedido por alteração excepcional. */
  proibido?: boolean;
  /** A função não ocorre neste dia. */
  naoOcorre?: boolean;
}

/** Faixa em que o militar está fora da escala. */
export interface DispensaVisao {
  id: number;
  de: string;
  ate: string;
  motivo: string;
  /** Dia em que se apresenta; nulo quando não precisa de apresentação. */
  apresentacao: string | null;
  /**
   * Véspera liberada: o dia anterior ao início, quando a retirada pediu que ele
   * já não tirasse serviço na noite antes de sair. Nulo quando não é o caso.
   */
  vespera?: string | null;
}

export interface MilitarVisao {
  militarId: number;
  postoId: number;
  postoAbrev: string;
  nomeGuerra: string;
  companhia: string;
  /** Nulo = segue a escala do serviço. */
  sistemaEscala: SistemaFuncao | null;
  /** Serviços no ano, de qualquer função. */
  svNoAno: number;
  podeEditar: boolean;
  dispensas: DispensaVisao[];
  celulas: CelulaVisao[];
}

export interface BlocoVisao {
  funcaoId: number;
  nome: string;
  sistema: SistemaFuncao;
  contaFolga: boolean;
  /** `true` faz todo dia valer como escala corrida. */
  escalaCorrida: boolean;
  postos: string[];
  /** Quantos são previstos em cada dia do mês. */
  previsto: number[];
  militares: MilitarVisao[];
}

export interface VisaoGeral {
  mes: string;
  inicio: string;
  fim: string;
  dias: { data: string; diaSemana: number; tipo: TipoEscala; feriado: string | null }[];
  funcoes: BlocoVisao[];
}
