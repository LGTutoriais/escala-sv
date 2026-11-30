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
import { In, MoreThanOrEqual, Repository } from 'typeorm';
import { JwtAuthGuard, PapeisGuard, PermissoesGuard } from '../auth/guards';
import {
  Permite,
  UsuarioAtual,
  UsuarioAtual as UsuarioAtualTipo,
  Usuario as UsuarioAtualDecorator,
} from '../auth/usuario-atual';
import { podeGerenciarMilitar } from '../common/escopo';
import { addDays, diffDays, hojeYmd } from '../common/date-utils';
import { Dispensa, Escalacao, Militar } from '../entities';
import { TipoEscala } from '../common/enums';
import { fimDaIndisponibilidade, inicioDaIndisponibilidade } from '../escala/planejador';
import { EscalaService } from '../escala/escala.service';
import { DiasService } from './dias';
import { DispensaDto, DispensaLoteDto } from './dto';

@Injectable()
export class DispensasService {
  constructor(
    @InjectRepository(Dispensa) private readonly repo: Repository<Dispensa>,
    @InjectRepository(Militar) private readonly militares: Repository<Militar>,
    @InjectRepository(Escalacao) private readonly escalacoes: Repository<Escalacao>,
    private readonly dias: DiasService,
    private readonly escala: EscalaService,
  ) {}

  /**
   * O militar está entre os que esta pessoa pode retirar da escala?
   *
   * Mesma regra do resto da aplicação, de `common/escopo.ts`: companhia dele e
   * graduação que não é só do gerente. Faltava aqui, e era o furo — o
   * sargenteante retirava da escala qualquer militar do batalhão, de qualquer
   * companhia e de qualquer posto.
   */
  private async exigirEscopo(usuario: UsuarioAtualTipo, militarId: number) {
    const militar = await this.militares.findOne({
      where: { id: militarId },
      relations: { posto: true },
    });
    if (!militar) throw new NotFoundException('Militar não encontrado');
    if (!podeGerenciarMilitar(usuario, militar)) {
      throw new ForbiddenException(
        `${militar.posto?.abreviacao ?? ''} ${militar.nomeGuerra} não está entre os militares ` +
          'que você pode retirar da escala: confira a companhia e a graduação dele — de cabo ' +
          'para cima, quem altera é o gerente da escala. Use a aba de solicitações.',
      );
    }
    return militar;
  }

  listar(opcoes: { militarId?: number; vigentes?: boolean }) {
    return this.repo.find({
      where: {
        ...(opcoes.militarId ? { militarId: opcoes.militarId } : {}),
        ...(opcoes.vigentes ? { dataFim: MoreThanOrEqual(hojeYmd()) } : {}),
      },
      relations: { militar: { posto: true } },
      order: { dataInicio: 'DESC', id: 'DESC' },
    });
  }

  /**
   * Requisito 14: o brigada informa a data inicial e escolhe entre o número
   * de dias ou a data final. Normalizamos para `dataFim` nos dois casos.
   */
  private resolverFim(dto: { dias?: number; dataFim?: string; dataInicio: string }): string {
    if (dto.dias != null && dto.dataFim) {
      throw new BadRequestException(
        'Informe o número de dias OU a data final da dispensa, não os dois',
      );
    }
    if (dto.dias != null) return addDays(dto.dataInicio, dto.dias - 1);
    if (dto.dataFim) {
      if (diffDays(dto.dataInicio, dto.dataFim) < 0) {
        throw new BadRequestException('A data final da dispensa é anterior à data inicial');
      }
      return dto.dataFim;
    }
    throw new BadRequestException('Informe o número de dias ou a data final da dispensa');
  }


