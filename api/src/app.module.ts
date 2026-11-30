import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService as EnvService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { prepararEsquema } from './common/pre-sync';
import { AuthModule } from './auth/auth.module';
import { ConfigController, ConfigService } from './crud/configuracao';
import { AlteracoesController, AlteracoesService } from './crud/alteracoes';
import { ManutencaoController, ManutencaoService } from './crud/manutencao';
import { DiasController, DiasService } from './crud/dias';
import { DispensasController, DispensasService } from './crud/dispensas';
import { FuncoesController, FuncoesService } from './crud/funcoes';
import { MilitaresController, MilitaresService } from './crud/militares';
import { CompanhiasController, CompanhiasService } from './crud/companhias';
import { PostosController, PostosService } from './crud/postos';
import {
  SolicitacoesController,
  SolicitacoesService,
  UsuariosController,
  UsuariosService,
} from './crud/usuarios';
import {
  Config,
  DiaTipo,
  Dispensa,
  Escalacao,
  EscalacaoPublicada,
  Funcao,
  FuncaoVaga,
  VagaExcecao,
  FuncaoDia,
  AlteracaoExcepcional,
  FuncaoPeriodo,
  Militar,
  Companhia,
  Posto,
  Solicitacao,
  TrocaServico,
  Usuario,
} from './entities';
import { EscalaController } from './escala/escala.controller';
import { EscalaService } from './escala/escala.service';
import { PublicoController } from './escala/publico.controller';
import { PublicoService } from './escala/publico.service';
import { TrocasController } from './escala/trocas.controller';
import { VisaoGeralController } from './escala/visao-geral.controller';
import { PlanilhaService } from './escala/planilha.service';
import { VisaoGeralService } from './escala/visao-geral.service';
import { TrocasService } from './escala/trocas.service';
import { SeedService } from './seed/seed.service';

const ENTIDADES = [
  Posto,
  Companhia,
  Militar,
  Funcao,
  FuncaoVaga,
  VagaExcecao,
  FuncaoDia,
  AlteracaoExcepcional,
  FuncaoPeriodo,
  DiaTipo,
  Dispensa,
  Escalacao,
  EscalacaoPublicada,
  Usuario,
  Solicitacao,
  Config,
  TrocaServico,
];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [EnvService],
      useFactory: (env: EnvService) => ({
        type: 'mysql' as const,
        host: env.get<string>('DB_HOST') ?? 'db',
        port: Number(env.get('DB_PORT') ?? 3306),
        username: env.get<string>('DB_USER') ?? 'brigada',
        password: env.get<string>('DB_PASS') ?? '',
        database: env.get<string>('DB_NAME') ?? 'escala_db',
        entities: ENTIDADES,
        // Desligado aqui de propósito: quem chama o synchronize é o
        // dataSourceFactory abaixo, depois de preparar o esquema antigo.
        synchronize: false,
        timezone: env.get<string>('DB_TIMEZONE') ?? 'local',
        charset: 'utf8mb4',
        logging: env.get<string>('DB_LOG') === 'true' ? ['query', 'error'] : ['error'],
        retryAttempts: 20,
        retryDelay: 3000,
      }),
      /**
       * O esquema é criado/atualizado a partir das entidades — para uma
       * instalação de um quartel só, é mais seguro do que depender de o
       * operador rodar migração à mão depois de um git pull.
       *
       * O synchronize é chamado daqui, e não pela opção `synchronize: true`,
       * porque algumas mudanças exigem um acerto no banco ANTES da comparação
       * (ver common/pre-sync.ts). O Nest refaz esta chamada a cada tentativa de
       * reconexão, então tudo o que roda aqui é idempotente.
       */
      dataSourceFactory: async (opcoes?: DataSourceOptions) => {
        const log = new Logger('Esquema');
        const ds = await new DataSource(opcoes!).initialize();
        if ((process.env.DB_SYNC ?? 'true') === 'true') {
          await prepararEsquema(ds, log);
          await ds.synchronize();
          log.log('Esquema conferido com as entidades.');
        }
        return ds;
      },
    }),
    TypeOrmModule.forFeature(ENTIDADES),
    AuthModule,
  ],
  controllers: [
    PostosController,
    CompanhiasController,
    MilitaresController,
    FuncoesController,
    DispensasController,
    DiasController,
    UsuariosController,
    SolicitacoesController,
    ConfigController,
    ManutencaoController,
    AlteracoesController,
    EscalaController,
    VisaoGeralController,
    TrocasController,
    PublicoController,
  ],
  providers: [
    PostosService,
    CompanhiasService,
    MilitaresService,
    FuncoesService,
    DispensasService,
    DiasService,
    UsuariosService,
    SolicitacoesService,
    ConfigService,
    ManutencaoService,
    AlteracoesService,
    EscalaService,
    VisaoGeralService,
    PlanilhaService,
    TrocasService,
    PublicoService,
    SeedService,
  ],
})
export class AppModule {}
