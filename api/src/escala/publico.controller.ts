import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { hojeYmd, mesDe } from '../common/date-utils';
import { PublicoService } from './publico.service';

/**
 * Rotas abertas, servidas na porta 80 — é o que a tropa vê. Nenhuma delas
 * expõe dado de gestão: nada de folgas de terceiros em lote, dispensas,
 * usuários ou motivos.
 */
@Controller('publico')
export class PublicoController {
  constructor(private readonly svc: PublicoService) {}

  @Get('cabecalho')
  cabecalho() {
    return this.svc.cabecalho();
  }

  @Get('escala')
  escala(@Query('mes') mes?: string) {
    return this.svc.escalaDoMes(mes || mesDe(hojeYmd()));
  }

  @Get('bi/:data')
  boletim(@Param('data') data: string) {
    return this.svc.boletim(data);
  }

  @Get('militares')
  militares() {
    return this.svc.militaresPublicos();
  }

  /** O documento semanal que o sargenteante assina. */
  @Get('previsao-semanal')
  previsaoSemanal(@Query('inicio') inicio?: string) {
    return this.svc.previsaoSemanal(inicio);
  }

  @Get('previsao/:militarId')
  previsao(@Param('militarId', ParseIntPipe) militarId: number) {
    return this.svc.previsao(militarId);
  }
}
