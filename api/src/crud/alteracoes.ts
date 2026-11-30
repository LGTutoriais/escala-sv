import {
  BadRequestException,
  ForbiddenException,
  Body,
  Controller,
  Delete,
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
import { In, IsNull, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { JwtAuthGuard, PapeisGuard, PermissoesGuard } from '../auth/guards';
import {
  Permite,
  Usuario as UsuarioAtualDecorator,
  UsuarioAtual,
} from '../auth/usuario-atual';
import { podeGerenciarMilitar } from '../common/escopo';
import { addDays, hojeYmd, isYmd } from '../common/date-utils';
import { AlteracaoExcepcional, Funcao, Militar, Posto } from '../entities';
import { AlteracaoDto, AlteracoesEmLoteDto } from './dto';

/**
 * Alterações excepcionais na disputa por serviço.
 *
 * O padrão é concorrer a tudo o que o posto prevê, nas duas escalas, todo dia.
 * Aqui ficam as exceções com prazo: quem sai da disputa (curso de segunda a
 * quinta, só concorre na preta, parou de tirar sentinela) e quem entra nela
 * sem o posto prever (falta cabo no Natal e os soldados passam a tirar).
 */
@Injectable()
export class AlteracoesService {
  constructor(
    @InjectRepository(AlteracaoExcepcional)
    private readonly repo: Repository<AlteracaoExcepcional>,
    @InjectRepository(Militar) private readonly militares: Repository<Militar>,
    @InjectRepository(Posto) private readonly postos: Repository<Posto>,
    @InjectRepository(Funcao) private readonly funcoes: Repository<Funcao>,
  ) {}

  /**
   * Quem pode mexer nesta alteração.
   *
   * Alteração **de um militar** segue a regra de sempre, de `common/escopo.ts`:
   * soldado da companhia dele. Alteração **de um posto inteiro** vale para o
   * batalhão todo, em todas as companhias — essa é do gerente, sempre.
   */
  private async exigirEscopoDoAlvo(
    usuario: UsuarioAtual,
    alvo: { militarId?: number | null; postoId?: number | null },
  ) {
    if (usuario.papel === 'ADMIN') return;

    if (alvo.postoId) {
      const posto = await this.postos.findOne({ where: { id: alvo.postoId } });
      throw new ForbiddenException(
        `Alteração para a graduação ${posto?.abreviacao ?? ''} inteira vale para todas as ` +
          'companhias: só o gerente da escala lança. Peça pela aba de solicitações.',
      );
    }

    if (!alvo.militarId) return;
    const militar = await this.militares.findOne({
      where: { id: alvo.militarId },
      relations: { posto: true },
    });
    if (!militar) throw new NotFoundException('Militar não encontrado');
    if (!podeGerenciarMilitar(usuario, militar)) {
      throw new ForbiddenException(
        `${militar.posto?.abreviacao ?? ''} ${militar.nomeGuerra} não está entre os militares ` +
          'que você pode alterar: confira a companhia e a graduação dele — de cabo para cima, ' +
          'quem altera é o gerente da escala. Use a aba de solicitações.',
      );
    }
  }

  /** Por padrão só o que ainda vale; `tudo=1` traz o histórico. */
  async listar(tudo = false, usuario?: UsuarioAtual) {
    const hoje = hojeYmd();
    const where = tudo
      ? {}
      : [{ dataFim: MoreThanOrEqual(hoje) }, { dataFim: IsNull() }];
    const lista = await this.repo.find({
      where,
      relations: { militar: { posto: true }, posto: true, funcao: true },
      order: { dataInicio: 'DESC', id: 'DESC' },
    });
    // A lista é consulta e mostra tudo — o sargenteante precisa saber o que
    // pesa na escala. O que o recorte governa são os botões, e é isso que
    // `podeEditar` carrega para a tela.
    const podeEditar = (a: AlteracaoExcepcional) =>
      !usuario ||
      usuario.papel === 'ADMIN' ||
      (!a.postoId && !!a.militar && podeGerenciarMilitar(usuario, a.militar));
    return lista.map((a) => ({
      id: a.id,
      tipo: a.tipo,
      militarId: a.militarId,
      nomeGuerra: a.militar?.nomeGuerra ?? null,
      postoAbrev: a.militar?.posto?.abreviacao ?? a.posto?.abreviacao ?? null,
      companhia: a.militar?.companhia ?? null,
      /** Preenchido quando a alteração vale para o posto inteiro. */
      postoId: a.postoId,
      postoNome: a.posto?.nome ?? null,
      funcaoId: a.funcaoId,
      funcaoNome: a.funcao?.nome ?? null,
      escalas: a.escalas ?? [],
      diasSemana: a.diasSemana ?? [],
      dataInicio: a.dataInicio,
      dataFim: a.dataFim,
      motivo: a.motivo,
      emVigor: a.dataInicio <= hoje && (!a.dataFim || hoje <= a.dataFim),
      podeEditar: podeEditar(a),
    }));
  }

  async criar(dto: AlteracaoDto, usuario: UsuarioAtual) {
    await this.exigirEscopoDoAlvo(usuario, dto);
    const dados = await this.validar(dto);
    const salva = await this.repo.save(this.repo.create(dados));
    return (await this.listar(true)).find((a) => a.id === salva.id);
  }

  /**
   * Mesma alteração para vários militares de uma vez — é o caso de um curso
   * com turma inteira, ou de liberar um posto todo para cobrir um serviço.
   */
  async criarEmLote(dto: AlteracoesEmLoteDto, usuario: UsuarioAtual) {
    const ids = [...new Set(dto.militarIds ?? [])];
    if (!ids.length) throw new BadRequestException('Escolha ao menos um militar.');
    const achados = await this.militares.count({ where: { id: In(ids) } });
    if (achados !== ids.length) {
      throw new BadRequestException('Um dos militares informados não existe mais.');
    }
    // Lote é tudo ou nada: um militar fora do escopo barra o lançamento, em vez
    // de gravar "quase todos" e deixar o sargenteante sem saber quem ficou.
    for (const militarId of ids) await this.exigirEscopoDoAlvo(usuario, { militarId });
    const base = await this.validar({ ...dto, militarId: ids[0] });
    const criadas = await this.repo.save(
      ids.map((militarId) => this.repo.create({ ...base, militarId, postoId: null })),
    );
    return { criadas: criadas.length };
  }

  async atualizar(id: number, dto: AlteracaoDto, usuario: UsuarioAtual) {
    const atual = await this.repo.findOne({ where: { id } });
    if (!atual) throw new NotFoundException('Alteração não encontrada');
    // O alvo de antes e o de depois: conferir só o novo deixaria editar a
    // alteração de um militar de fora apontando-a para um soldado da casa.
    await this.exigirEscopoDoAlvo(usuario, atual);
    await this.exigirEscopoDoAlvo(usuario, dto);
    await this.repo.update(id, await this.validar(dto));
    return (await this.listar(true)).find((a) => a.id === id);
  }

  async remover(id: number, usuario: UsuarioAtual) {
    const atual = await this.repo.findOne({ where: { id } });
    if (!atual) throw new NotFoundException('Alteração não encontrada');
    await this.exigirEscopoDoAlvo(usuario, atual);
    const r = await this.repo.delete(id);
    if (!r.affected) throw new NotFoundException('Alteração não encontrada');
    return { ok: true };
  }

  /** Apaga várias de uma vez, para desfazer um lançamento em lote. */
  async removerVarias(ids: number[], usuario: UsuarioAtual) {
    const lista = [...new Set(ids ?? [])];
    if (!lista.length) throw new BadRequestException('Nada para remover.');
    for (const id of lista) {
      const atual = await this.repo.findOne({ where: { id } });
      if (atual) await this.exigirEscopoDoAlvo(usuario, atual);
    }
    const r = await this.repo.delete(lista);
    return { removidas: r.affected ?? 0 };
  }

  private async validar(dto: AlteracaoDto) {
    if (!isYmd(dto.dataInicio)) throw new BadRequestException('Data inicial inválida');
    const fim = this.calcularFim(dto);
    if (fim && fim < dto.dataInicio) {
      throw new BadRequestException('A data final não pode ser antes da inicial');
    }
    const temMilitar = dto.militarId != null;
    const temPosto = dto.postoId != null;
    if (temMilitar === temPosto) {
      throw new BadRequestException(
        'Escolha um militar OU um posto inteiro — não os dois, nem nenhum.',
      );
    }
    if (temMilitar && !(await this.militares.findOne({ where: { id: dto.militarId! } }))) {
      throw new NotFoundException('Militar não encontrado');
    }
    if (temPosto && !(await this.postos.findOne({ where: { id: dto.postoId! } }))) {
      throw new NotFoundException('Posto não encontrado');
    }
    if (dto.funcaoId != null && !(await this.funcoes.findOne({ where: { id: dto.funcaoId } }))) {
      throw new NotFoundException('Função não encontrada');
    }
    // PERMITE sem serviço seria "pode tirar qualquer coisa", que não é exceção
    // nenhuma — e deixaria o posto da vaga sem efeito prático.
    if (dto.tipo === 'PERMITE' && dto.funcaoId == null) {
      throw new BadRequestException(
        'Para liberar, diga qual serviço. Liberar todos de uma vez tornaria a ' +
          'restrição de posto sem efeito.',
      );
    }
    const diasSemana = [...new Set(dto.diasSemana ?? [])].sort();
    if (diasSemana.some((d) => d < 0 || d > 6)) {
      throw new BadRequestException('Dia da semana inválido (0 = domingo a 6 = sábado)');
    }
    if (diasSemana.length === 7) {
      throw new BadRequestException(
        'Marcar os sete dias é o mesmo que não marcar nenhum — deixe em branco.',
      );
    }
    return {
      tipo: dto.tipo,
      militarId: dto.militarId ?? null,
      postoId: dto.postoId ?? null,
      funcaoId: dto.funcaoId ?? null,
      escalas: dto.escalas?.length ? dto.escalas : null,
      diasSemana: diasSemana.length ? diasSemana : null,
      dataInicio: dto.dataInicio,
      dataFim: fim,
      motivo: (dto.motivo ?? '').trim(),
    };
  }

  /** Aceita data final, número de dias, ou nenhum dos dois (sem prazo). */
  private calcularFim(dto: AlteracaoDto): string | null {
    if (dto.semPrazo) return null;
    if (dto.dataFim) {
      if (!isYmd(dto.dataFim)) throw new BadRequestException('Data final inválida');
      return dto.dataFim;
    }
    if (dto.dias && dto.dias > 0) return addDays(dto.dataInicio, dto.dias - 1);
    throw new BadRequestException(
      'Informe a data final, a quantidade de dias, ou marque "sem prazo".',
    );
  }
}

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Controller('alteracoes')
export class AlteracoesController {
  constructor(private readonly svc: AlteracoesService) {}

  @Get()
  listar(@UsuarioAtualDecorator() usuario: UsuarioAtual, @Query('tudo') tudo?: string) {
    return this.svc.listar(tudo === '1' || tudo === 'true', usuario);
  }

  @Permite('ALTERACOES')
  @Post()
  criar(@Body() dto: AlteracaoDto, @UsuarioAtualDecorator() usuario: UsuarioAtual) {
    return this.svc.criar(dto, usuario);
  }

  @Permite('ALTERACOES')
  @Post('lote')
  criarEmLote(
    @Body() dto: AlteracoesEmLoteDto,
    @UsuarioAtualDecorator() usuario: UsuarioAtual,
  ) {
    return this.svc.criarEmLote(dto, usuario);
  }

  @Permite('ALTERACOES')
  /**
   * Remoção em lote. Sem tela por enquanto: a tela cria em lote e remove uma a
   * uma. Fica porque a remoção em massa foi pedida junto com a criação, e expor
   * é uma linha quando a tela precisar.
   */
  @Post('remover-lote')
  removerVarias(
    @Body() dto: { ids: number[] },
    @UsuarioAtualDecorator() usuario: UsuarioAtual,
  ) {
    return this.svc.removerVarias(dto?.ids ?? [], usuario);
  }

  @Permite('ALTERACOES')
  @Put(':id')
  atualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AlteracaoDto,
    @UsuarioAtualDecorator() usuario: UsuarioAtual,
  ) {
    return this.svc.atualizar(id, dto, usuario);
  }

  @Permite('ALTERACOES')
  @Delete(':id')
  remover(@Param('id', ParseIntPipe) id: number, @UsuarioAtualDecorator() usuario: UsuarioAtual) {
    return this.svc.remover(id, usuario);
  }
}
