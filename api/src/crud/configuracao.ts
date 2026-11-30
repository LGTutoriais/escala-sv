import { Body, Controller, Get, Injectable, OnModuleInit, Put, UseGuards } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { Repository } from 'typeorm';
import { JwtAuthGuard, PapeisGuard, PermissoesGuard } from '../auth/guards';
import { Permite } from '../auth/usuario-atual';
import { Config } from '../entities';

/**
 * Identidade da OM, do ambiente.
 *
 * Lida do `process.env` porque estes valores são o **padrão de fábrica** dos
 * parâmetros: entram no banco na primeira subida e, a partir dali, quem manda é
 * o que estiver gravado — o brigada edita em Parâmetros e em Funções de
 * serviço. Trocar a variável depois não mexe em instalação que já rodou.
 */
const OM_SIGLA = (process.env.OM_SIGLA ?? '').trim() || 'OM';
const OM_NOME = (process.env.OM_NOME ?? '').trim() || 'ORGANIZAÇÃO MILITAR';
const OM_SUBTITULO = (process.env.OM_SUBTITULO ?? '').trim();

export const PADROES: Record<string, string> = {
  titulo: `Escala - ${OM_SIGLA}`,
  /** Requisito 7: dias livres desejados entre dois serviços. */
  intervaloMinimo: '2',
  /** Requisito 23: até quantos dias à frente a escala é gerada. */
  horizonteDias: '30',
  /** Habilita o canal de troca de serviço entre militares. */
  permitirTrocas: 'true',
  /**
   * Deixa lançar troca em dia que **já passou**.
   *
   * Normalmente desligado: a escala do passado é o histórico de folga de todo
   * mundo, e mexer nela muda a conta de quem já tirou serviço. Serve para o
   * acerto do começo de uso — ligar, arrumar o que ficou errado, desligar.
   */
  trocaRetroativa: 'false',
  /**
   * Quais serviços a tela "Sentinelas e Plantões" edita, por id, separados por
   * vírgula. Vazio = ela oferece todos.
   *
   * Na prática o brigada reparte por companhia só a sentinela e os plantões;
   * listar os dezoito serviços toda vez era procurar os três que importam.
   */
  funcoesSentinelas: '',
  /**
   * O que a tropa pode consultar na porta 80:
   *   TRES_MESES   mês anterior, atual e próximo (padrão)
   *   MES_ATUAL    só o mês corrente
   *   SEMANA_ATUAL só a semana corrente
   *   PERIODO      apenas entre visibilidadeInicio e visibilidadeFim
   */
  /** Feriados nacionais entram sozinhos como dia sem expediente. */
  feriadosNacionais: 'true',
  visibilidadePublica: 'TRES_MESES',
  visibilidadeInicio: '',
  visibilidadeFim: '',
  publicadoEm: '',

  // ------------------------------------------- Previsão de Escala semanal
  /** As quatro linhas do cabeçalho do documento, de cima para baixo. */
  previsaoLinha1: 'MINISTÉRIO DA DEFESA',
  previsaoLinha2: 'EXÉRCITO BRASILEIRO',
  previsaoLinha3: OM_NOME,
  previsaoLinha4: OM_SUBTITULO,
  /** Observação que sai logo abaixo do cabeçalho. */
  previsaoObs:
    'Obs: Companhias encaminhar nomes Sd Gd Qtl Plantões/Permanência até 13:30h e ' +
    'Solicitação de trocas de serviço até 14:30h.',
  /** Dia da semana em que a previsão começa. 0 = domingo … 4 = quinta-feira. */
  previsaoDiaInicial: '4',
  /**
   * Numeração do documento. O número é de uma semana conhecida e as demais
   * saem por contagem, para o brigada não ter de corrigir toda semana.
   */
  previsaoNumero: '',
  previsaoNumeroSemana: '',
  /** Quem assina: "NOME - 1º Sgt" e, embaixo, "Sargento-Brigada". */
  brigadaNome: '',
  brigadaFuncao: 'Sargento-Brigada',
};

