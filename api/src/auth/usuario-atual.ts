import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Papel } from '../common/enums';
import type { Permissao } from '../common/permissoes';

/** Identidade resolvida pelo JwtStrategy e anexada à requisição. */
export interface UsuarioAtual {
  id: number;
  login: string;
  nome: string;
  papel: Papel;
  /** Funções que o usuário pode editar. ADMIN tem acesso a todas (lista vazia = irrelevante). */
  funcoesPermitidas: number[];
  /**
   * Companhias cujas vagas ele pode editar. Lista vazia = sem recorte por
   * companhia, isto é, ele mexe em qualquer vaga das funções liberadas.
   */
  companhias: string[];
  /**
   * O que ele pode usar. Já vem resolvido pelo JwtStrategy: o gerente recebe
   * todas, e o operador sem lista recebe o padrão. Então aqui nunca é vazio.
   */
  permissoes: Permissao[];
}

export const PAPEIS_METADATA = 'papeis_exigidos';
export const PERMISSAO_METADATA = 'permissao_exigida';

/** Restringe uma rota a determinados papéis. */
export const Papeis = (...papeis: Papel[]) => SetMetadata(PAPEIS_METADATA, papeis);

/**
 * Restringe uma rota a quem tem a permissão. Uma só por rota: se a rota precisa
 * de duas coisas, ela está fazendo duas coisas.
 */
export const Permite = (permissao: Permissao) => SetMetadata(PERMISSAO_METADATA, permissao);

export const Usuario = createParamDecorator(
  (_dado: unknown, ctx: ExecutionContext): UsuarioAtual => ctx.switchToHttp().getRequest().user,
);
