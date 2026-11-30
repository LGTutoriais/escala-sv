import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Logger,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService as EnvService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsBoolean, IsString, MinLength } from 'class-validator';
import type { Response } from 'express';
import { DataSource, Repository } from 'typeorm';
import { JwtAuthGuard, PapeisGuard, PermissoesGuard } from '../auth/guards';
import { Permite } from '../auth/usuario-atual';
import { Escalacao, EscalacaoPublicada, Militar } from '../entities';
import { prepararEsquema } from '../common/pre-sync';
import { gerarDump, separarComandos } from './sql-dump';

class RestaurarDto {
  @IsString() @MinLength(10, { message: 'Arquivo vazio ou muito curto para ser um backup' })
  conteudo: string;
  /** Confirmação explícita: restaurar substitui tudo o que está no banco. */
  @IsBoolean() confirmar: boolean;
}

@Injectable()
export class ManutencaoService {
  private readonly log = new Logger('Manutencao');

  constructor(
    @InjectRepository(Militar) private readonly militares: Repository<Militar>,
    @InjectRepository(Escalacao) private readonly escalacoes: Repository<Escalacao>,
    @InjectRepository(EscalacaoPublicada)
    private readonly publicadas: Repository<EscalacaoPublicada>,
    private readonly env: EnvService,
    private readonly ds: DataSource,
  ) {}

  private get banco(): string {
    return this.env.get<string>('DB_NAME') ?? 'escala_db';
  }

  /** O que o backup vai levar, para o brigada conferir antes de baixar. */
  async resumo() {
    const [militares, escalacoes, publicadas] = await Promise.all([
      this.militares.count(),
      this.escalacoes.count(),
      this.publicadas.count(),
    ]);
    return {
      banco: this.banco,
      militares,
      escalacoes,
      publicadas,
      sugestaoDeNome: `escala-${new Date().toISOString().slice(0, 10)}.sql`,
    };
  }

  /**
   * Monta o backup e manda direto para o navegador, sem gravar arquivo nenhum
   * no servidor. O SQL sai pela própria conexão da aplicação (ver sql-dump.ts),
   * então funciona com as mesmas credenciais e sem pacote extra na imagem.
   */
  async baixarBackup(res: Response) {
    const nome = `escala-${new Date().toISOString().slice(0, 10)}.sql`;
    res.setHeader('Content-Type', 'application/sql; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
    res.setHeader('Cache-Control', 'no-store');

    const qr = this.ds.createQueryRunner();
    await qr.connect();
    try {
      for await (const pedaco of gerarDump(qr, this.banco)) {
        // Respeita a contrapressão: num banco grande o navegador é mais lento
        // que o banco, e sem isto a memória do processo cresce sem limite.
        if (!res.write(pedaco)) {
          await new Promise<void>((r) => res.once('drain', () => r()));
        }
      }
      res.end();
      this.log.log(`Backup de ${this.banco} gerado e enviado.`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.log.error(`Falha ao gerar o backup: ${msg}`);
      if (!res.headersSent) res.status(500);
      // O cabeçalho já saiu: o jeito de avisar é dentro do próprio arquivo.
      res.end(`\n-- ATENÇÃO: o backup está INCOMPLETO. Falha: ${msg}\n`);
    } finally {
      await qr.release();
    }
  }

  /** Restaura um backup por cima do banco atual. Substitui tudo. */
  async restaurar(dto: RestaurarDto) {
    if (!dto.confirmar) {
      throw new BadRequestException(
        'Restaurar substitui toda a escala pelo conteúdo do arquivo. Confirme a operação.',
      );
    }
    const texto = dto.conteudo;
    if (!/CREATE TABLE|INSERT INTO|DROP TABLE/i.test(texto)) {
      throw new BadRequestException(
        'Este arquivo não parece um backup SQL da escala. Use o arquivo gerado pelo próprio sistema.',
      );
    }

    const comandos = separarComandos(texto);
    if (!comandos.length) throw new BadRequestException('Não há nenhum comando SQL no arquivo.');

    const qr = this.ds.createQueryRunner();
    await qr.connect();
    // O arquivo mexe em variáveis de sessão (sql_mode, foreign_key_checks) e
    // esta conexão volta para o pool depois. Sem devolver a sessão ao estado
    // original, o resto da aplicação herda o que o backup deixou ligado — e com
    // NO_AUTO_VALUE_ON_ZERO, por exemplo, todo INSERT seguinte grava id 0.
    const [{ modo }]: { modo: string }[] = await qr.query('SELECT @@SESSION.sql_mode AS modo');
    try {
      // Sem transação de propósito: CREATE e DROP TABLE não voltam atrás no
      // MySQL, e manter a FK desligada é o que permite restaurar em qualquer
      // ordem de tabela.
      await qr.query('SET FOREIGN_KEY_CHECKS = 0');
      for (const [indice, comando] of comandos.entries()) {
        try {
          await qr.query(comando);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          throw new BadRequestException(
            `O banco recusou o comando ${indice + 1} de ${comandos.length}: ${msg}. ` +
              'O banco pode ter ficado pela metade — restaure um backup bom antes de usar a escala.',
          );
        }
      }
    } finally {
      await qr.query('SET SESSION sql_mode = ?', [modo]);
      await qr.query('SET FOREIGN_KEY_CHECKS = 1');
      await qr.query('SET UNIQUE_CHECKS = 1');
      await qr.release();
    }

    // O arquivo pode ser de uma versão anterior da aplicação, e aí o esquema
    // restaurado não tem as colunas que o código de hoje usa. É a mesma
    // conferência que roda na subida da API — sem ela, a aplicação fica
    // quebrada até alguém reiniciar o contêiner.
    if ((process.env.DB_SYNC ?? 'true') === 'true') {
      await prepararEsquema(this.ds, this.log);
      await this.ds.synchronize();
      this.log.log('Esquema do backup conferido com as entidades.');
    }

    this.log.warn(
      `Banco ${this.banco} restaurado a partir de um backup enviado pelo gerente ` +
        `(${comandos.length} comandos).`,
    );
    const resumo = await this.resumo();
    return { ok: true, ...resumo };
  }
}

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Permite('BACKUP')
@Controller('manutencao')
export class ManutencaoController {
  constructor(private readonly svc: ManutencaoService) {}

  @Get('resumo')
  resumo() {
    return this.svc.resumo();
  }

  @Get('backup')
  backup(@Res() res: Response) {
    return this.svc.baixarBackup(res);
  }

  @Post('restaurar')
  restaurar(@Body() dto: RestaurarDto) {
    return this.svc.restaurar(dto);
  }
}