class ConfigDto {
  @IsOptional() @IsString() @MaxLength(120) titulo?: string;
  @IsOptional() @IsString() @MaxLength(3) intervaloMinimo?: string;
  @IsOptional() @IsString() @MaxLength(4) horizonteDias?: string;
  @IsOptional() @IsString() @MaxLength(5) permitirTrocas?: string;
  @IsOptional() @IsString() @MaxLength(5) trocaRetroativa?: string;
  /** Ids dos serviços que a tela de Sentinelas e Plantões edita, por vírgula. */
  @IsOptional() @IsString() @MaxLength(200) funcoesSentinelas?: string;
  @IsOptional() @IsString() @MaxLength(5) feriadosNacionais?: string;
  @IsOptional() @IsString() @MaxLength(20) visibilidadePublica?: string;
  @IsOptional() @IsString() @MaxLength(10) visibilidadeInicio?: string;
  @IsOptional() @IsString() @MaxLength(10) visibilidadeFim?: string;

  // ------------------------------------------- Previsão de Escala semanal
  @IsOptional() @IsString() @MaxLength(160) previsaoLinha1?: string;
  @IsOptional() @IsString() @MaxLength(160) previsaoLinha2?: string;
  @IsOptional() @IsString() @MaxLength(160) previsaoLinha3?: string;
  @IsOptional() @IsString() @MaxLength(160) previsaoLinha4?: string;
  @IsOptional() @IsString() @MaxLength(400) previsaoObs?: string;
  @IsOptional() @IsString() @MaxLength(1) previsaoDiaInicial?: string;
  @IsOptional() @IsString() @MaxLength(4) previsaoNumero?: string;
  @IsOptional() @IsString() @MaxLength(10) previsaoNumeroSemana?: string;
  /** Nome de quem assina a previsão, como sai acima da linha. */
  @IsOptional() @IsString() @MaxLength(120) brigadaNome?: string;
  @IsOptional() @IsString() @MaxLength(120) brigadaFuncao?: string;
}

@Injectable()
export class ConfigService implements OnModuleInit {
  constructor(@InjectRepository(Config) private readonly repo: Repository<Config>) {}

  async onModuleInit() {
    await this.garantirPadroes();
  }

  async garantirPadroes() {
    const existentes = new Set((await this.repo.find()).map((c) => c.chave));
    const faltando = Object.entries(PADROES)
      .filter(([chave]) => !existentes.has(chave))
      .map(([chave, valor]) => ({ chave, valor }));
    if (faltando.length) await this.repo.insert(faltando);
  }

  async todas(): Promise<Record<string, string>> {
    const linhas = await this.repo.find();
    const mapa: Record<string, string> = { ...PADROES };
    for (const l of linhas) mapa[l.chave] = l.valor;
    return mapa;
  }

  async ler(chave: string): Promise<string> {
    const l = await this.repo.findOne({ where: { chave } });
    return l?.valor ?? PADROES[chave] ?? '';
  }

  /** Lê um parâmetro de liga/desliga. Só `'false'` desliga; o resto liga. */
  async ligado(chave: string, padrao: boolean): Promise<boolean> {
    const v = await this.ler(chave);
    if (v === '') return padrao;
    return v !== 'false';
  }

  async numero(chave: string, padrao: number): Promise<number> {
    const n = Number(await this.ler(chave));
    return Number.isFinite(n) ? n : padrao;
  }

  async gravar(chave: string, valor: string) {
    await this.repo.upsert({ chave, valor }, ['chave']);
  }

  async atualizar(dto: ConfigDto) {
    for (const [chave, valor] of Object.entries(dto)) {
      if (valor !== undefined && chave in PADROES) await this.gravar(chave, String(valor));
    }
    return this.todas();
  }
}

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Controller('config')
export class ConfigController {
  constructor(private readonly svc: ConfigService) {}

  @Get()
  ler() {
    return this.svc.todas();
  }

  @Permite('PARAMETROS')
  @Put()
  atualizar(@Body() dto: ConfigDto) {
    return this.svc.atualizar(dto);
  }
}
