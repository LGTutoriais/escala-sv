/** Tipo da escala de um dia / de um serviço prestado. */
export const TIPOS_ESCALA = ['PRETA', 'VERMELHA', 'CORRIDA'] as const;
export type TipoEscala = (typeof TIPOS_ESCALA)[number];

/** Sistema adotado por uma função de serviço (requisito 17). */
export const SISTEMAS_FUNCAO = ['PRETA_VERMELHA', 'CORRIDA'] as const;
export type SistemaFuncao = (typeof SISTEMAS_FUNCAO)[number];

/** ADMIN = o brigada (acesso total). OPERADOR = sargenteante, limitado a funções. */
export const PAPEIS = ['ADMIN', 'OPERADOR'] as const;
export type Papel = (typeof PAPEIS)[number];

export const STATUS_SOLICITACAO = ['ABERTA', 'ACEITA', 'RECUSADA'] as const;
export type StatusSolicitacao = (typeof STATUS_SOLICITACAO)[number];

/** Origem de uma escalação: gerada pelo algoritmo ou posta à mão pelo brigada. */
export const ORIGENS = ['AUTO', 'MANUAL'] as const;
export type Origem = (typeof ORIGENS)[number];

/** Requisito 28: para qual ponta da antiguidade a função puxa dentro do conjunto de serviço. */
export const PREFERENCIAS_ANTIGUIDADE = ['ANTIGO', 'MODERNO', 'INDIFERENTE'] as const;
export type PreferenciaAntiguidade = (typeof PREFERENCIAS_ANTIGUIDADE)[number];

/** Em que seção do Boletim Interno a função é publicada. */
export const SECOES_BI = ['EXTERNA', 'INTERNA', 'OCULTA'] as const;
export type SecaoBI = (typeof SECOES_BI)[number];


/**
 * Para quem conta a folga quando o serviço foi rendido no meio.
 *
 * Um militar passa mal, sai, e outro assume: os dois serviram parte do dia. A
 * folga pode ir para o titular, para quem rendeu, ou para os dois — é decisão
 * de quem comanda a guarda, não regra do sistema.
 */
export const FOLGAS_RENDICAO = ['TITULAR', 'RENDICAO', 'AMBOS'] as const;
export type FolgaRendicao = (typeof FOLGAS_RENDICAO)[number];
