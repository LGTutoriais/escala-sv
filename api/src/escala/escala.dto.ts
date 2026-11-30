import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { FOLGAS_RENDICAO, FolgaRendicao } from '../common/enums';

import { EhData } from '../common/validadores';

export class GerarDto {
  @IsOptional() @EhData() inicio?: string;
  @IsOptional() @EhData() fim?: string;
}

/**
 * Refazer **um serviço** a partir de um dia.
 *
 * É o caminho do ajuste: depois de corrigir folgas e lançamentos à mão, a parte
 * da frente do mês precisa ser redistribuída de novo — e só daquele serviço,
 * para não mexer no que já estava acertado nos outros.
 */
export class RegerarFuncaoDto {
  @IsInt() funcaoId: number;
  /** Primeiro dia a refazer. O que vem antes dele não é tocado. */
  @EhData() inicio: string;
  /** Último dia; vazio usa o fim do horizonte de geração. */
  @IsOptional() @EhData() fim?: string;
  /**
   * Refazer também o que foi lançado à mão no período (inclusive trocas e
   * rendições). Por padrão **não**: o manual sobrevive, como na geração normal.
   */
  @IsOptional() @IsBoolean() incluirManuais?: boolean;
}

export class LancamentoDto {
  /** Quem aparece na tabela tirando o serviço. Vazio quando a vaga é texto livre. */
  @IsOptional() @IsInt() militarId?: number | null;
  /** Usado quando não há militar nomeado para a vaga: "A Cargo da 3ª Cia". */
  @IsOptional() @IsString() @MaxLength(120) textoLivre?: string | null;
  /**
   * Troca de serviço: de quem é a folga. Informe quando um militar está
   * cobrindo outro — o substituto aparece na escala e o titular zera a folga.
   */
  @IsOptional() @IsInt() militarFolgaId?: number | null;
  /**
   * Rendição: quem assumiu o serviço no meio do dia. Os dois aparecem na
   * escala, e `folgaRendicao` diz para quem a folga conta.
   */
  @IsOptional() @IsInt() militarRendicaoId?: number | null;
  /** `TITULAR` (padrão), `RENDICAO` ou `AMBOS`. Ver `donosDaFolga`. */
  @IsOptional() @IsIn(FOLGAS_RENDICAO) folgaRendicao?: FolgaRendicao | null;
  @IsOptional() @IsInt() postoId?: number;
  /** Requisito 18: o brigada escolhe se este serviço zera a folga do militar. */
  @IsOptional() @IsBoolean() zeraFolga?: boolean;
}

export class FuncaoDoDiaDto {
  @IsInt() funcaoId: number;
  /**
   * Companhia responsável pelas vagas sendo editadas. Vazio = as vagas sem
   * dono. Cada companhia é gravada separadamente, para o sargenteante de uma
   * não apagar o lançamento da outra.
   */
  @IsOptional() @IsString() @MaxLength(80) companhia?: string;
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => LancamentoDto)
  lancamentos: LancamentoDto[];
}

export class SalvarDiaDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => FuncaoDoDiaDto)
  funcoes: FuncaoDoDiaDto[];
}
