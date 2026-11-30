import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { InjectRepository } from '@nestjs/typeorm';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Repository } from 'typeorm';
import { Usuario } from '../entities';
import { permissoesDe } from '../common/permissoes';
import { UsuarioAtual } from './usuario-atual';

export interface JwtPayload {
  sub: number;
  login: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_SECRET') ?? 'escala-dev-secret',
    });
  }

  /** As permissões são lidas do banco a cada requisição: revogar tem efeito imediato. */
  async validate(payload: JwtPayload): Promise<UsuarioAtual> {
    const usuario = await this.usuarios.findOne({
      where: { id: payload.sub },
      relations: { funcoes: true },
    });
    if (!usuario || !usuario.ativo) throw new UnauthorizedException('Usuário inativo ou removido');
    return {
      id: usuario.id,
      login: usuario.login,
      nome: usuario.nome,
      papel: usuario.papel,
      funcoesPermitidas: (usuario.funcoes ?? []).map((f) => f.id),
      companhias: usuario.companhias ?? [],
      // Resolvidas aqui, não na rota: o gerente recebe todas e o operador sem
      // lista recebe o padrão, então quem confere nunca precisa saber a regra.
      permissoes: permissoesDe(usuario),
    };
  }
}
