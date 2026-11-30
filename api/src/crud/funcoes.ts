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
import { Between, DataSource, In, Repository } from 'typeorm';
import { JwtAuthGuard, PapeisGuard, PermissoesGuard } from '../auth/guards';
import {
  Permite,
  Usuario as UsuarioAtualDecorator,
  UsuarioAtual,
} from '../auth/usuario-atual';
import { podeGerenciarMilitar } from '../common/escopo';
import {
  Escalacao,
  Funcao,
  FuncaoDia,
  FuncaoPeriodo,
  FuncaoVaga,
  VagaExcecao,
  Militar,
  Posto,
} from '../entities';
import { CompanhiasService } from './companhias';
import { isYmd } from '../common/date-utils';
import { cotaDaVaga, tipoDoDia } from '../escala/planejador';
import { normalizar } from '../common/texto';
import {
  ConcorrentesDto,
  DiasDaFuncaoDto,
  ExcecaoVagaDto,
  ExcecoesVagaDto,
  FuncaoDto,
  OrdemDto,
  PeriodosDaFuncaoDto,
  VagasDto,
} from './dto';

@Injectable()
export class FuncoesService {
  constructor(
    @InjectRepository(Funcao) private readonly repo: Repository<Funcao>,
    @InjectRepository(FuncaoVaga) private readonly vagas: Repository<FuncaoVaga>,
    @InjectRepository(VagaExcecao) private readonly excecoes: Repository<VagaExcecao>,
    @InjectRepository(FuncaoDia) private readonly diasDaFuncao: Repository<FuncaoDia>,
    @InjectRepository(FuncaoPeriodo) private readonly periodos: Repository<FuncaoPeriodo>,
    @InjectRepository(Escalacao) private readonly escalacoes: Repository<Escalacao>,
    @InjectRepository(Militar) private readonly militares: Repository<Militar>,
    @InjectRepository(Posto) private readonly postos: Repository<Posto>,
    private readonly companhias: CompanhiasService,
    private readonly ds: DataSource,
  ) {}

  /** A tela quer os postos como lista de ids; a entidade guarda a relação. */
  private paraTela(f: Funcao) {
    return {
      ...f,
      vagas: (f.vagas ?? [])
        .map((v) => ({
          id: v.id,
          postoIds: (v.postos ?? []).map((p) => p.id).sort((a, b) => a - b),
          qtdPreta: v.qtdPreta,
          qtdVermelha: v.qtdVermelha,
          qtdCorrida: v.qtdCorrida,
          diasSemana: v.diasSemana ?? null,
          qtd: v.qtd ?? null,
          companhia: v.companhia ?? '',
          rotulo: v.rotulo ?? '',
        }))
        .sort((a, b) => a.companhia.localeCompare(b.companhia) || a.id - b.id),
      dias: (f.dias ?? []).map((d) => d.data).sort(),
      periodos: (f.periodos ?? [])
        .map((p) => ({
          id: p.id,
          tipo: p.tipo,
          dataInicio: p.dataInicio,
          dataFim: p.dataFim,
          motivo: p.motivo,
        }))
        .sort((a, b) => a.dataInicio.localeCompare(b.dataInicio)),
    };
  }

  async listar() {
    const funcoes = await this.repo.find({
      relations: { vagas: { postos: true }, dias: true, periodos: true },
      order: { ordem: 'ASC', id: 'ASC' },
    });
    return funcoes.map((f) => this.paraTela(f));
  }

