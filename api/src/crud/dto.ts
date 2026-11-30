import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PERMISSOES, Permissao } from '../common/permissoes';
import {
  PAPEIS,
  PREFERENCIAS_ANTIGUIDADE,
  Papel,
  PreferenciaAntiguidade,
  SECOES_BI,
  SISTEMAS_FUNCAO,
  SecaoBI,
  SistemaFuncao,
  TIPOS_ESCALA,
  TipoEscala,
} from '../common/enums';

export { EhData } from '../common/validadores';
import { EhData } from '../common/validadores';
import {
  TIPOS_ALTERACAO,
  TIPOS_PERIODO,
  type TipoAlteracao,
  type TipoPeriodo,
} from '../entities';

export class PostoDto {
  @IsString() @MinLength(1) @MaxLength(80) nome: string;
  @IsString() @MinLength(1) @MaxLength(20) abreviacao: string;
  @IsOptional() @IsBoolean() ativo?: boolean;
  /** De cabo para cima: só o gerente altera militar desta graduação. */
  @IsOptional() @IsBoolean() soGerenteEdita?: boolean;
}

export class OrdemDto {
  @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) ids: number[];
}

export class OrdemMilitaresDto extends OrdemDto {
  @IsInt() postoId: number;
}

export class MilitarDto {
  @IsString() @MinLength(1) @MaxLength(60) nomeGuerra: string;
  @IsOptional() @IsString() @MaxLength(160) nomeCompleto?: string;
  @IsOptional() @IsString() @MaxLength(80) companhia?: string;
  /**
   * Escala em que ele concorre; nulo segue a do serviço. Normalmente é o
   * sargenteante da companhia que define, em tela própria, mas o gerente
   * também pode ao editar o militar.
   */
  @IsOptional() @IsIn([...SISTEMAS_FUNCAO, null]) sistemaEscala?: SistemaFuncao | null;
  @IsInt() postoId: number;
  /** Habilitação para dirigir: libera as funções que a exigem. */
  @IsOptional() @IsBoolean() habilitadoMotorista?: boolean;
  /** Funções a que o militar NÃO concorre. Vazio = concorre a todas. */
  @IsOptional() @IsArray() @IsInt({ each: true }) funcoesBloqueadas?: number[];
  @IsOptional() @IsBoolean() ativo?: boolean;
  /** Requisito 21: data em que o militar zerou cada escala, para começar a contagem. */
  @IsOptional() @EhData() dataZeroPreta?: string | null;
  @IsOptional() @EhData() dataZeroVermelha?: string | null;
  @IsOptional() @EhData() dataZeroCorrida?: string | null;
  /** A partir deste dia ele não entra mais em escala (transferência, baixa). */
  @IsOptional() @EhData() dataSaida?: string | null;
  @IsOptional() @IsString() @MaxLength(255) observacao?: string;
}

/** Tirar um militar da escala sem apagar o histórico dele. */
export class SaidaMilitarDto {
  @EhData() dataSaida: string;
  /**
   * Apaga os serviços dele a partir dessa data, para a escala poder ser
   * regerada sem ele. Trocas em que ele é titular só perdem o vínculo.
   */
  @IsOptional() @IsBoolean() limparFuturos?: boolean;
  @IsOptional() @IsString() @MaxLength(255) motivo?: string;
}

/**
 * Promoção: a graduação nova e o dia em que ela vale.
 *
 * Data anterior a hoje é aceita (o boletim costuma sair depois), mas a escala
 * só é mexida de hoje para frente — o passado é histórico de folga.
 */
export class PromocaoDto {
  @IsInt() postoId: number;
  @EhData() data: string;
  /**
   * Recomeçar a contagem de folga na graduação nova.
   *
   * Marcado, ele entra com folga de 900 dias nas duas escalas — número alto de
   * propósito, para ficar na frente de todo mundo — e o serviço que tirou no
   * posto antigo deixa de contar para a folga dele. O intervalo mínimo
   * continua valendo.
   */
  @IsOptional() @IsBoolean() resetarFolga?: boolean;
  @IsOptional() @IsString() @MaxLength(255) observacao?: string;
}

