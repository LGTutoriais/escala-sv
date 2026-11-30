import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { permissoesDe } from '../common/permissoes';
import { Usuario } from '../entities';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
    private readonly jwt: JwtService,
  ) {}

  async login(login: string, senha: string) {
    const usuario = await this.usuarios.findOne({
      where: { login },
      select: {
        id: true,
        login: true,
        nome: true,
        papel: true,
        senhaHash: true,
        ativo: true,
        companhias: true,
        permissoes: true,
      },
      relations: { funcoes: true },
    });

    // Compara sempre, mesmo sem usuário, para não revelar logins existentes pelo tempo de resposta.
    const hash = usuario?.senhaHash ?? '$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv';
    const confere = await bcrypt.compare(senha, hash);
    if (!usuario || !usuario.ativo || !confere) {
      throw new UnauthorizedException('Usuário ou senha inválidos');
    }

    const token = await this.jwt.signAsync({ sub: usuario.id, login: usuario.login });
    return {
      token,
      usuario: {
        id: usuario.id,
        login: usuario.login,
        nome: usuario.nome,
        papel: usuario.papel,
        funcoesPermitidas: (usuario.funcoes ?? []).map((f) => ({ id: f.id, nome: f.nome })),
        companhias: usuario.companhias ?? [],
        // Já resolvidas: o menu do admin monta a partir disto.
        permissoes: permissoesDe(usuario),
      },
    };
  }

  async trocarSenha(id: number, senhaAtual: string, novaSenha: string) {
    const usuario = await this.usuarios.findOne({
      where: { id },
      select: { id: true, senhaHash: true },
    });
    if (!usuario || !(await bcrypt.compare(senhaAtual, usuario.senhaHash))) {
      throw new UnauthorizedException('Senha atual incorreta');
    }
    await this.usuarios.update(id, { senhaHash: await bcrypt.hash(novaSenha, 10) });
    return { ok: true };
  }
}
