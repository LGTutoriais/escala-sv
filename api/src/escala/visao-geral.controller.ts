import { Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { JwtAuthGuard, PapeisGuard, PermissoesGuard } from '../auth/guards';
import { Permite, Usuario, UsuarioAtual } from '../auth/usuario-atual';
import { TIPOS_ESCALA, TipoEscala } from '../common/enums';
import { EhData } from '../common/validadores';
import { VisaoGeralService } from './visao-geral.service';

class CelulaDto {
  @EhData() data: string;
  @IsInt() funcaoId: number;
  @IsInt() militarId: number;
  /** `true` escala, `false` tira da escala. */
  @IsBoolean() escalado: boolean;
}

class FolgaDto {
  @IsInt() militarId: number;
  /** O dia da célula; a folga é convertida na data em que ele zerou. */
  @EhData() data: string;
  @IsIn(TIPOS_ESCALA) tipoEscala: TipoEscala;
  @IsInt() @Min(0) @Max(3650) dias: number;
  /** Apagar o serviço que impede o número pedido. */
  @IsOptional() @IsBoolean() limparNoCaminho?: boolean;
}

/** Uma linha da coluna do dia: ou escala, ou grava folga. */
class LinhaDoDiaDto {
  @IsInt() militarId: number;
  /** Dias de folga a gravar. Ausente = não mexe na folga dele. */
  @IsOptional() @IsInt() @Min(0) @Max(3650) folga?: number | null;
  /** `true` escala no dia, `false` tira. Ausente = não mexe no serviço. */
  @IsOptional() @IsBoolean() escalar?: boolean;
}

class ColunaDoDiaDto {
  @EhData() data: string;
  @IsInt() funcaoId: number;
  @IsArray() @ArrayMaxSize(400) @ValidateNested({ each: true }) @Type(() => LinhaDoDiaDto)
  linhas: LinhaDoDiaDto[];
  /** Apagar os serviços que impedem os números pedidos. */
  @IsOptional() @IsBoolean() limparNoCaminho?: boolean;
}

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Permite('VISAO_GERAL')
@Controller('visao-geral')
export class VisaoGeralController {
  constructor(private readonly svc: VisaoGeralService) {}

  @Get()
  doMes(@Usuario() usuario: UsuarioAtual, @Query('mes') mes?: string) {
    return this.svc.doMes(mes, usuario);
  }

  /** Liga ou desliga o "X" de uma célula. */
  @Put('celula')
  celula(@Body() dto: CelulaDto, @Usuario() usuario: UsuarioAtual) {
    return this.svc.alternarCelula(dto, usuario);
  }

  /** Define a folga pela planilha, convertendo em data. */
  @Put('folga')
  folga(@Body() dto: FolgaDto, @Usuario() usuario: UsuarioAtual) {
    return this.svc.definirFolga(dto, usuario);
  }

  /**
   * Grava a coluna de um dia inteiro: folga de vários e quem entra de serviço.
   * É o editor rápido do dia, para transcrever a planilha antiga sem clicar
   * célula por célula.
   */
  @Put('dia')
  coluna(@Body() dto: ColunaDoDiaDto, @Usuario() usuario: UsuarioAtual) {
    return this.svc.salvarColunaDoDia(dto, usuario);
  }
}