  async criar(dto: FuncaoDto) {
    if (await this.repo.findOne({ where: { nome: dto.nome } })) {
      throw new BadRequestException(`Já existe a função "${dto.nome}"`);
    }
    const bruto = await this.repo
      .createQueryBuilder('f')
      .select('MAX(f.ordem)', 'max')
      .getRawOne<{ max: number | null }>();
    const max = bruto?.max ?? 0;
    const funcao = await this.repo.save(
      this.repo.create({
        nome: dto.nome,
        sistema: dto.sistema,
        ativo: dto.ativo ?? true,
        exigeHabilitacao: dto.exigeHabilitacao ?? false,
        preferenciaAntiguidade: dto.preferenciaAntiguidade ?? 'INDIFERENTE',
        intervaloMinimo: dto.intervaloMinimo ?? null,
        contaFolga: dto.contaFolga ?? true,
        rotuloBI: (dto.rotuloBI ?? dto.nome).trim(),
        secaoBI: dto.secaoBI ?? 'INTERNA',
        mostrarVazioBI: dto.mostrarVazioBI ?? false,
        ordemBI: dto.ordemBI ?? (max + 1) * 10,
        ordem: max + 1,
      }),
    );
    if (dto.vagas?.length) await this.definirVagas(funcao.id, dto.vagas);
    return this.repo.findOne({ where: { id: funcao.id }, relations: { vagas: true } });
  }

  async atualizar(id: number, dto: FuncaoDto) {
    const funcao = await this.repo.findOne({ where: { id } });
    if (!funcao) throw new NotFoundException('Função não encontrada');
    const homonimo = await this.repo.findOne({ where: { nome: dto.nome } });
    if (homonimo && homonimo.id !== id) throw new BadRequestException(`Já existe a função "${dto.nome}"`);
    funcao.nome = dto.nome;
    funcao.sistema = dto.sistema;
    if (dto.ativo !== undefined) funcao.ativo = dto.ativo;
    if (dto.exigeHabilitacao !== undefined) funcao.exigeHabilitacao = dto.exigeHabilitacao;
    if (dto.preferenciaAntiguidade !== undefined) {
      funcao.preferenciaAntiguidade = dto.preferenciaAntiguidade;
    }
    if (dto.intervaloMinimo !== undefined) {
      funcao.intervaloMinimo = dto.intervaloMinimo;
    }
    if (dto.maisAntigoQueFuncaoId !== undefined) {
      funcao.maisAntigoQueFuncaoId = await this.conferirHierarquia(id, dto.maisAntigoQueFuncaoId);
    }
    if (dto.contaFolga !== undefined) funcao.contaFolga = dto.contaFolga;
    if (dto.rotuloBI !== undefined) funcao.rotuloBI = dto.rotuloBI.trim();
    if (dto.secaoBI !== undefined) funcao.secaoBI = dto.secaoBI;
    if (dto.mostrarVazioBI !== undefined) funcao.mostrarVazioBI = dto.mostrarVazioBI;
    if (dto.ordemBI !== undefined) funcao.ordemBI = dto.ordemBI;
    if (dto.rotuloPrevisao !== undefined) funcao.rotuloPrevisao = dto.rotuloPrevisao.trim();
    if (dto.ordemPrevisao !== undefined) funcao.ordemPrevisao = dto.ordemPrevisao;
    if (dto.naPrevisao !== undefined) funcao.naPrevisao = dto.naPrevisao;
    await this.repo.save(funcao);
    if (dto.vagas) await this.definirVagas(id, dto.vagas);
    return this.repo.findOne({ where: { id }, relations: { vagas: true } });
  }

  /**
   * Confere o par "mais antigo que".
   *
   * Dois cuidados: a função apontada tem de existir, e nenhuma pode apontar
   * para si mesma nem para quem já aponta de volta — um par circular pediria
   * que A fosse mais antigo que B e B mais antigo que A ao mesmo tempo.
   */
  private async conferirHierarquia(id: number, alvo: number | null): Promise<number | null> {
    if (alvo === null || alvo === undefined) return null;
    if (alvo === id) {
      throw new BadRequestException('A função não pode exigir ser mais antiga que ela mesma');
    }
    const outra = await this.repo.findOne({ where: { id: alvo } });
    if (!outra) throw new NotFoundException('A função apontada não existe');
    if (outra.maisAntigoQueFuncaoId === id) {
      throw new BadRequestException(
        `"${outra.nome}" já exige ser mais antiga que esta função. Desfaça lá antes de inverter aqui.`,
      );
    }
    return alvo;
  }


