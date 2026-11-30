import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { In, IsNull, Repository } from 'typeorm';
import { JwtAuthGuard, PapeisGuard, PermissoesGuard } from '../auth/guards';
import { Papeis, Permite, Usuario as UsuarioAtualDecorator, UsuarioAtual } from '../auth/usuario-atual';
import { mesmaCompanhia } from '../common/texto';
import { DESCRICAO_PERMISSOES, PADRAO_OPERADOR, PERMISSOES } from '../common/permissoes';
import { CompanhiasService } from './companhias';
import { Funcao, Solicitacao, Usuario } from '../entities';
import {
  MarcarLidaDto, ResponderSolicitacaoDto, SolicitacaoDto, UsuarioDto } from './dto';

@Injectable()
export class UsuariosService {
  constructor(
    @InjectRepository(Usuario) private readonly repo: Repository<Usuario>,
    @InjectRepository(Funcao) private readonly funcoes: Repository<Funcao>,
    private readonly companhias: CompanhiasService,
  ) {}

  listar() {
    return this.repo.find({ relations: { funcoes: true }, order: { login: 'ASC' } });
  }

  /**
   * As companhias do sargenteante, pelo nome que está no cadastro.
   *
   * O acesso é comparado com a companhia gravada na vaga; se aqui ficar uma
   * grafia diferente, ele perde o acesso sem nenhum aviso aparecer.
   */
  private async resolverCompanhias(lista?: string[]): Promise<string[]> {
    const nomes: string[] = [];
    for (const bruta of lista ?? []) {
      const nome = await this.companhias.nomeCanonico(bruta);
      if (nome) nomes.push(nome);
    }
    return [...new Set(nomes)];
  }

  private async resolverFuncoes(ids?: number[]): Promise<Funcao[]> {
    if (!ids?.length) return [];
    const achadas = await this.funcoes.find({ where: { id: In(ids) } });
    if (achadas.length !== ids.length) throw new BadRequestException('Função inexistente na lista');
    return achadas;
  }

  /**
   * Quem pode gerenciar usuários mas não é gerente não pode usar a tela como
   * escada: não cria nem promove gerente, e não concede o que ele mesmo não tem.
   */
  private conferirEscalada(dto: UsuarioDto, autor: UsuarioAtual, alvo?: Usuario) {
    if (autor.papel === 'ADMIN') return;
    if (dto.papel === 'ADMIN' || alvo?.papel === 'ADMIN') {
      throw new ForbiddenException('Só o gerente da escala mexe em usuários gerentes');
    }
    const minhas = new Set(autor.permissoes);
    const demais = (dto.permissoes ?? []).filter((p) => !minhas.has(p));
    if (demais.length) {
      const nomes = demais.map((p) => DESCRICAO_PERMISSOES[p]?.rotulo ?? p).join(', ');
      throw new ForbiddenException(`Você não pode liberar o que não usa: ${nomes}`);
    }

    // Companhia e função também são poder.
    //
    // Sem isto, um operador com "Usuários" liberado criava um usuário para
    // OUTRA companhia, com a senha que ele mesmo escolhia, e entrava por ele
    // para editar a escala de lá. O recorte de quem cria é o teto do que ele
    // pode dar.
    const suas = autor.companhias ?? [];
    if (suas.length) {
      const pedidas = dto.companhias ?? alvo?.companhias ?? [];
      if (!pedidas.length) {
        throw new ForbiddenException(
          'Informe a companhia do usuário: usuário sem recorte de companhia responde pelo ' +
            'batalhão todo, e só o gerente da escala cria assim.',
        );
      }
      const fora = pedidas.filter((c) => !suas.some((s) => mesmaCompanhia(s, c)));
      if (fora.length) {
        throw new ForbiddenException(
          `Você responde por ${suas.join(', ')}: não pode dar acesso a ${fora.join(', ')}.`,
        );
      }
      const doAlvo = alvo?.companhias ?? [];
      const alvoFora = doAlvo.filter((c) => !suas.some((s) => mesmaCompanhia(s, c)));
      if (alvoFora.length) {
        throw new ForbiddenException(
          `Este usuário responde por ${doAlvo.join(', ')}, fora do seu recorte.`,
        );
      }
    }

    const funcoesDele = new Set(autor.funcoesPermitidas ?? []);
    const funcoesFora = (dto.funcaoIds ?? []).filter((f) => !funcoesDele.has(f));
    if (funcoesFora.length) {
      throw new ForbiddenException(
        'Você não pode liberar função de serviço que você mesmo não edita.',
      );
    }
  }