/** Trazer de volta à escala a partir de um dia. */
export class RetornoMilitarDto {
  @EhData() data: string;
  @IsOptional() @IsString() @MaxLength(255) motivo?: string;
}

export class VagaDto {
  /**
   * Postos que podem preencher a vaga. A quantidade é da função, não do posto:
   * marcando Sd EP e Sd EV, o sistema escolhe entre os dois pela folga.
   */
  @IsArray() @IsInt({ each: true }) postoIds: number[];
  /** Companhia responsável pela vaga. Vazio = qualquer um concorre. */
  @IsOptional() @IsString() @MaxLength(80) companhia?: string;
  /** Rótulo opcional para distinguir duas linhas da mesma função. */
  @IsOptional() @IsString() @MaxLength(60) rotulo?: string;
  @IsInt() @Min(0) @Max(200) qtdPreta: number;
  @IsInt() @Min(0) @Max(200) qtdVermelha: number;
  @IsInt() @Min(0) @Max(200) qtdCorrida: number;
  /**
   * Dias da semana em que a linha vale, 0 = domingo. Vazio = todos, e aí valem
   * as quantidades por tipo de dia acima.
   */
  @IsOptional() @IsArray() @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true })
  diasSemana?: number[] | null;
  /** Quantidade dos dias declarados em `diasSemana`. */
  @IsOptional() @IsInt() @Min(0) @Max(200) qtd?: number | null;
}

/** Várias cotas de dia de uma vez: é como a tela da semana grava. */
export class ExcecoesVagaDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => ExcecaoVagaDto) excecoes: ExcecaoVagaDto[];
}

/** Cota de uma companhia num dia específico. */
export class ExcecaoVagaDto {
  @IsOptional() @IsString() @MaxLength(80) companhia?: string;
  @EhData() data: string;
  @IsInt() @Min(0) @Max(200) qtd: number;
  @IsOptional() @IsString() @MaxLength(160) motivo?: string;
}

export class FuncaoDto {
  @IsString() @MinLength(1) @MaxLength(100) nome: string;
  @IsIn(SISTEMAS_FUNCAO, { message: 'Sistema deve ser PRETA_VERMELHA ou CORRIDA' })
  sistema: SistemaFuncao;
  @IsOptional() @IsBoolean() ativo?: boolean;
  /** Só militares habilitados a dirigir concorrem a esta função. */
  @IsOptional() @IsBoolean() exigeHabilitacao?: boolean;
  /** Requisito 28: para qual ponta da antiguidade a função puxa. */
  @IsOptional() @IsIn(PREFERENCIAS_ANTIGUIDADE) preferenciaAntiguidade?: PreferenciaAntiguidade;
  /** Dias livres entre serviços só nesta função; nulo usa o valor geral. */
  @IsOptional() @IsInt() @Min(0) @Max(30) intervaloMinimo?: number | null;
  /** Função cujo escalado tem de ser mais moderno que o desta. */
  @IsOptional() @IsInt() maisAntigoQueFuncaoId?: number | null;
  /**
   * `false` tira a função do sistema de folga: ela é preenchida só à mão e não
   * zera folga nem conta intervalo. É o caso do Anotador.
   */
  @IsOptional() @IsBoolean() contaFolga?: boolean;

  // ------------------------------------------------ publicação no Boletim
  /** Como a função é nomeada no Boletim Interno. Vazio usa o nome dela. */
  @IsOptional() @IsString() @MaxLength(120) rotuloBI?: string;
  /** EXTERNA, INTERNA ou OCULTA (não publicar). */
  @IsOptional() @IsIn(SECOES_BI) secaoBI?: SecaoBI;
  /** Publica a linha mesmo sem ninguém escalado (serviços de sobreaviso). */
  @IsOptional() @IsBoolean() mostrarVazioBI?: boolean;
  /** Ordem dentro do boletim, independente da ordem de preenchimento. */
  @IsOptional() @IsInt() @Min(0) @Max(9999) ordemBI?: number;
  /** Como a função é nomeada e ordenada na Previsão de Escala semanal. */
  @IsOptional() @IsString() @MaxLength(120) rotuloPrevisao?: string;
  @IsOptional() @IsInt() @Min(0) @Max(9999) ordemPrevisao?: number;
  /** `false` tira a função do documento semanal, sem apagá-la da escala. */
  @IsOptional() @IsBoolean() naPrevisao?: boolean;

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => VagaDto) vagas?: VagaDto[];
}