  // ------------------------------------------- exceções de cota por data

  /**
   * As cotas trocadas num dia específico.
   *
   * O padrão semanal resolve a rotina; isto resolve o dia que fugiu dela —
   * exercício, instrução, feriado no meio da semana — sem obrigar o brigada a
   * desmontar o padrão e remontar depois.
   */
  listarExcecoes(funcaoId: number, inicio?: string, fim?: string) {
    const periodo = inicio && fim && isYmd(inicio) && isYmd(fim)
      ? { data: Between(inicio, fim) }
      : {};
    return this.excecoes.find({
      where: { funcaoId, ...periodo },
      order: { data: 'ASC', companhia: 'ASC' },
    });
  }

  /** Grava a exceção do dia; regravar o mesmo dia e companhia substitui. */
  async definirExcecao(funcaoId: number, dto: ExcecaoVagaDto) {
    const funcao = await this.repo.findOne({ where: { id: funcaoId } });
    if (!funcao) throw new NotFoundException('Função não encontrada');
    const companhia = (dto.companhia ?? '').trim();
    if (companhia) {
      const cadastrada = await this.companhias.nomeCanonico(companhia);
      const existe = (await this.companhias.listar()).some((c) => c.nome === cadastrada);
      if (!existe) {
        throw new BadRequestException(
          `A companhia "${companhia}" não está cadastrada. Cadastre-a em Companhias.`,
        );
      }
    }
    const nome = companhia ? await this.companhias.nomeCanonico(companhia) : '';
    const atual = await this.excecoes.findOne({
      where: { funcaoId, companhia: nome, data: dto.data },
    });
    if (atual) {
      await this.excecoes.update(atual.id, { qtd: dto.qtd, motivo: (dto.motivo ?? '').trim() });
      return this.excecoes.findOne({ where: { id: atual.id } });
    }
    return this.excecoes.save(
      this.excecoes.create({
        funcaoId,
        companhia: nome,
        data: dto.data,
        qtd: dto.qtd,
        motivo: (dto.motivo ?? '').trim(),
      }),
    );
  }

  /**
   * Grava várias cotas de dia de uma vez.
   *
   * É como a tela da semana salva: sete dias por companhia de uma vez, em vez
   * de vinte e uma chamadas. Cota igual à do padrão é **apagada** em vez de
   * gravada — guardar uma exceção que não excetua nada só encheria a tabela e
   * esconderia o padrão de quem for ler depois.
   */
  async definirExcecoesEmLote(funcaoId: number, lista: ExcecaoVagaDto[]) {
    const funcao = await this.repo.findOne({
      where: { id: funcaoId },
      relations: { vagas: { postos: true } },
    });
    if (!funcao) throw new NotFoundException('Função não encontrada');

    const cadastradas = await this.companhias.listar();
    const resolvida = new Map<string, string>();
    for (const e of lista) {
      const bruta = (e.companhia ?? '').trim();
      if (!bruta) {
        resolvida.set('', '');
        continue;
      }
      const nome = await this.companhias.nomeCanonico(bruta);
      if (!cadastradas.some((c) => c.nome === nome)) {
        throw new BadRequestException(
          `A companhia "${bruta}" não está cadastrada. Cadastre-a em Companhias.`,
        );
      }
      resolvida.set(bruta, nome);
    }

    let gravadas = 0;
    let apagadas = 0;
    await this.ds.transaction(async (m) => {
      for (const e of lista) {
        const companhia = resolvida.get((e.companhia ?? '').trim()) ?? '';
        const atual = await m.findOne(VagaExcecao, {
          where: { funcaoId, companhia, data: e.data },
        });
        const padrao = this.cotaPadrao(funcao, companhia, e.data);
        if (e.qtd === padrao) {
          if (atual) {
            await m.delete(VagaExcecao, atual.id);
            apagadas++;
          }
          continue;
        }
        if (atual) {
          await m.update(VagaExcecao, atual.id, { qtd: e.qtd, motivo: (e.motivo ?? '').trim() });
        } else {
          await m.insert(VagaExcecao, {
            funcaoId,
            companhia,
            data: e.data,
            qtd: e.qtd,
            motivo: (e.motivo ?? '').trim(),
          });
        }
        gravadas++;
      }
    });
    return { gravadas, apagadas };
  }