  async criar(dto: UsuarioDto, autor: UsuarioAtual) {
    if (!dto.senha) throw new BadRequestException('Informe a senha inicial do usuário');
    this.conferirEscalada(dto, autor);
    if (await this.repo.findOne({ where: { login: dto.login } })) {
      throw new BadRequestException(`O login "${dto.login}" já está em uso`);
    }
    const usuario = this.repo.create({
      login: dto.login,
      nome: dto.nome,
      papel: dto.papel,
      secao: dto.secao ?? '',
      ativo: dto.ativo ?? true,
      senhaHash: await bcrypt.hash(dto.senha, 10),
      companhias: await this.resolverCompanhias(dto.companhias),
      funcoes: await this.resolverFuncoes(dto.funcaoIds),
      permissoes: dto.permissoes ?? null,
    });
    const salvo = await this.repo.save(usuario);
    return this.repo.findOne({ where: { id: salvo.id }, relations: { funcoes: true } });
  }

  async atualizar(id: number, dto: UsuarioDto, autor: UsuarioAtual) {
    const usuario = await this.repo.findOne({ where: { id }, relations: { funcoes: true } });
    if (!usuario) throw new NotFoundException('Usuário não encontrado');
    this.conferirEscalada(dto, autor, usuario);
    const homonimo = await this.repo.findOne({ where: { login: dto.login } });
    if (homonimo && homonimo.id !== id) {
      throw new BadRequestException(`O login "${dto.login}" já está em uso`);
    }
    usuario.login = dto.login;
    usuario.nome = dto.nome;
    usuario.papel = dto.papel;
    usuario.secao = dto.secao ?? '';
    if (dto.ativo !== undefined) usuario.ativo = dto.ativo;
    if (dto.senha) usuario.senhaHash = await bcrypt.hash(dto.senha, 10);
    if (dto.companhias !== undefined) {
      usuario.companhias = await this.resolverCompanhias(dto.companhias);
    }
    if (dto.funcaoIds !== undefined) usuario.funcoes = await this.resolverFuncoes(dto.funcaoIds);
    if (dto.permissoes !== undefined) usuario.permissoes = dto.permissoes;
    await this.repo.save(usuario);
    return this.repo.findOne({ where: { id }, relations: { funcoes: true } });
  }

  async remover(id: number, solicitante: UsuarioAtual) {
    if (id === solicitante.id) throw new BadRequestException('Você não pode remover o próprio usuário');
    if (solicitante.papel !== 'ADMIN') {
      const suas = solicitante.companhias ?? [];
      const dele = await this.repo.findOne({ where: { id } });
      const doAlvo = dele?.companhias ?? [];
      if (suas.length && doAlvo.some((c) => !suas.some((x) => mesmaCompanhia(x, c)))) {
        throw new ForbiddenException(
          `${dele?.login} responde por ${doAlvo.join(', ')}, fora do seu recorte.`,
        );
      }
    }
    const admins = await this.repo.count({ where: { papel: 'ADMIN', ativo: true } });
    const alvo = await this.repo.findOne({ where: { id } });
    if (!alvo) throw new NotFoundException('Usuário não encontrado');
    if (alvo.papel === 'ADMIN' && admins <= 1) {
      throw new BadRequestException('Este é o último gerente ativo: crie outro antes de removê-lo');
    }
    await this.repo.delete(id);
    return { ok: true };
  }
}

@Injectable()
export class SolicitacoesService {
  constructor(
    @InjectRepository(Solicitacao) private readonly repo: Repository<Solicitacao>,
    @InjectRepository(Funcao) private readonly funcoes: Repository<Funcao>,
  ) {}

  /**
   * Quanta coisa está esperando resposta — é o que o menu usa para mostrar o
   * aviso. Sem isto, uma solicitação podia ficar dias parada sem ninguém notar,
   * porque só aparecia para quem abrisse a aba.
   */
  async pendencias(usuario: UsuarioAtual) {
    const meu = usuario.papel === 'ADMIN' ? {} : { usuarioId: usuario.id };
    // O aviso do menu conta só o que ainda não foi visto: solicitação já lida
    // está em andamento, e deixá-la no contador fazia o número nunca baixar.
    const solicitacoes = await this.repo.count({
      where: { ...meu, status: 'ABERTA', lidaEm: IsNull() },
    });
    return { solicitacoes };
  }

  /**
   * Marca como lida, ou volta para não lida.
   *
   * É o que separa "ainda não vi" de "vi e vou resolver". Sem isso a caixa de
   * pendentes acumulava coisa já vista e o que era novo se perdia no meio.
   */
  async marcarLida(id: number, lida: boolean) {
    const s = await this.repo.findOne({ where: { id } });
    if (!s) throw new NotFoundException('Solicitação não encontrada');
    await this.repo.update(id, { lidaEm: lida ? new Date() : null });
    return this.repo.findOne({ where: { id }, relations: { usuario: true, funcao: true } });
  }

