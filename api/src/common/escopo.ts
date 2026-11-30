import { UsuarioAtual } from '../auth/usuario-atual';
import { mesmaCompanhia } from './texto';

/**
 * O militar, no mínimo que o escopo precisa saber dele.
 *
 * Só companhia e graduação: quem chama passa a entidade inteira e o TypeScript
 * aceita, porque é isto que `Militar` tem.
 */
export interface MilitarDoEscopo {
  nomeGuerra?: string;
  companhia?: string | null;
  posto?: { soGerenteEdita?: boolean; abreviacao?: string } | null;
}

/**
 * Quem pode editar uma vaga: **a** regra de escopo do operador.
 *
 * São dois recortes empilhados, e os dois são obrigatórios:
 *
 * - a **função** tem de estar entre as liberadas. Lista vazia é "nenhuma", não
 *   "todas" — foi exatamente o contrário disto que vazou: a Visualização geral
 *   tinha uma segunda cópia da regra que só conferia a função quando a lista
 *   tinha algo, então um sargenteante sem função marcada mexia em qualquer
 *   serviço, inclusive Oficial de Dia, pela planilha do mês.
 * - a **companhia** da vaga, quando ela tem dono, tem de estar entre as dele.
 *   Vaga sem dono é de quem tem a função; usuário sem recorte de companhia mexe
 *   em qualquer vaga das funções dele.
 *
 * Mora aqui, sozinha, para não haver segunda cópia outra vez. Toda tela que
 * edita escala chama esta função.
 */
export function podeEditarVaga(
  usuario: UsuarioAtual,
  funcaoId: number,
  companhiaDaVaga: string,
): boolean {
  if (usuario.papel === 'ADMIN') return true;
  if (!(usuario.funcoesPermitidas ?? []).includes(funcaoId)) return false;
  if (!companhiaDaVaga) return true;
  const suas = usuario.companhias ?? [];
  if (!suas.length) return true;
  return suas.some((c) => mesmaCompanhia(c, companhiaDaVaga));
}

/**
 * Quem pode mexer num **militar**, fora de qualquer função.
 *
 * É a pergunta da retirada da escala, do tipo de escala e de tudo o que trata
 * do militar e não da vaga. Dois recortes:
 *
 * - a **graduação**: de cabo para cima é só o gerente. O sargenteante responde
 *   pelos soldados da companhia dele; alteração de cabo, sargento ou oficial
 *   ele **pede**, não faz. Quem manda nisso é `posto.soGerenteEdita`, para a
 *   regra ser a hierarquia cadastrada e não uma lista de siglas no código.
 * - a **companhia** do militar tem de estar entre as dele. Operador sem recorte
 *   de companhia mexe em qualquer militar — é o caso da OM que não reparte a
 *   escala por companhia — mas a graduação continua valendo.
 */
export function podeGerenciarMilitar(
  usuario: UsuarioAtual,
  militar: MilitarDoEscopo,
): boolean {
  if (usuario.papel === 'ADMIN') return true;
  if (militar.posto?.soGerenteEdita) return false;
  const suas = usuario.companhias ?? [];
  if (!suas.length) return true;
  return suas.some((c) => mesmaCompanhia(c, militar.companhia ?? ''));
}

/**
 * Quem pode mexer num militar **dentro de uma função**.
 *
 * É a regra da Visualização geral, que edita pelo par militar × dia e não pela
 * vaga. A companhia que importa é a **do militar**, não a da vaga — e essa
 * diferença foi um furo: a versão anterior resolvia "qual vaga ele ocuparia" e,
 * quando o militar não era de nenhuma companhia dona de vaga, caía na vaga sem
 * dono, que é liberada para quem tem a função. Resultado: o sargenteante da 1ª
 * Cia mexia na folga e no serviço de militar de qualquer companhia.
 */
export function podeEditarMilitar(
  usuario: UsuarioAtual,
  funcaoId: number,
  militar: MilitarDoEscopo,
): boolean {
  if (usuario.papel === 'ADMIN') return true;
  if (!(usuario.funcoesPermitidas ?? []).includes(funcaoId)) return false;
  return podeGerenciarMilitar(usuario, militar);
}