  /** A cota que o padrão da função daria àquela companhia naquele dia. */
  private cotaPadrao(funcao: Funcao, companhia: string, data: string): number {
    const tipo = funcao.sistema === 'CORRIDA' ? 'CORRIDA' : tipoDoDia(data, {});
    return (funcao.vagas ?? [])
      .filter((v) => normalizar(v.companhia ?? '') === normalizar(companhia))
      .reduce(
        (t, v) =>
          t +
          cotaDaVaga(
            {
              funcaoId: v.funcaoId,
              postoIds: (v.postos ?? []).map((p) => p.id),
              qtdPreta: v.qtdPreta,
              qtdVermelha: v.qtdVermelha,
              qtdCorrida: v.qtdCorrida,
              companhia: v.companhia ?? '',
              diasSemana: v.diasSemana,
              qtd: v.qtd,
            },
            tipo,
            data,
          ),
        0,
      );
  }

  async removerExcecao(id: number) {
    const r = await this.excecoes.delete(id);
    if (!r.affected) throw new NotFoundException('Exceção não encontrada');
    return { ok: true };
  }

  async remover(id: number) {
    const quantas = await this.escalacoes.count({ where: { funcaoId: id } });
    if (quantas > 0) {
      throw new BadRequestException(
        `Esta função já aparece em ${quantas} escalação(ões). Desative-a em vez de removê-la, para não apagar o histórico que sustenta a contagem de folga.`,
      );
    }
    // A coluna é um id solto, sem chave estrangeira: sem limpar, quem apontava
    // para esta função ficaria exigindo antiguidade contra algo que não existe.
    await this.repo.update({ maisAntigoQueFuncaoId: id }, { maisAntigoQueFuncaoId: null });
    const r = await this.repo.delete(id);
    if (!r.affected) throw new NotFoundException('Função não encontrada');
    return { ok: true };
  }

  async reordenar(ids: number[]) {
    await this.ds.transaction(async (m) => {
      for (const [indice, id] of ids.entries()) {
        await m.update(Funcao, id, { ordem: indice + 1 });
      }
    });
    return this.listar();
  }