export class VagasDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => VagaDto) vagas: VagaDto[];
}

/**
 * Dias em que um serviço de ocorrência eventual acontece. Serviço externo cai
 * em poucas datas do mês, então o brigada marca os dias em vez de deixar o
 * sistema escalar sempre e apagar o resto.
 */
/** Um período que liga (SOMENTE) ou desliga (SUSPENSO) o serviço. */
export class PeriodoDto {
  @IsIn(TIPOS_PERIODO) tipo: TipoPeriodo;
  @EhData() dataInicio: string;
  @EhData() dataFim: string;
  @IsOptional() @IsString() @MaxLength(160) motivo?: string;
}

export class PeriodosDaFuncaoDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => PeriodoDto) periodos: PeriodoDto[];
}

export class DiasDaFuncaoDto {
  /** `false` devolve a função ao comportamento de todo dia. */
  @IsBoolean() somenteDiasMarcados: boolean;
  /** Vazio com `somenteDiasMarcados` ligado = a função não ocorre em dia nenhum. */
  @IsArray() @EhData({ each: true }) dias: string[];
}

/**
 * Alteração excepcional na disputa por serviço, com prazo.
 *
 * Alcance por militar OU por posto inteiro. Os filtros em branco valem para
 * todos: sem `funcaoId` vale para qualquer serviço, sem `escalas` para as três,
 * sem `diasSemana` para a semana toda.
 */
export class AlteracaoDto {
  @IsIn(TIPOS_ALTERACAO) tipo: TipoAlteracao;
  @IsOptional() @IsInt() militarId?: number | null;
  @IsOptional() @IsInt() postoId?: number | null;
  @IsOptional() @IsInt() funcaoId?: number | null;
  @IsOptional() @IsArray() @IsIn(TIPOS_ESCALA, { each: true }) escalas?: TipoEscala[];
  /** 0 = domingo a 6 = sábado. */
  @IsOptional() @IsArray() @IsInt({ each: true }) diasSemana?: number[];
  @EhData() dataInicio: string;
  @IsOptional() @EhData() dataFim?: string;
  @IsOptional() @IsInt() @Min(1) @Max(730) dias?: number;
  /** Vale de `dataInicio` em diante, sem data de fim. */
  @IsOptional() @IsBoolean() semPrazo?: boolean;
  @IsOptional() @IsString() @MaxLength(160) motivo?: string;
}

/** A mesma alteração para vários militares — turma de curso, por exemplo. */
export class AlteracoesEmLoteDto extends AlteracaoDto {
  @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) militarIds: number[];
}

/** Requisito 14: dia inicial + nº de dias OU dia inicial + data final. */
export class DispensaDto {
  @IsInt() militarId: number;
  @EhData() dataInicio: string;
  @IsOptional() @EhData() dataFim?: string;
  @IsOptional() @IsInt() @Min(1) @Max(3650) dias?: number;
  @IsOptional() @IsString() @MaxLength(160) motivo?: string;
  /** Só volta à escala no dia seguinte ao da apresentação, que é em dia útil. */
  @IsOptional() @IsBoolean() aguardaApresentacao?: boolean;
  /** Também não tira serviço na véspera: quem viaja no dia anterior. */
  @IsOptional() @IsBoolean() dispensaDiaAnterior?: boolean;
}

/** Dispensa aplicada a vários militares de uma vez (uma companhia inteira, por exemplo). */
/**
 * Define em lote quem concorre a uma função. Só os militares listados são
 * tocados — quem não aparecer em nenhuma das duas listas fica como está.
 */
/**
 * Início da contagem de folga para vários militares de uma vez. Os campos
 * `aplicar*` dizem quais escalas devem ser tocadas — assim dá para limpar uma
 * data (mandando o valor vazio) sem mexer nas outras.
 */
