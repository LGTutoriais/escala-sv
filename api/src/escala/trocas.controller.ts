import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsBoolean, IsInt, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { JwtAuthGuard, PapeisGuard, PermissoesGuard } from '../auth/guards';
import { Permite, Usuario, UsuarioAtual } from '../auth/usuario-atual';
import { TrocasService } from './trocas.service';

class PedirTrocaBody {
  /** O serviço de quem propõe. O titular dele mantém a folga nos dois tipos. */
  @IsInt() escalacaoAId: number;
  /** Troca **direta**: o serviço do outro militar, noutro dia. */
  @IsOptional() @IsInt() escalacaoBId?: number | null;
  /** Troca **simples**: quem assume o serviço. Um dos dois campos, não os dois. */
  @IsOptional() @IsInt() militarEntraId?: number | null;
  /**
   * Motivo do pedido. Obrigatório para o sargenteante, porque alguém vai
   * decidir com base nele; o gerente lança a troca e não pede nada a ninguém,
   * então para ele é opcional (ver `pedir`).
   */
  @IsOptional() @IsString() @MaxLength(2000) justificativa?: string;
}

class ResponderTrocaBody {
  @IsBoolean() aceitar: boolean;
  @IsOptional() @IsString() @MaxLength(2000) resposta?: string;
}

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Permite('TROCAS')
@Controller('trocas')
export class TrocasController {
  constructor(private readonly svc: TrocasService) {}

  @Get()
  listar(@Usuario() usuario: UsuarioAtual) {
    return this.svc.listar(usuario);
  }

  @Delete('em-vigor/:escalacaoId')
  desfazer(
    @Param('escalacaoId', ParseIntPipe) escalacaoId: number,
    @Usuario() usuario: UsuarioAtual,
  ) {
    return this.svc.desfazer(escalacaoId, usuario);
  }

  /** Trocas que estão valendo na escala, inclusive as lançadas direto no dia. */
  @Get('em-vigor')
  emVigor(
    @Usuario() usuario: UsuarioAtual,
    @Query('de') de?: string,
    @Query('ate') ate?: string,
  ) {
    return this.svc.emVigor(usuario, de, ate);
  }

  @Post()
  pedir(@Usuario() usuario: UsuarioAtual, @Body() dto: PedirTrocaBody) {
    return this.svc.pedir(usuario, dto);
  }

  @Put(':id/responder')
  responder(
    @Param('id', ParseIntPipe) id: number,
    @Usuario() usuario: UsuarioAtual,
    @Body() dto: ResponderTrocaBody,
  ) {
    return this.svc.responder(id, usuario, dto.aceitar, dto.resposta);
  }

  @Delete(':id')
  cancelar(@Param('id', ParseIntPipe) id: number, @Usuario() usuario: UsuarioAtual) {
    return this.svc.cancelar(id, usuario);
  }
}