  /**
   * Define em lote quem concorre a esta função, poupando abrir militar por
   * militar. Guardamos a exceção (quem NÃO concorre), então marcar é apagar o
   * bloqueio e desmarcar é gravá-lo.
   */
  async definirConcorrentes(funcaoId: number, dto: ConcorrentesDto, usuario: UsuarioAtual) {
    if (!(await this.repo.findOne({ where: { id: funcaoId } }))) {
      throw new NotFoundException('Função não encontrada');
    }
    // Marcar quem concorre é alteração **de militar**, apesar de morar na tela
    // de funções: vale a regra de `common/escopo.ts`, companhia e graduação.
    if (usuario.papel !== 'ADMIN') {
      const alvos = [...new Set([...(dto.concorrem ?? []), ...(dto.naoConcorrem ?? [])])];
      for (const id of alvos) {
        const m = await this.militares.findOne({ where: { id }, relations: { posto: true } });
        if (m && !podeGerenciarMilitar(usuario, m)) {
          throw new ForbiddenException(
            `${m.posto?.abreviacao ?? ''} ${m.nomeGuerra} não está entre os militares que você ` +
              'pode alterar: confira a companhia e a graduação dele — de cabo para cima, quem ' +
              'altera é o gerente da escala.',
          );
        }
      }
    }
    const concorrem = [...new Set(dto.concorrem ?? [])];
    const naoConcorrem = [...new Set(dto.naoConcorrem ?? [])];
    const repetido = concorrem.find((id) => naoConcorrem.includes(id));
    if (repetido !== undefined) {
      throw new BadRequestException('Um militar não pode estar nas duas listas ao mesmo tempo');
    }
    const todos = [...concorrem, ...naoConcorrem];
    if (todos.length) {
      const achados = await this.militares.count({ where: { id: In(todos) } });
      if (achados !== todos.length) {
        throw new BadRequestException('Um dos militares informados não existe mais');
      }
    }

    await this.ds.transaction(async (m) => {
      // Apaga os bloqueios dos dois conjuntos e regrava só os de quem não concorre.
      if (todos.length) {
        await m
          .createQueryBuilder()
          .delete()
          .from('militar_funcao_bloqueio')
          .where('funcaoId = :funcaoId AND militarId IN (:...ids)', { funcaoId, ids: todos })
          .execute();
      }
      if (naoConcorrem.length) {
        await m
          .createQueryBuilder()
          .insert()
          .into('militar_funcao_bloqueio', ['militarId', 'funcaoId'])
          .values(naoConcorrem.map((militarId) => ({ militarId, funcaoId })))
          .execute();
      }
    });

    return { concorrem: concorrem.length, naoConcorrem: naoConcorrem.length };
  }

  /** Requisito 13: quantos militares de cada posto entram por dia nesta função. */
  async definirVagas(funcaoId: number, lista: VagasDto['vagas']) {
    if (!(await this.repo.findOne({ where: { id: funcaoId } }))) {
      throw new NotFoundException('Função não encontrada');
    }

    // Duas linhas com o mesmo conjunto de postos, a mesma companhia e os mesmos
    // dias da semana seriam indistinguíveis na hora de conferir o que já está
    // preenchido. Com dias diferentes elas convivem — é assim que a mesma
    // companhia entra com cotas diferentes em dias diferentes.
    const chaves = lista.map(
      (v) =>
        `${[...(v.postoIds ?? [])].sort((a, b) => a - b).join('-')}` +
        `:${normalizar(v.companhia ?? '')}` +
        `:${[...(v.diasSemana ?? [])].sort((a, b) => a - b).join(',')}`,
    );
    const repetida = chaves.find((c, i) => chaves.indexOf(c) !== i);
    if (repetida !== undefined) {
      throw new BadRequestException(
        'Há duas linhas com os mesmos postos, a mesma companhia e os mesmos dias da semana',
      );
    }

    const todosPostos = [...new Set(lista.flatMap((v) => v.postoIds ?? []))];
    const postos = todosPostos.length
      ? await this.postos.find({ where: { id: In(todosPostos) } })
      : [];
    if (postos.length !== todosPostos.length) {
      throw new BadRequestException('Uma das vagas aponta para um posto que não existe mais');
    }
    const postoPorId = new Map(postos.map((p) => [p.id, p]));

    // A companhia da vaga é conferida contra o cadastro: ela precisa casar
    // exatamente com a do militar e com a do sargenteante, e um "2ª Cia" contra
    // "2ª Cia" deixaria a vaga sem ninguém elegível, sem erro na tela.
    const companhiaDaVaga = new Map<string, string>();
    for (const v of lista) {
      const bruta = (v.companhia ?? '').trim();
      if (!bruta) continue;
      const cadastrada = await this.companhias.nomeCanonico(bruta);
      const existe = (await this.companhias.listar()).some((c) => c.nome === cadastrada);
      if (!existe) {
        throw new BadRequestException(
          `A companhia "${bruta}" não está cadastrada. Cadastre-a em Companhias antes de repartir a vaga.`,
        );
      }
      companhiaDaVaga.set(bruta, cadastrada);
    }

    await this.ds.transaction(async (m) => {
      const antigas = await m.find(FuncaoVaga, { where: { funcaoId } });
      if (antigas.length) await m.remove(antigas);

      // Guarda só as linhas que de fato escalam alguém: sem posto ou com tudo
      // zerado, a linha não tem efeito nenhum.
      const uteis = lista.filter((v) => {
        if (!(v.postoIds ?? []).length) return false;
        // Linha por dia da semana conta pela cota própria; a antiga, pelas
        // quantidades por tipo de dia.
        if (v.diasSemana?.length) return (v.qtd ?? 0) > 0;
        return v.qtdPreta + v.qtdVermelha + v.qtdCorrida > 0;
      });
      for (const v of uteis) {
        const vaga = m.create(FuncaoVaga, {
          funcaoId,
          postoId: null,
          postos: v.postoIds.map((id) => postoPorId.get(id)!),
          qtdPreta: v.qtdPreta,
          qtdVermelha: v.qtdVermelha,
          qtdCorrida: v.qtdCorrida,
          diasSemana: v.diasSemana?.length ? [...new Set(v.diasSemana)].sort() : null,
          qtd: v.diasSemana?.length ? (v.qtd ?? 0) : null,
          companhia: companhiaDaVaga.get((v.companhia ?? '').trim()) ?? '',
          rotulo: (v.rotulo ?? '').trim(),
        });
        await m.save(vaga);
      }
    });

    const atualizada = await this.repo.findOne({
      where: { id: funcaoId },
      relations: { vagas: { postos: true }, dias: true, periodos: true },
    });
    if (!atualizada) throw new NotFoundException('Função não encontrada');
    return this.paraTela(atualizada);
  }

