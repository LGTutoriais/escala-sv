import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService as EnvService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { DataSource, Repository } from 'typeorm';
import { PreferenciaAntiguidade, SecaoBI, SistemaFuncao } from '../common/enums';
import { normalizar } from '../common/texto';
import { Companhia, Config, Funcao, FuncaoVaga, Militar, Posto, Usuario } from '../entities';

/** Hierarquia inicial, do mais alto para o mais moderno. Tudo editável depois. */
/**
 * Sigla da OM, do ambiente, para os rótulos do Boletim Interno.
 *
 * Vale só na primeira subida — depois cada função é editável em *Funções de
 * serviço*, inclusive o rótulo do BI. Sem a variável, "OM" mesmo: é melhor o
 * brigada ver um rótulo neutro para trocar do que o nome de outro quartel.
 */
const OM_SIGLA = (process.env.OM_SIGLA ?? '').trim() || 'OM';

const POSTOS: { nome: string; abreviacao: string }[] = [
  { nome: 'Major', abreviacao: 'Maj' },
  { nome: 'Capitão', abreviacao: 'Cap' },
  { nome: '1º Tenente', abreviacao: '1º Ten' },
  { nome: '2º Tenente', abreviacao: '2º Ten' },
  { nome: 'Aspirante a Oficial', abreviacao: 'Asp' },
  { nome: 'Cadete', abreviacao: 'Cad' },
  { nome: 'Subtenente', abreviacao: 'S Ten' },
  { nome: '1º Sargento', abreviacao: '1º Sgt' },
  { nome: '2º Sargento', abreviacao: '2º Sgt' },
  { nome: '3º Sargento', abreviacao: '3º Sgt' },
  { nome: 'Aluno CFST', abreviacao: 'Al CFST' },
  { nome: 'Cabo', abreviacao: 'Cb' },
  { nome: 'Aluno CFC', abreviacao: 'Al CFC' },
  { nome: 'Soldado do Efetivo Profissional', abreviacao: 'Sd EP' },
  { nome: 'Soldado do Efetivo Variável', abreviacao: 'Sd EV' },
];

/**
 * Posição do Cabo na lista acima. Tudo até ele (inclusive) é graduação que só o
 * gerente da escala altera; abaixo dele é soldado, do sargenteante da
 * companhia. Fica como constante para o seed e a hierarquia não se desencontrarem.
 */
const ORDEM_DO_CABO = POSTOS.findIndex((p) => p.abreviacao === 'Cb') + 1;

/**
 * Funções iniciais. As vagas por posto ficam zeradas de propósito: é o brigada
 * que define quantos de cada posto entram em cada função (requisito 13).
 */
interface FuncaoPadrao {
  nome: string;
  sistema: SistemaFuncao;
  exigeHabilitacao?: boolean;
  preferenciaAntiguidade?: PreferenciaAntiguidade;
  contaFolga?: boolean;
  /** Como a função sai no Boletim Interno. */
  rotuloBI: string;
  secaoBI: SecaoBI;
  mostrarVazioBI?: boolean;
  ordemBI: number;
  /** Nome e ordem na Previsão de Escala semanal, que diferem dos do Boletim. */
  rotuloPrevisao?: string;
  ordemPrevisao?: number;
  naPrevisao?: boolean;
  /** Serviço de ocorrência eventual: o brigada marca os dias em que acontece. */
  somenteDiasMarcados?: boolean;
}

/**
 * Funções iniciais, já com o rótulo de cada uma no Boletim Interno.
 *
 * É um **ponto de partida** da escala de guarda do Exército, não uma imposição:
 * tudo é renomeável, desativável e acrescentável em *Funções de serviço*. As
 * vagas por posto ficam zeradas de propósito — é o brigada que define quantos
 * de cada posto entram em cada função (requisito 13) —, e as duas subunidades
 * dos plantões são genéricas: cada OM renomeia para as companhias dela.
 */
