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
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard, PapeisGuard, PermissoesGuard } from '../auth/guards';
import { PlanilhaService } from './planilha.service';
import { Papeis, Permite, Usuario, UsuarioAtual } from '../auth/usuario-atual';
import { addDays, hojeYmd } from '../common/date-utils';
import { GerarDto, RegerarFuncaoDto, SalvarDiaDto } from './escala.dto';
import { EscalaService } from './escala.service';

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Controller('escala')
export class EscalaController {
  constructor(
    private readonly svc: EscalaService,
    private readonly planilha: PlanilhaService,
  ) {}

  @Get('status')
  status() {
    return this.svc.status();
  }

  /** Requisito 23: o botão único — gera até hoje + horizonte e publica. */
  @Permite('GERAR_PUBLICAR')
  @Post('aplicar')
  aplicar() {
    return this.svc.aplicar();
  }

  /**
   * Gerar e publicar em etapas separadas, e apagar uma escalação: **não há tela
   * para estas três**. O painel tem só o botão único, que faz gerar + publicar.
   *
   * Ficam porque o teste de integração verifica por elas coisas que o botão
   * único esconde — o que foi gerado contra o que a tropa vê, e que apagar um
   * serviço devolve a folga ao dia anterior. Apagar uma escalação é também a
   * única forma de tirar um militar de um dia sem travar o dia, que é o que o
   * `PUT /dia/:data` faria.
   */
  @Permite('GERAR_PUBLICAR')
  @Post('gerar')
  gerar(@Body() dto: GerarDto) {
    return this.svc.gerar(dto.inicio, dto.fim);
  }

  /**
   * Refaz um serviço a partir de um dia, com as folgas de agora.
   *
   * O gerente refaz o serviço inteiro. O sargenteante refaz **as vagas a cargo
   * da companhia dele**, de graduação que ele altera — o serviço fica
   * segregado: as vagas das outras companhias não são tocadas e entram como
   * ocupação. Quem decide é o serviço, em `regerarFuncao`.
   *
   * A funcionalidade pedida é a da própria tela de onde o botão sai
   * (Visualização geral); publicar continua sendo `GERAR_PUBLICAR`.
   */
  @Permite('VISAO_GERAL')
  @Post('regerar-funcao')
  regerarFuncao(@Body() dto: RegerarFuncaoDto, @Usuario() usuario: UsuarioAtual) {
    return this.svc.regerarFuncao(dto, usuario);
  }

  @Permite('GERAR_PUBLICAR')
  @Post('publicar')
  publicar() {
    return this.svc.publicar();
  }

  /** Confere a escala que está gravada agora, sem gerar nada. */
  @Get('problemas')
  problemas(@Query('inicio') inicio?: string, @Query('fim') fim?: string) {
    return this.svc.problemas(inicio || undefined, fim || undefined);
  }


  /** Boletim Interno do dia, pronto para copiar. */
  @Get('bi/:data')
  boletim(@Param('data') data: string) {
    return this.svc.boletim(data);
  }

  /**
   * A escala do período em .xlsx, para o brigada guardar e consultar sem rede.
   * Não é backup do sistema — isso é o .sql da aba de backup.
   */
  @Permite('BAIXAR_ESCALA')
  @Get('baixar')
  async baixar(
    @Query('inicio') inicio: string,
    @Query('fim') fim: string,
    @Usuario() usuario: UsuarioAtual,
    @Res() res: Response,
  ) {
    const { nome, livro } = await this.planilha.gerar(inicio, fim, usuario);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
    res.setHeader('Cache-Control', 'no-store');
    await livro.xlsx.write(res);
    res.end();
  }

  @Permite('ESCALA_DIA')
  @Get('dia/:data')
  dia(@Param('data') data: string, @Usuario() usuario: UsuarioAtual) {
    return this.svc.dia(data, usuario);
  }

  @Permite('ESCALA_DIA')
  @Put('dia/:data')
  salvarDia(
    @Param('data') data: string,
    @Body() dto: SalvarDiaDto,
    @Usuario() usuario: UsuarioAtual,
  ) {
    return this.svc.salvarDia(data, dto, usuario);
  }

  @Permite('ESCALA_DIA')
  @Post('dia/:data/destravar')
  destravar(@Param('data') data: string, @Usuario() usuario: UsuarioAtual) {
    return this.svc.destravarDia(data, usuario);
  }

  @Delete('escalacao/:id')
  remover(@Param('id', ParseIntPipe) id: number, @Usuario() usuario: UsuarioAtual) {
    return this.svc.removerEscalacao(id, usuario);
  }
}