  /**
   * Períodos que ligam ou desligam o serviço.
   *
   * SUSPENSO é para o serviço que existe mas não acontece de tal dia a tal dia.
   * SOMENTE é para o que só existe em certas épocas — o Auxiliar do Cabo da
   * Guarda, que é escalado apenas em época de curso: em vez de marcar dia por
   * dia, o brigada informa o período.
   */
  async definirPeriodos(funcaoId: number, dto: PeriodosDaFuncaoDto) {
    if (!(await this.repo.findOne({ where: { id: funcaoId } }))) {
      throw new NotFoundException('Função não encontrada');
    }
    const lista = dto.periodos ?? [];
    const invertido = lista.find((p) => p.dataFim < p.dataInicio);
    if (invertido) {
      throw new BadRequestException(
        `O período que começa em ${invertido.dataInicio} termina antes de começar.`,
      );
    }

    await this.ds.transaction(async (m) => {
      const antigos = await m.find(FuncaoPeriodo, { where: { funcaoId } });
      if (antigos.length) await m.remove(antigos);
      if (lista.length) {
        await m.save(
          lista.map((p) =>
            m.create(FuncaoPeriodo, {
              funcaoId,
              tipo: p.tipo,
              dataInicio: p.dataInicio,
              dataFim: p.dataFim,
              motivo: (p.motivo ?? '').trim(),
            }),
          ),
        );
      }
    });

    const atualizada = await this.repo.findOne({
      where: { id: funcaoId },
      relations: { vagas: { postos: true }, dias: true, periodos: true },
    });
    if (!atualizada) throw new NotFoundException('Função não encontrada');
    return this.paraTela(atualizada);
  }