  /**
   * Tira o militar dos serviços que a dispensa cobre e manda a geração puxar o
   * próximo.
   *
   * Antes isto não acontecia: a dispensa entrava, a conferência acusava
   * "escalado durante a dispensa" e o militar continuava na tabela do dia até
   * alguém apagar à mão. Pior com serviço lançado à mão ou travado — que é o
   * caso dos dias que vieram dos documentos em papel —, porque a geração
   * preserva o que foi lançado à mão e nunca iria mexer naquilo.
   *
   * **Só de hoje para frente.** Dia que já passou fica como está: a escala dele
   * já foi publicada, já virou boletim, e a folga de quem serviu naquele dia se
   * apoia nele. Se o brigada lançar dispensa retroativa e quiser corrigir o
   * passado, a conferência do Painel continua apontando, e aí é remoção
   * consciente, uma a uma.
   *
   * **A folga do dispensado não é mexida.** Ela é derivada: sai do último
   * serviço que restou mais a data inicial informada no Efetivo. Removido o
   * serviço que ele não vai tirar, a contagem dele volta sozinha a correr do
   * serviço anterior — ninguém perde folga por ter sido dispensado, e ninguém
   * ganha serviço que não tirou. O único caso que pede conferência é a data de
   * folga inicial cadastrada cair justamente num dia liberado; aí devolvemos o
   * aviso em vez de adivinhar.
   */
  private async liberarServicos(dispensa: {
    militarId: number;
    dataInicio: string;
    dataFim: string;
    aguardaApresentacao?: boolean;
    dispensaDiaAnterior?: boolean;
  }) {
    const hoje = hojeYmd();
    const excecoes = await this.dias.mapaDeExcecoes(
      dispensa.dataInicio,
      addDays(dispensa.dataFim, 40),
    );
    const ate = fimDaIndisponibilidade(
      { dataFim: dispensa.dataFim, aguardaApresentacao: dispensa.aguardaApresentacao },
      excecoes,
    );
    // A véspera entra na liberação quando foi pedida: se ele já estava
    // escalado nela, o serviço sai junto.
    const comeca = inicioDaIndisponibilidade(dispensa);
    const de = comeca > hoje ? comeca : hoje;
    const vazio = { liberados: 0, dias: [] as string[], avisoFolga: null, de: null, ate: null };
    if (diffDays(de, ate) < 0) return vazio;

    // Só onde ele é quem tira o serviço. Numa troca em que ele é o titular da
    // folga, quem está de serviço é o outro: não há vaga para abrir, e desfazer
    // a troca por conta própria seria decidir no lugar de quem trocou.
    const atingidas = await this.escalacoes.find({
      where: { militarId: dispensa.militarId },
      relations: { funcao: true },
    });
    const liberar = atingidas.filter((e) => e.data >= de && e.data <= ate);
    if (!liberar.length) return vazio;

    await this.escalacoes.delete(liberar.map((e) => e.id));

    // A data de folga inicial do Efetivo é informação do brigada, não da
    // escala: se ela aponta para um dia que ele não vai mais tirar, quem
    // decide é quem cadastrou.
    const militar = await this.militares.findOne({ where: { id: dispensa.militarId } });
    const seeds: Record<TipoEscala, string | null> = {
      PRETA: militar?.dataZeroPreta ?? null,
      VERMELHA: militar?.dataZeroVermelha ?? null,
      CORRIDA: militar?.dataZeroCorrida ?? null,
    };
    const coincide = liberar.find((e) => seeds[e.tipoEscala] === e.data);
    const avisoFolga = coincide
      ? `A folga inicial cadastrada para este militar na escala ${coincide.tipoEscala.toLowerCase()} ` +
        `está em ${coincide.data}, que é um dos dias liberados. Confira em Efetivo se ela ainda vale.`
      : null;

    return {
      liberados: liberar.length,
      dias: [...new Set(liberar.map((e) => e.data))].sort(),
      avisoFolga,
      de,
      ate,
    };
  }

  /**
   * Remove os serviços cobertos e puxa o próximo de uma vez.
   *
   * A geração roda **uma** vez, no período todo: num lançamento em lote — uma
   * companhia inteira num exercício — gerar por militar refaria o mesmo
   * intervalo dezenas de vezes, com o mesmo resultado.
   */
  private async liberarEGerar(
    dispensas: {
      militarId: number;
      dataInicio: string;
      dataFim: string;
      aguardaApresentacao?: boolean;
    }[],
  ) {
    let liberados = 0;
    const dias = new Set<string>();
    const avisos: string[] = [];
    let de: string | null = null;
    let ate: string | null = null;
    for (const d of dispensas) {
      const r = await this.liberarServicos(d);
      liberados += r.liberados;
      for (const dia of r.dias) dias.add(dia);
      if (r.avisoFolga) avisos.push(r.avisoFolga);
      if (r.de && (!de || r.de < de)) de = r.de;
      if (r.ate && (!ate || r.ate > ate)) ate = r.ate;
    }
    if (liberados && de && ate) await this.escala.gerar(de, ate);
    return { liberados, dias: [...dias].sort(), avisoFolga: avisos[0] ?? null };
  }

  async criar(dto: DispensaDto, usuario: UsuarioAtualTipo) {
    await this.exigirEscopo(usuario, dto.militarId);
    const dispensa = this.repo.create({
      militarId: dto.militarId,
      dataInicio: dto.dataInicio,
      dataFim: this.resolverFim(dto),
      motivo: dto.motivo ?? '',
      aguardaApresentacao: dto.aguardaApresentacao ?? false,
      dispensaDiaAnterior: dto.dispensaDiaAnterior ?? false,
    });
    const salva = await this.repo.save(dispensa);
    return { ...salva, ...(await this.liberarEGerar([salva])) };
  }