export class FolgasLoteDto {
  @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) militarIds: number[];

  @IsOptional() @IsBoolean() aplicarPreta?: boolean;
  @IsOptional() @EhData() dataZeroPreta?: string | null;

  @IsOptional() @IsBoolean() aplicarVermelha?: boolean;
  @IsOptional() @EhData() dataZeroVermelha?: string | null;

  @IsOptional() @IsBoolean() aplicarCorrida?: boolean;
  @IsOptional() @EhData() dataZeroCorrida?: string | null;
}

export class ConcorrentesDto {
  @IsOptional() @IsArray() @IsInt({ each: true }) concorrem?: number[];
  @IsOptional() @IsArray() @IsInt({ each: true }) naoConcorrem?: number[];
}

export class DispensaLoteDto {
  @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) militarIds: number[];
  @EhData() dataInicio: string;
  @IsOptional() @EhData() dataFim?: string;
  @IsOptional() @IsInt() @Min(1) @Max(3650) dias?: number;
  @IsOptional() @IsString() @MaxLength(160) motivo?: string;
  @IsOptional() @IsBoolean() aguardaApresentacao?: boolean;
  @IsOptional() @IsBoolean() dispensaDiaAnterior?: boolean;
}

export class DiaTipoDto {
  @IsIn(['PRETA', 'VERMELHA'], { message: 'Tipo deve ser PRETA ou VERMELHA' })
  tipo: TipoEscala;
  @IsOptional() @IsString() @MaxLength(120) descricao?: string;
}

/** Escala em que um militar concorre; nulo volta a seguir a do serviço. */
export class EscalaDoMilitarDto {
  @IsOptional() @IsIn([...SISTEMAS_FUNCAO, null]) sistemaEscala?: SistemaFuncao | null;
}

export class CompanhiaDto {
  @IsString() @MinLength(1) @MaxLength(80) nome: string;
  @IsOptional() @IsBoolean() ativo?: boolean;
}

export class UsuarioDto {
  @IsString() @Matches(/^[a-zA-Z0-9._-]{3,60}$/, {
    message: 'Login deve ter 3 a 60 caracteres (letras, números, ponto, hífen ou sublinhado)',
  })
  login: string;
  @IsString() @MinLength(1) @MaxLength(120) nome: string;
  @IsOptional() @IsString() @MinLength(6, { message: 'A senha precisa de ao menos 6 caracteres' })
  senha?: string;
  @IsIn(PAPEIS) papel: Papel;
  @IsOptional() @IsString() @MaxLength(80) secao?: string;
  @IsOptional() @IsBoolean() ativo?: boolean;
  @IsOptional() @IsArray() @IsInt({ each: true }) funcaoIds?: number[];
  /**
   * Companhias cujas vagas o usuário pode editar. Vazio = sem recorte, ele mexe
   * em qualquer vaga das funções liberadas.
   */
  @IsOptional() @IsArray() @IsString({ each: true }) companhias?: string[];
  /**
   * Funcionalidades liberadas. `null`/ausente mantém o padrão do papel — assim
   * um usuário antigo não perde acesso só porque foi salvo de novo.
   */
  @IsOptional() @IsArray() @IsIn(PERMISSOES, { each: true }) permissoes?: Permissao[] | null;
}

export class SolicitacaoDto {
  @IsOptional() @EhData() dataServico?: string;
  @IsOptional() @IsInt() funcaoId?: number;
  @IsString() @MinLength(3) @MaxLength(2000) descricao: string;
}

/** Marcar solicitação como lida, ou devolver para não lida. */
export class MarcarLidaDto {
  @IsOptional() @IsBoolean() lida?: boolean;
}

export class ResponderSolicitacaoDto {
  @IsIn(['ABERTA', 'ACEITA', 'RECUSADA']) status: string;
  @IsOptional() @IsString() @MaxLength(2000) resposta?: string;
}

/** Importação de efetivo por CSV: o conteúdo do arquivo vai no corpo da requisição. */
export class ImportarCsvDto {
  @IsString() @MinLength(1, { message: 'Arquivo vazio' }) conteudo: string;
  /** false devolve apenas a prévia do que seria importado, sem gravar nada. */
  @IsOptional() @IsBoolean() confirmar?: boolean;
}