  /**
   * Em quais dias um serviço de ocorrência eventual acontece.
   *
   * Serviço externo cai em poucas datas do mês. Antes disto, a única forma de
   * representá-lo era dar vaga todo dia e apagar na mão os dias em que não há
   * serviço — trabalho repetido e fonte de engano. Agora o brigada marca os
   * dias e o sistema só escala neles.
   */
  async definirDias(funcaoId: number, dto: DiasDaFuncaoDto) {
    if (!(await this.repo.findOne({ where: { id: funcaoId } }))) {
      throw new NotFoundException('Função não encontrada');
    }
    const datas = [...new Set(dto.dias ?? [])].sort();

    await this.ds.transaction(async (m) => {
      await m.update(Funcao, funcaoId, { somenteDiasMarcados: dto.somenteDiasMarcados });
      const antigos = await m.find(FuncaoDia, { where: { funcaoId } });
      if (antigos.length) await m.remove(antigos);
      if (datas.length) {
        await m.save(datas.map((data) => m.create(FuncaoDia, { funcaoId, data })));
      }
    });

    const atualizada = await this.repo.findOne({
      where: { id: funcaoId },
      relations: { vagas: { postos: true }, dias: true, periodos: true },
    });
    if (!atualizada) throw new NotFoundException('Função não encontrada');
    return this.paraTela(atualizada);
  }
}

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Controller('funcoes')
export class FuncoesController {
  constructor(private readonly svc: FuncoesService) {}

  @Get()
  listar() {
    return this.svc.listar();
  }

  @Permite('FUNCOES')
  @Post()
  criar(@Body() dto: FuncaoDto) {
    return this.svc.criar(dto);
  }

  @Permite('FUNCOES')
  @Put('ordem')
  reordenar(@Body() dto: OrdemDto) {
    return this.svc.reordenar(dto.ids);
  }

  @Permite('FUNCOES')
  @Put(':id')
  atualizar(@Param('id', ParseIntPipe) id: number, @Body() dto: FuncaoDto) {
    return this.svc.atualizar(id, dto);
  }

  @Permite('FUNCOES')
  @Put(':id/concorrentes')
  concorrentes(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ConcorrentesDto,
    @UsuarioAtualDecorator() usuario: UsuarioAtual,
  ) {
    return this.svc.definirConcorrentes(id, dto, usuario);
  }

  @Permite('FUNCOES')
  @Put(':id/vagas')
  vagas(@Param('id', ParseIntPipe) id: number, @Body() dto: VagasDto) {
    return this.svc.definirVagas(id, dto.vagas);
  }

  @Permite('FUNCOES')
  @Put(':id/periodos')
  periodos(@Param('id', ParseIntPipe) id: number, @Body() dto: PeriodosDaFuncaoDto) {
    return this.svc.definirPeriodos(id, dto);
  }

  @Permite('FUNCOES')
  @Put(':id/dias')
  dias(@Param('id', ParseIntPipe) id: number, @Body() dto: DiasDaFuncaoDto) {
    return this.svc.definirDias(id, dto);
  }

  /**
   * Exceções de cota num dia. Leitura livre para quem tem sessão, como as
   * outras leituras de cadastro — a Escala do dia precisa delas para mostrar o
   * previsto certo.
   */
  @Get(':id/excecoes')
  excecoes(
    @Param('id', ParseIntPipe) id: number,
    @Query('inicio') inicio?: string,
    @Query('fim') fim?: string,
  ) {
    return this.svc.listarExcecoes(id, inicio, fim);
  }

  @Permite('FUNCOES')
  @Put(':id/excecoes')
  definirExcecao(@Param('id', ParseIntPipe) id: number, @Body() dto: ExcecaoVagaDto) {
    return this.svc.definirExcecao(id, dto);
  }

  @Permite('FUNCOES')
  @Put(':id/excecoes/lote')
  definirExcecoesEmLote(@Param('id', ParseIntPipe) id: number, @Body() dto: ExcecoesVagaDto) {
    return this.svc.definirExcecoesEmLote(id, dto.excecoes);
  }

  @Permite('FUNCOES')
  @Delete('excecoes/:excecaoId')
  removerExcecao(@Param('excecaoId', ParseIntPipe) id: number) {
    return this.svc.removerExcecao(id);
  }

  @Permite('FUNCOES')
  @Delete(':id')
  remover(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remover(id);
  }
}