const FUNCOES: FuncaoPadrao[] = [
  // Serviço externo cai em poucos dias do mês: nasce com dia marcado, para o
  // brigada escolher as datas em vez de apagar os dias em que não há serviço.
  { nome: 'Sup Dia Gu', sistema: 'PRETA_VERMELHA', somenteDiasMarcados: true,
    rotuloBI: 'Sup Dia Gu', secaoBI: 'EXTERNA', ordemBI: 10,
    rotuloPrevisao: 'Sup Dia Gu', ordemPrevisao: 10 },
  { nome: 'Mot Sup Dia Gu', sistema: 'PRETA_VERMELHA', somenteDiasMarcados: true,
    exigeHabilitacao: true, preferenciaAntiguidade: 'ANTIGO',
    rotuloBI: 'Mot Sup Dia Gu', secaoBI: 'EXTERNA', ordemBI: 20,
    rotuloPrevisao: 'Mot Sup Dia Gu', ordemPrevisao: 20 },
  { nome: 'SV Enf /H Mil', sistema: 'PRETA_VERMELHA', somenteDiasMarcados: true,
    rotuloBI: 'SV Enf /H Mil', secaoBI: 'EXTERNA', ordemBI: 30,
    rotuloPrevisao: 'SV Enf /H Mil', ordemPrevisao: 30 },

  { nome: 'Oficial de Dia', sistema: 'PRETA_VERMELHA',
    rotuloBI: `Of Dia ${OM_SIGLA}`, secaoBI: 'INTERNA', ordemBI: 100,
    rotuloPrevisao: 'Oficial de Dia', ordemPrevisao: 40 },
  { nome: 'Adjunto ao Oficial de Dia', sistema: 'PRETA_VERMELHA',
    rotuloBI: `Adj Of Dia ${OM_SIGLA}`, secaoBI: 'INTERNA', ordemBI: 110,
    rotuloPrevisao: 'Adj Of Dia', ordemPrevisao: 50 },
  { nome: 'Comandante da Guarda', sistema: 'PRETA_VERMELHA',
    rotuloBI: `Cmt Gd ${OM_SIGLA}`, secaoBI: 'INTERNA', ordemBI: 120,
    rotuloPrevisao: 'Cmt Gd', ordemPrevisao: 60 },
  { nome: 'Cabo da Guarda', sistema: 'PRETA_VERMELHA',
    rotuloBI: `Cb Gd ${OM_SIGLA}`, secaoBI: 'INTERNA', ordemBI: 130,
    rotuloPrevisao: 'Cb Gd', ordemPrevisao: 70 },
  { nome: 'Aux Cb Gd', sistema: 'PRETA_VERMELHA',
    rotuloBI: `Aux Cb Gd ${OM_SIGLA}`, secaoBI: 'INTERNA', ordemBI: 140,
    rotuloPrevisao: 'Auxiliar Cb Gd', ordemPrevisao: 80 },
  { nome: 'Motorista de Dia', sistema: 'PRETA_VERMELHA',
    exigeHabilitacao: true, preferenciaAntiguidade: 'ANTIGO',
    rotuloBI: `Mot Dia ${OM_SIGLA}`, secaoBI: 'INTERNA', ordemBI: 150,
    rotuloPrevisao: 'Motorista Dia', ordemPrevisao: 90 },
  { nome: 'Bombeiro de Dia', sistema: 'PRETA_VERMELHA',
    rotuloBI: `Bombeiro Dia ${OM_SIGLA} (Sobreaviso)`, secaoBI: 'INTERNA',
    mostrarVazioBI: true, ordemBI: 160,
    rotuloPrevisao: 'Bombeiro de Dia', ordemPrevisao: 150 },
  { nome: 'Sentinela', sistema: 'PRETA_VERMELHA', preferenciaAntiguidade: 'MODERNO',
    rotuloBI: `Gd ${OM_SIGLA}`, secaoBI: 'INTERNA', ordemBI: 170,
    rotuloPrevisao: 'Gd Qtl', ordemPrevisao: 100 },
  { nome: 'Sargento de Dia à Subunidade', sistema: 'PRETA_VERMELHA',
    rotuloBI: `Sgt Dia ${OM_SIGLA}`, secaoBI: 'INTERNA', ordemBI: 180,
    rotuloPrevisao: 'Sgt Dia', ordemPrevisao: 110 },
  { nome: 'Cabo de Dia', sistema: 'PRETA_VERMELHA',
    rotuloBI: `Cb Dia ${OM_SIGLA}`, secaoBI: 'INTERNA', ordemBI: 190,
    rotuloPrevisao: 'Cb Dia', ordemPrevisao: 120 },
  { nome: 'Plantão à 1ª Subunidade', sistema: 'PRETA_VERMELHA', preferenciaAntiguidade: 'ANTIGO',
    rotuloBI: 'Plantões da 1ª Subunidade', secaoBI: 'INTERNA', ordemBI: 200,
    rotuloPrevisao: 'Plantão 1ª SU', ordemPrevisao: 130 },
  { nome: 'Plantão à 2ª Subunidade', sistema: 'PRETA_VERMELHA', preferenciaAntiguidade: 'ANTIGO',
    rotuloBI: 'Plantões da 2ª Subunidade', secaoBI: 'INTERNA', ordemBI: 210,
    rotuloPrevisao: 'Plantão 2ª SU', ordemPrevisao: 140 },
  { nome: 'Graduado de Dia ao Rancho', sistema: 'PRETA_VERMELHA',
    rotuloBI: 'Graduado de dia ao Rancho (Sobreaviso)', secaoBI: 'INTERNA',
    mostrarVazioBI: true, ordemBI: 220,
    rotuloPrevisao: 'Graduado de Dia ao Rancho', ordemPrevisao: 160 },
  { nome: 'Guarnição de Serviço ao Rancho', sistema: 'PRETA_VERMELHA',
    rotuloBI: 'Guarnição de serviço ao Rancho', secaoBI: 'INTERNA',
    mostrarVazioBI: true, ordemBI: 230,
    rotuloPrevisao: 'Guarnição de Serviço ao Rancho', ordemPrevisao: 170 },

  // O Anotador é escolhido à mão, não mexe na folga e não sai no boletim.
  { nome: 'Anotador', sistema: 'PRETA_VERMELHA', contaFolga: false,
    rotuloBI: 'Anotador', secaoBI: 'OCULTA', ordemBI: 300,
    rotuloPrevisao: 'Anotador Portão Lateral', ordemPrevisao: 180 },
];

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly log = new Logger('Seed');

  constructor(
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
    @InjectRepository(Posto) private readonly postos: Repository<Posto>,
    @InjectRepository(Funcao) private readonly funcoes: Repository<Funcao>,
    @InjectRepository(FuncaoVaga) private readonly vagas: Repository<FuncaoVaga>,
    @InjectRepository(Companhia) private readonly companhias: Repository<Companhia>,
    @InjectRepository(Militar) private readonly militares: Repository<Militar>,
    private readonly ds: DataSource,
    @InjectRepository(Config) private readonly config: Repository<Config>,
    private readonly env: EnvService,
  ) {}

  async onApplicationBootstrap() {
    await this.criarAdmin();
    await this.criarPostos();
    await this.criarFuncoes();
    await this.prepararBoletim();
    await this.migrarVagasParaListaDePostos();
    await this.marcarServicosEventuais();
    await this.prepararPrevisao();
    await this.popularCompanhias();
    await this.ligarHierarquiaDeServico();
    await this.limparParametrosRemovidos();
    await this.prepararSentinelasEPlantoes();
    await this.marcarQuemOSargenteanteEdita();
  }

  /**
   * Nome e ordem de cada função na Previsão de Escala. Numa instalação que já
   * existe o seed não recria as funções, então os rótulos vêm por aqui — uma
   * vez só, e editáveis depois.
   */
  private async prepararPrevisao() {
    const marca = await this.config.findOne({ where: { chave: 'migracaoPrevisao' } });
    if (marca?.valor === 'feita') return;

    const existentes = await this.funcoes.find();
    let ajustadas = 0;
    for (const padrao of FUNCOES) {
      if (!padrao.rotuloPrevisao) continue;
      const atual = existentes.find((f) => normalizar(f.nome) === normalizar(padrao.nome));
      if (!atual || atual.rotuloPrevisao) continue;
      await this.funcoes.update(atual.id, {
        rotuloPrevisao: padrao.rotuloPrevisao,
        ordemPrevisao: padrao.ordemPrevisao ?? 0,
      });
      ajustadas++;
    }
    await this.config.upsert({ chave: 'migracaoPrevisao', valor: 'feita' }, ['chave']);
    if (ajustadas) {
      this.log.log(`Previsão de Escala preparada: ${ajustadas} função(ões) com rótulo próprio.`);
    }
  }

  /**
   * No modelo antigo a vaga pertencia a um posto só. Agora ela tem uma lista,
   * porque a quantidade é da função: a sentinela é sempre 9, e quem tira pode
   * mudar conforme a época. Move o posto antigo para dentro da lista.
   */
  /**
   * Serviço externo passa a ser de dia marcado. Numa instalação que já existe
   * as funções não são recriadas pelo seed, então a mudança precisa vir por
   * aqui — uma vez só, e reversível pelo próprio painel.
   */
  private async marcarServicosEventuais() {
    const marca = await this.config.findOne({ where: { chave: 'migracaoDiasMarcados' } });
    if (marca?.valor === 'feita') return;

    const eventuais = FUNCOES.filter((f) => f.somenteDiasMarcados).map((f) => normalizar(f.nome));
    const existentes = await this.funcoes.find();
    let marcadas = 0;
    for (const f of existentes) {
      if (f.somenteDiasMarcados) continue;
      if (!eventuais.includes(normalizar(f.nome))) continue;
      await this.funcoes.update(f.id, { somenteDiasMarcados: true });
      marcadas++;
    }

    await this.config.upsert({ chave: 'migracaoDiasMarcados', valor: 'feita' }, ['chave']);
    if (marcadas) {
      this.log.log(
        `${marcadas} serviço(s) externo(s) passaram a ocorrer só nos dias marcados. ` +
          'Marque as datas em Funções → Dias.',
      );
    }
  }

  /**
   * Primeira carga do cadastro de companhias.
   *
   * Até aqui a companhia era texto livre no militar e na vaga, e a lista das
   * telas saía dos militares já cadastrados. Numa instalação que está rodando,
   * esses nomes são a verdade — então o cadastro nasce com eles, em vez de
   * nascer vazio e obrigar o brigada a redigitar o que já está lá.
   */
  private async popularCompanhias() {
    const marca = await this.config.findOne({ where: { chave: 'migracaoCompanhias' } });
    if (marca?.valor === 'feita') return;

    const nomes = new Map<string, string>();
    const anotar = (bruto: string | null | undefined) => {
      const nome = (bruto ?? '').trim().replace(/\s+/g, ' ');
      if (!nome) return;
      const chave = normalizar(nome);
      if (!nomes.has(chave)) nomes.set(chave, nome);
    };
    for (const m of await this.militares.find({ select: { companhia: true } })) anotar(m.companhia);
    for (const v of await this.vagas.find({ select: { companhia: true } })) anotar(v.companhia);
    for (const u of await this.usuarios.find({ select: { companhias: true } })) {
      for (const c of u.companhias ?? []) anotar(c);
    }

    const existentes = await this.companhias.find();
    let criadas = 0;
    let ordem = existentes.reduce((max, c) => Math.max(max, c.ordem), 0);
    for (const nome of [...nomes.values()].sort((a, b) => a.localeCompare(b))) {
      if (existentes.some((c) => normalizar(c.nome) === normalizar(nome))) continue;
      await this.companhias.insert({ nome, ordem: ++ordem, ativo: true });
      criadas++;
    }

    await this.config.upsert({ chave: 'migracaoCompanhias', valor: 'feita' }, ['chave']);
    if (criadas) this.log.log(`${criadas} companhia(s) cadastradas a partir do efetivo.`);
  }

  /**
   * Liga a hierarquia entre funções que o batalhão já praticava no papel: o
   * Sargento de Dia é mais antigo que o Comandante da Guarda, e o Cabo de Dia
   * mais antigo que o Cabo da Guarda.
   *
   * Vem por migração porque numa instalação que já roda as funções não são
   * recriadas — e fica editável na tela, que é onde outra OM com outra prática
   * vai mexer.
   */
  private async ligarHierarquiaDeServico() {
    const marca = await this.config.findOne({ where: { chave: 'migracaoHierarquiaServico' } });
    if (marca?.valor === 'feita') return;

    const PARES: [string, string][] = [
      ['Sargento de Dia à Subunidade', 'Comandante da Guarda'],
      ['Cabo de Dia', 'Cabo da Guarda'],
    ];
    const existentes = await this.funcoes.find();
    const achar = (nome: string) =>
      existentes.find((f) => normalizar(f.nome) === normalizar(nome));

    let ligados = 0;
    for (const [nomeAntigo, nomeModerno] of PARES) {
      const antiga = achar(nomeAntigo);
      const moderna = achar(nomeModerno);
      if (!antiga || !moderna || antiga.maisAntigoQueFuncaoId) continue;
      await this.funcoes.update(antiga.id, { maisAntigoQueFuncaoId: moderna.id });
      ligados++;
    }

    await this.config.upsert({ chave: 'migracaoHierarquiaServico', valor: 'feita' }, ['chave']);
    if (ligados) {
      this.log.log(`${ligados} par(es) de função com antiguidade exigida entre si.`);
    }
  }

  /**
   * Apaga parâmetros que saíram do código.
   *
   * O valor fica na tabela `config` depois de o padrão ter sido gravado uma vez,
   * e continuaria aparecendo em `GET /config` — um parâmetro que a aplicação não
   * lê mais, convidando quem olha a mexer nele.
   */
  private async limparParametrosRemovidos() {
    const REMOVIDOS = ['margemFolga'];
    const achados = await this.config.find({ where: REMOVIDOS.map((chave) => ({ chave })) });
    if (!achados.length) return;
    await this.config.delete(achados.map((c) => c.chave));
    this.log.log(`${achados.length} parâmetro(s) removido(s) do banco: ${achados.map((c) => c.chave).join(', ')}.`);
  }

  /**
   * Prepara a tela de Sentinelas e Plantões: quais serviços ela edita e, se der,
   * as cotas usuais da sentinela.
   *
   * A escolha dos serviços é só conveniência: sem ela a tela lista as dezoito
   * funções e o brigada procura as três que importam. As **cotas por companhia**
   * não são semeadas — elas dependem do efetivo e da divisão de cada OM, e é a
   * própria tela de Sentinelas e Plantões que as define.
   */
  private async prepararSentinelasEPlantoes() {
    const marca = await this.config.findOne({ where: { chave: 'migracaoSentinelas' } });
    if (marca?.valor === 'feita') return;

    const funcoes = await this.funcoes.find({ relations: { vagas: { postos: true } } });
    const ehDaTela = (nome: string) => {
      const n = normalizar(nome);
      return n.includes('sentinela') || n.includes('plantao');
    };
    const daTela = funcoes.filter((f) => ehDaTela(f.nome)).map((f) => f.id);
    const atual = await this.config.findOne({ where: { chave: 'funcoesSentinelas' } });
    if (daTela.length && !atual?.valor) {
      await this.config.upsert({ chave: 'funcoesSentinelas', valor: daTela.join(',') }, ['chave']);
      this.log.log(`Sentinelas e Plantões: ${daTela.length} serviço(s) na tela.`);
    }

    await this.config.upsert({ chave: 'migracaoSentinelas', valor: 'feita' }, ['chave']);
  }

  private async migrarVagasParaListaDePostos() {
    const antigas = await this.vagas.find({ relations: { postos: true } });
    let migradas = 0;
    for (const v of antigas) {
      if (v.postoId && (v.postos ?? []).length === 0) {
        const posto = await this.postos.findOne({ where: { id: v.postoId } });
        if (posto) {
          v.postos = [posto];
          await this.vagas.save(v);
          migradas++;
        }
      }
    }
    if (migradas) {
      this.log.log(`${migradas} vaga(s) migrada(s) para a lista de postos elegíveis.`);
    }
  }

  /**
   * Instalação que já existia não tem os dados do Boletim Interno. Preenche o
   * rótulo e a seção das funções conhecidas e cria as três de sobreaviso que o
   * boletim publica mesmo vazias. Roda uma vez só.
   */
  private async prepararBoletim() {
    const marca = await this.config.findOne({ where: { chave: 'migracaoBI' } });
    if (marca?.valor === 'feita') return;

    const existentes = await this.funcoes.find();
    let ajustadas = 0;
    let criadas = 0;

    for (const padrao of FUNCOES) {
      const atual = existentes.find((f) => normalizar(f.nome) === normalizar(padrao.nome));
      if (atual) {
        if (!atual.rotuloBI) {
          await this.funcoes.update(atual.id, {
            rotuloBI: padrao.rotuloBI,
            secaoBI: padrao.secaoBI,
            mostrarVazioBI: padrao.mostrarVazioBI ?? false,
            ordemBI: padrao.ordemBI,
          });
          ajustadas++;
        }
      } else if (padrao.mostrarVazioBI) {
        // Só as de sobreaviso são criadas: elas existem no boletim mesmo sem
        // ninguém escalado. As demais, se o brigada apagou, foi de propósito.
        const bruto = await this.funcoes
          .createQueryBuilder('f')
          .select('MAX(f.ordem)', 'max')
          .getRawOne<{ max: number | null }>();
        await this.funcoes.insert({
          nome: padrao.nome,
          sistema: padrao.sistema,
          exigeHabilitacao: false,
          preferenciaAntiguidade: 'INDIFERENTE',
          intervaloMinimo: null,
          contaFolga: true,
          rotuloBI: padrao.rotuloBI,
          secaoBI: padrao.secaoBI,
          mostrarVazioBI: true,
          ordemBI: padrao.ordemBI,
          ordem: (bruto?.max ?? 0) + 1,
          ativo: true,
        });
        criadas++;
      }
    }

    // Função fora da lista padrão fica com o próprio nome como rótulo.
    for (const f of existentes) {
      if (!f.rotuloBI && !FUNCOES.some((p) => normalizar(p.nome) === normalizar(f.nome))) {
        await this.funcoes.update(f.id, { rotuloBI: f.nome, ordemBI: f.ordem * 10 });
        ajustadas++;
      }
    }

    await this.config.upsert({ chave: 'migracaoBI', valor: 'feita' }, ['chave']);
    if (ajustadas || criadas) {
      this.log.log(
        `Boletim Interno preparado: ${ajustadas} função(ões) com rótulo e ${criadas} de sobreaviso criada(s).`,
      );
    }
  }

  /** O gerente inicial. Só é criado quando não há nenhum usuário no banco. */
  private async criarAdmin() {
    if ((await this.usuarios.count()) > 0) return;
    const login = this.env.get<string>('ADMIN_LOGIN') ?? 'brigada';
    // Sem ADMIN_SENHA no .env, entra uma senha obviamente provisória: é melhor
    // o gerente topar com ela e trocar do que haver senha real no código.
    const senha = this.env.get<string>('ADMIN_SENHA') ?? 'trocar-no-primeiro-acesso';
    await this.usuarios.insert({
      login,
      nome: 'Gerente da Escala',
      papel: 'ADMIN',
      secao: 'Sgt Ajudante',
      ativo: true,
      senhaHash: await bcrypt.hash(senha, 10),
    });
    this.log.log(`Usuário gerente "${login}" criado. Troque a senha no primeiro acesso.`);
  }

  private async criarPostos() {
    if ((await this.postos.count()) > 0) return;
    await this.postos.insert(
      POSTOS.map((p, i) => ({
        ...p,
        ordem: i + 1,
        ativo: true,
        // De cabo para cima é só o gerente; soldado é do sargenteante da
        // companhia. A lista acima está em ordem de hierarquia, então "abaixo
        // do Cabo" é posição maior que a dele.
        soGerenteEdita: i + 1 <= ORDEM_DO_CABO,
      })),
    );
    this.log.log(`${POSTOS.length} postos/graduações iniciais cadastrados.`);
  }

  /**
   * Instalação que já roda: marca quem o sargenteante pode editar.
   *
   * A coluna nasce `true` (só o gerente) de propósito — é o lado seguro de
   * errar —, então sem esta passagem o sargenteante não mexeria em ninguém.
   * Aqui os soldados são liberados pela hierarquia já cadastrada: tudo abaixo
   * do Cabo. Graduação criada depois nasce restrita, e o brigada libera na tela
   * de Postos se quiser.
   */
  private async marcarQuemOSargenteanteEdita() {
    const marca = await this.config.findOne({ where: { chave: 'migracaoPostoDoSargenteante' } });
    if (marca?.valor === 'feita') return;

    const postos = await this.postos.find({ order: { ordem: 'ASC' } });
    const cabo = postos.find(
      (p) => normalizar(p.abreviacao) === 'cb' || normalizar(p.nome) === 'cabo',
    );
    // Sem Cabo cadastrado não há como dizer onde é "de cabo para cima": deixa
    // tudo com o gerente e não marca a migração como feita, para tentar de
    // novo quando a hierarquia estiver completa.
    if (!cabo) {
      this.log.warn(
        'Sem a graduação "Cb" na hierarquia, não dá para dizer quais graduações o ' +
          'sargenteante edita. Tudo segue só com o gerente.',
      );
      return;
    }

    let liberados = 0;
    for (const p of postos) {
      const soGerente = p.ordem <= cabo.ordem;
      if (p.soGerenteEdita === soGerente) continue;
      await this.postos.update(p.id, { soGerenteEdita: soGerente });
      if (!soGerente) liberados++;
    }

    await this.config.upsert({ chave: 'migracaoPostoDoSargenteante', valor: 'feita' }, ['chave']);
    this.log.log(
      `${liberados} graduação(ões) abaixo de ${cabo.abreviacao} liberadas para o sargenteante.`,
    );
  }

  private async criarFuncoes() {
    if ((await this.funcoes.count()) > 0) return;
    await this.funcoes.insert(
      FUNCOES.map((f, i) => ({
        nome: f.nome,
        sistema: f.sistema,
        exigeHabilitacao: f.exigeHabilitacao ?? false,
        preferenciaAntiguidade: f.preferenciaAntiguidade ?? ('INDIFERENTE' as PreferenciaAntiguidade),
        intervaloMinimo: null,
        contaFolga: f.contaFolga ?? true,
        rotuloBI: f.rotuloBI,
        secaoBI: f.secaoBI,
        mostrarVazioBI: f.mostrarVazioBI ?? false,
        ordemBI: f.ordemBI,
        ordem: i + 1,
        ativo: true,
      })),
    );
    this.log.log(`${FUNCOES.length} funções de serviço iniciais cadastradas (sem vagas definidas).`);
  }
}