  /** O brigada vê tudo; o sargenteante vê apenas o que ele mesmo abriu. */
  listar(usuario: UsuarioAtual, status?: string) {
    return this.repo.find({
      where: {
        ...(usuario.papel === 'ADMIN' ? {} : { usuarioId: usuario.id }),
        ...(status ? { status } : {}),
      },
      relations: { usuario: true, funcao: true },
      order: { status: 'ASC', criadoEm: 'DESC' },
    });
  }

  async criar(usuario: UsuarioAtual, dto: SolicitacaoDto) {
    if (dto.funcaoId && !(await this.funcoes.findOne({ where: { id: dto.funcaoId } }))) {
      throw new NotFoundException('Função não encontrada');
    }
    const s = this.repo.create({
      usuarioId: usuario.id,
      dataServico: dto.dataServico ?? null,
      funcaoId: dto.funcaoId ?? null,
      descricao: dto.descricao,
      status: 'ABERTA',
    });
    const salva = await this.repo.save(s);
    return this.repo.findOne({ where: { id: salva.id }, relations: { usuario: true, funcao: true } });
  }

  async responder(id: number, dto: ResponderSolicitacaoDto) {
    const s = await this.repo.findOne({ where: { id } });
    if (!s) throw new NotFoundException('Solicitação não encontrada');
    s.status = dto.status;
    s.resposta = dto.resposta ?? null;
    s.respondidoEm = dto.status === 'ABERTA' ? null : new Date();
    // Responder implica ter lido: sem isso a resposta sairia de "não lida"
    // direto para "resolvida" e a caixa de lidas nunca mostraria nada.
    if (dto.status !== 'ABERTA' && !s.lidaEm) s.lidaEm = new Date();
    await this.repo.save(s);
    return this.repo.findOne({ where: { id }, relations: { usuario: true, funcao: true } });
  }

  async remover(id: number, usuario: UsuarioAtual) {
    const s = await this.repo.findOne({ where: { id } });
    if (!s) throw new NotFoundException('Solicitação não encontrada');
    if (usuario.papel !== 'ADMIN' && s.usuarioId !== usuario.id) {
      throw new ForbiddenException('Você só pode remover as suas próprias solicitações');
    }
    await this.repo.delete(id);
    return { ok: true };
  }
}

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Permite('USUARIOS')
@Controller('usuarios')
export class UsuariosController {
  constructor(private readonly svc: UsuariosService) {}

  /**
   * Catálogo de funcionalidades para montar as caixas de seleção. Vem do
   * servidor para rótulo e regra não saírem de sincronia com o guarda.
   */
  @Get('permissoes')
  catalogo() {
    return {
      permissoes: PERMISSOES.map((chave) => ({ chave, ...DESCRICAO_PERMISSOES[chave] })),
      padraoOperador: PADRAO_OPERADOR,
    };
  }

  @Get()
  listar() {
    return this.svc.listar();
  }

  @Post()
  criar(@Body() dto: UsuarioDto, @UsuarioAtualDecorator() atual: UsuarioAtual) {
    return this.svc.criar(dto, atual);
  }

  @Put(':id')
  atualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UsuarioDto,
    @UsuarioAtualDecorator() atual: UsuarioAtual,
  ) {
    return this.svc.atualizar(id, dto, atual);
  }

  @Delete(':id')
  remover(@Param('id', ParseIntPipe) id: number, @UsuarioAtualDecorator() atual: UsuarioAtual) {
    return this.svc.remover(id, atual);
  }
}

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Permite('SOLICITACOES')
@Controller('solicitacoes')
export class SolicitacoesController {
  constructor(private readonly svc: SolicitacoesService) {}

  @Get()
  listar(@UsuarioAtualDecorator() usuario: UsuarioAtual, @Query('status') status?: string) {
    return this.svc.listar(usuario, status);
  }

  /** Contagem do que espera resposta, para o aviso no menu. */
  @Get('pendencias')
  pendencias(@UsuarioAtualDecorator() usuario: UsuarioAtual) {
    return this.svc.pendencias(usuario);
  }

  @Post()
  criar(@UsuarioAtualDecorator() usuario: UsuarioAtual, @Body() dto: SolicitacaoDto) {
    return this.svc.criar(usuario, dto);
  }

  /** Marcar como lida é do gerente: é a caixa dele que isso organiza. */
  @Papeis('ADMIN')
  @Put(':id/lida')
  lida(@Param('id', ParseIntPipe) id: number, @Body() dto: MarcarLidaDto) {
    return this.svc.marcarLida(id, dto.lida ?? true);
  }

  @Papeis('ADMIN')
  @Put(':id/responder')
  responder(@Param('id', ParseIntPipe) id: number, @Body() dto: ResponderSolicitacaoDto) {
    return this.svc.responder(id, dto);
  }

  @Delete(':id')
  remover(@Param('id', ParseIntPipe) id: number, @UsuarioAtualDecorator() usuario: UsuarioAtual) {
    return this.svc.remover(id, usuario);
  }
}
