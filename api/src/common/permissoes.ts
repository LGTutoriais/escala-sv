/**
 * O que cada usuário pode usar na aplicação.
 *
 * O papel já separava o gerente do operador, mas de forma grossa: ou tudo, ou
 * a edição do dia nas funções liberadas. Na prática o brigada quer calibrar —
 * um sargenteante que só lança a escala do dia, outro que também cuida das
 * retiradas, um terceiro que pode baixar a escala mas não mexer em nada.
 *
 * O gerente (`ADMIN`) usa tudo, sempre: não há como ele se trancar fora. Para
 * o operador, lista vazia significa **o padrão histórico** — a escala do dia,
 * as trocas, as solicitações e o que é leitura —, e não "nada liberado", para
 * uma atualização não tirar acesso de quem já estava trabalhando.
 */
export const PERMISSOES = [
  'ESCALA_DIA',
  'VISAO_GERAL',
  'BAIXAR_ESCALA',
  'GERAR_PUBLICAR',
  'EFETIVO',
  'POSTOS',
  'COMPANHIAS',
  'FUNCOES',
  'RETIRAR_ESCALA',
  'ESCALA_MILITAR',
  'ALTERACOES',
  'CALENDARIO',
  'TROCAS',
  'SOLICITACOES',
  'USUARIOS',
  'PARAMETROS',
  'BACKUP',
] as const;

export type Permissao = (typeof PERMISSOES)[number];

/** Rótulo e explicação de cada uma, para a tela de usuários. */
export const DESCRICAO_PERMISSOES: Record<Permissao, { rotulo: string; ajuda: string }> = {
  ESCALA_DIA: { rotulo: 'Escala do dia', ajuda: 'Lançar e corrigir quem está de serviço em cada dia.' },
  VISAO_GERAL: { rotulo: 'Visualização geral', ajuda: 'A planilha do mês, com folga e serviço de cada um.' },
  BAIXAR_ESCALA: { rotulo: 'Baixar escala', ajuda: 'Gerar o .xlsx da escala para consultar sem rede.' },
  GERAR_PUBLICAR: { rotulo: 'Gerar e publicar', ajuda: 'Rodar a geração automática e publicar para a tropa.' },
  EFETIVO: { rotulo: 'Efetivo', ajuda: 'Cadastrar militares, antiguidade, folga inicial e importar CSV.' },
  POSTOS: { rotulo: 'Postos e graduações', ajuda: 'Mexer na hierarquia e nas siglas.' },
  COMPANHIAS: {
    rotulo: 'Companhias',
    ajuda: 'Cadastrar as companhias a que os militares e as vagas pertencem.',
  },
  FUNCOES: { rotulo: 'Funções de serviço', ajuda: 'Vagas, postos elegíveis, quando cada serviço ocorre.' },
  RETIRAR_ESCALA: { rotulo: 'Retirar da escala', ajuda: 'Lançar e editar quem está fora da escala.' },
  ESCALA_MILITAR: {
    rotulo: 'Tipo de escala',
    ajuda: 'Definir se cada militar concorre em escala corrida ou preta/vermelha. O operador só mexe nos da companhia dele.',
  },
  ALTERACOES: { rotulo: 'Alterações excepcionais', ajuda: 'Quem concorre a quê, por prazo.' },
  CALENDARIO: { rotulo: 'Calendário', ajuda: 'Virar dias para preta ou vermelha e tratar feriados.' },
  TROCAS: { rotulo: 'Trocas de serviço', ajuda: 'Propor, aceitar e desfazer troca.' },
  SOLICITACOES: { rotulo: 'Solicitações', ajuda: 'Abrir pedido ao gerente e acompanhar a resposta.' },
  USUARIOS: { rotulo: 'Usuários', ajuda: 'Criar usuário e definir o que ele pode usar.' },
  PARAMETROS: { rotulo: 'Parâmetros', ajuda: 'Ajustes gerais e a Previsão de Escala.' },
  BACKUP: { rotulo: 'Backup e restauração', ajuda: 'Gerar e restaurar o .sql do sistema.' },
};

/**
 * O que um operador sem lista definida pode usar.
 *
 * É o comportamento que a aplicação tinha antes de existir permissão por
 * usuário, preservado para a atualização não tirar acesso de ninguém.
 */
export const PADRAO_OPERADOR: Permissao[] = [
  'ESCALA_DIA',
  'ESCALA_MILITAR',
  'VISAO_GERAL',
  'BAIXAR_ESCALA',
  'TROCAS',
  'SOLICITACOES',
];

/** As permissões efetivas de um usuário. */
export function permissoesDe(usuario: {
  papel: string;
  permissoes?: Permissao[] | null;
}): Permissao[] {
  if (usuario.papel === 'ADMIN') return [...PERMISSOES];
  const lista = usuario.permissoes;
  return lista && lista.length ? lista : [...PADRAO_OPERADOR];
}

export function podeUsar(
  usuario: { papel: string; permissoes?: Permissao[] | null },
  permissao: Permissao,
): boolean {
  return permissoesDe(usuario).includes(permissao);
}
