import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { JwtAuthGuard, PapeisGuard, PermissoesGuard } from '../auth/guards';
import { Permite } from '../auth/usuario-atual';
import { diaDaSemana, intervaloDatas, isYmd } from '../common/date-utils';
import { feriadosNoPeriodo } from '../common/feriados';
import { TipoEscala } from '../common/enums';
import { DiaTipo } from '../entities';
import { ConfigService } from './configuracao';
import { tipoDoDia } from '../escala/planejador';
import { DiaTipoDto } from './dto';

@Injectable()
export class DiasService {
  constructor(
    @InjectRepository(DiaTipo) private readonly repo: Repository<DiaTipo>,
    private readonly config: ConfigService,
  ) {}

  private async usaFeriadosNacionais(): Promise<boolean> {
    return (await this.config.ler('feriadosNacionais')) !== 'false';
  }

  /**
   * Calendário do período no formato que o planejador consome.
   *
   * Os feriados nacionais entram sozinhos, todo ano, como dia sem expediente —
   * inclusive os móveis, calculados a partir da Páscoa. O que o brigada
   * cadastra à mão tem precedência: é assim que ele cancela um feriado (marcando
   * o dia como escala preta) ou cria um feriado municipal.
   */
  async mapaDeExcecoes(inicio: string, fim: string): Promise<Record<string, TipoEscala>> {
    const mapa: Record<string, TipoEscala> = {};

    if (await this.usaFeriadosNacionais()) {
      for (const data of feriadosNoPeriodo(inicio, fim).keys()) mapa[data] = 'VERMELHA';
    }

    const linhas = await this.repo.find({ where: { data: Between(inicio, fim) } });
    for (const l of linhas) mapa[l.data] = l.tipo; // o manual sempre vence
    return mapa;
  }

  /** Feriados nacionais do período, se estiverem ligados nos parâmetros. */
  async feriadosDoPeriodo(inicio: string, fim: string): Promise<Map<string, string>> {
    if (!(await this.usaFeriadosNacionais())) return new Map();
    const mapa = new Map<string, string>();
    for (const [data, f] of feriadosNoPeriodo(inicio, fim)) mapa.set(data, f.nome);
    return mapa;
  }

  /** Só as exceções que o brigada cadastrou à mão. */
  async excecoesManuais(inicio: string, fim: string): Promise<Set<string>> {
    const linhas = await this.repo.find({ where: { data: Between(inicio, fim) } });
    return new Set(linhas.map((l) => l.data));
  }

  /** Calendário resolvido do período: o tipo de cada dia, o feriado e a exceção. */
  async calendario(inicio: string, fim: string) {
    if (!isYmd(inicio) || !isYmd(fim)) throw new BadRequestException('Período inválido');
    const manuais = await this.repo.find({ where: { data: Between(inicio, fim) } });
    const porData = new Map(manuais.map((e) => [e.data, e]));
    const feriados = (await this.usaFeriadosNacionais())
      ? feriadosNoPeriodo(inicio, fim)
      : new Map();
    const mapa = await this.mapaDeExcecoes(inicio, fim);

    return intervaloDatas(inicio, fim).map((data) => {
      const manual = porData.get(data);
      const feriado = feriados.get(data);
      const fimDeSemana = diaDaSemana(data) === 0 || diaDaSemana(data) === 6;
      // "Padrão" é o que valeria sem o brigada mexer: fim de semana ou feriado.
      const padrao: TipoEscala = fimDeSemana || feriado ? 'VERMELHA' : 'PRETA';
      return {
        data,
        diaSemana: diaDaSemana(data),
        tipo: tipoDoDia(data, mapa),
        padrao,
        excecao: !!manual,
        descricao: manual?.descricao ?? '',
        feriado: feriado?.nome ?? null,
        feriadoMovel: feriado?.movel ?? false,
        /** Feriado nacional que o brigada mandou ter expediente. */
        feriadoCancelado: !!feriado && manual?.tipo === 'PRETA',
      };
    });
  }

  /** Requisitos 4 e 15: vira um dia de preta para vermelha, ou o contrário. */
  async definir(data: string, dto: DiaTipoDto) {
    if (!isYmd(data)) throw new BadRequestException('Data inválida (use AAAA-MM-DD)');
    const existente = await this.repo.findOne({ where: { data } });
    if (existente) {
      existente.tipo = dto.tipo;
      existente.descricao = dto.descricao ?? '';
      return this.repo.save(existente);
    }
    return this.repo.save(this.repo.create({ data, tipo: dto.tipo, descricao: dto.descricao ?? '' }));
  }

  /** Remove a exceção: o dia volta ao padrão do calendário. */
  async remover(data: string) {
    const r = await this.repo.delete({ data });
    if (!r.affected) throw new NotFoundException('Este dia não tem exceção cadastrada');
    return { ok: true };
  }
}

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Controller('dias')
export class DiasController {
  constructor(private readonly svc: DiasService) {}

  @Get()
  calendario(@Query('inicio') inicio: string, @Query('fim') fim: string) {
    return this.svc.calendario(inicio, fim);
  }

  @Permite('CALENDARIO')
  @Put(':data')
  definir(@Param('data') data: string, @Body() dto: DiaTipoDto) {
    return this.svc.definir(data, dto);
  }

  @Permite('CALENDARIO')
  @Delete(':data')
  remover(@Param('data') data: string) {
    return this.svc.remover(data);
  }
}