  /**
   * Mesma dispensa para vários militares de uma vez — uma companhia inteira
   * num exercício, por exemplo. Poupa lançar um por um.
   */
  async criarLote(dto: DispensaLoteDto, usuario: UsuarioAtualTipo) {
    const ids = [...new Set(dto.militarIds)];
    const achados = await this.militares.find({ where: { id: In(ids) } });
    if (achados.length !== ids.length) {
      throw new BadRequestException('Um dos militares selecionados não existe mais');
    }
    // Lote é lote: ou todos estão no escopo, ou nenhum é lançado. Retirar
    // "quase todos" deixaria o sargenteante sem saber quem ficou de fora.
    for (const id of ids) await this.exigirEscopo(usuario, id);
    const dataFim = this.resolverFim(dto);
    const linhas = ids.map((militarId) => ({
      militarId,
      dataInicio: dto.dataInicio,
      dataFim,
      motivo: dto.motivo ?? '',
      aguardaApresentacao: dto.aguardaApresentacao ?? false,
      dispensaDiaAnterior: dto.dispensaDiaAnterior ?? false,
    }));
    await this.repo.insert(linhas);
    return {
      criadas: linhas.length,
      dataInicio: dto.dataInicio,
      dataFim,
      ...(await this.liberarEGerar(linhas)),
    };
  }

  async atualizar(id: number, dto: DispensaDto, usuario: UsuarioAtualTipo) {
    const dispensa = await this.repo.findOne({ where: { id } });
    if (!dispensa) throw new NotFoundException('Dispensa não encontrada');
    // Os dois militares: o de quem é a dispensa hoje e o que o formulário
    // passou a apontar. Conferir só o novo deixaria editar a dispensa de
    // alguém fora do escopo.
    await this.exigirEscopo(usuario, dispensa.militarId);
    await this.exigirEscopo(usuario, dto.militarId);
    dispensa.militarId = dto.militarId;
    dispensa.dataInicio = dto.dataInicio;
    dispensa.dataFim = this.resolverFim(dto);
    dispensa.motivo = dto.motivo ?? '';
    dispensa.aguardaApresentacao = dto.aguardaApresentacao ?? false;
    dispensa.dispensaDiaAnterior = dto.dispensaDiaAnterior ?? false;
    const salva = await this.repo.save(dispensa);
    // Editar também libera: esticar o período ou corrigir o militar alcança
    // dias que não estavam cobertos quando a dispensa foi lançada.
    return { ...salva, ...(await this.liberarEGerar([salva])) };
  }

  async remover(id: number, usuario: UsuarioAtualTipo) {
    const dispensa = await this.repo.findOne({ where: { id } });
    if (!dispensa) throw new NotFoundException('Dispensa não encontrada');
    await this.exigirEscopo(usuario, dispensa.militarId);
    const r = await this.repo.delete(id);
    if (!r.affected) throw new NotFoundException('Dispensa não encontrada');
    return { ok: true };
  }
}

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Controller('dispensas')
export class DispensasController {
  constructor(private readonly svc: DispensasService) {}

  @Get()
  listar(@Query('militarId') militarId?: string, @Query('vigentes') vigentes?: string) {
    return this.svc.listar({
      militarId: militarId ? Number(militarId) : undefined,
      vigentes: vigentes === 'true',
    });
  }

  @Permite('RETIRAR_ESCALA')
  @Post()
  criar(@Body() dto: DispensaDto, @UsuarioAtualDecorator() usuario: UsuarioAtual) {
    return this.svc.criar(dto, usuario);
  }

  @Permite('RETIRAR_ESCALA')
  @Post('lote')
  criarLote(@Body() dto: DispensaLoteDto, @UsuarioAtualDecorator() usuario: UsuarioAtual) {
    return this.svc.criarLote(dto, usuario);
  }

  @Permite('RETIRAR_ESCALA')
  @Put(':id')
  atualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: DispensaDto,
    @UsuarioAtualDecorator() usuario: UsuarioAtual,
  ) {
    return this.svc.atualizar(id, dto, usuario);
  }

  @Permite('RETIRAR_ESCALA')
  @Delete(':id')
  remover(@Param('id', ParseIntPipe) id: number, @UsuarioAtualDecorator() usuario: UsuarioAtual) {
    return this.svc.remover(id, usuario);
  }
}
