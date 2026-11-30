import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { Papel } from '../common/enums';
import { DESCRICAO_PERMISSOES, Permissao } from '../common/permissoes';
import { PAPEIS_METADATA, PERMISSAO_METADATA, UsuarioAtual } from './usuario-atual';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {}

@Injectable()
export class PapeisGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const exigidos = this.reflector.getAllAndOverride<Papel[]>(PAPEIS_METADATA, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!exigidos || exigidos.length === 0) return true;
    const usuario: UsuarioAtual | undefined = ctx.switchToHttp().getRequest().user;
    if (!usuario || !exigidos.includes(usuario.papel)) {
      throw new ForbiddenException('Acesso restrito ao gerente da escala');
    }
    return true;
  }
}


/**
 * Confere a permissão que a rota declarou com `@Permite(...)`.
 *
 * A mensagem diz qual funcionalidade falta, pelo nome que o brigada vê na tela
 * de usuários — assim quem toma o erro sabe o que pedir a ele.
 */
@Injectable()
export class PermissoesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const exigida = this.reflector.getAllAndOverride<Permissao>(PERMISSAO_METADATA, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!exigida) return true;
    const usuario: UsuarioAtual | undefined = ctx.switchToHttp().getRequest().user;
    if (!usuario || !(usuario.permissoes ?? []).includes(exigida)) {
      const nome = DESCRICAO_PERMISSOES[exigida]?.rotulo ?? exigida;
      throw new ForbiddenException(
        `Seu usuário não tem acesso a "${nome}". Peça ao gerente da escala para liberar.`,
      );
    }
    return true;
  }
}
