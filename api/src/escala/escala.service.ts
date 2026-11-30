import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  DataSource,
  LessThan,
  In,
  IsNull,
  LessThanOrEqual,
  MoreThan,
  MoreThanOrEqual,
  Repository,
} from 'typeorm';
import { UsuarioAtual } from '../auth/usuario-atual';
import {
  addDays,
  diaDaSemana,
  diffDays,
  hojeYmd,
  intervaloDatas,
  isYmd,
  toYmd,
} from '../common/date-utils';
import { TIPOS_ESCALA, TipoEscala } from '../common/enums';
import { podeEditarVaga, podeGerenciarMilitar } from '../common/escopo';
import { mesmaCompanhia } from '../common/texto';
import { ConfigService } from '../crud/configuracao';
import { DiasService } from '../crud/dias';
import {
  Dispensa,
  Escalacao,
  EscalacaoPublicada,
  AlteracaoExcepcional,
  Funcao,
  FuncaoVaga,
  VagaExcecao,
  Militar,
  Posto,
} from '../entities';
import {
  FuncaoInfo,
  MilitarInfo,
  planejar,
  ServicoInfo,
  fimDaIndisponibilidade,
  inicioDaIndisponibilidade,
  ocorreNoDia,
  diasDeFolgaNaEscala,
  VagaInfo,
  cotaDaVaga,
  donosDaFolga,
  ocupadosPor,
  indexarExcecoesVaga,
  tipoEscalaDaFuncao,
  tipoEscalaDoMilitar,
} from './planejador';
import { EscaladoBI, FuncaoBI, montarBoletim } from './boletim';
import { SalvarDiaDto } from './escala.dto';

/**
 * A vaga do banco no formato que `cotaDaVaga` espera. Existe para a regra de
 * cota viver num lugar só: toda tela que mostra "previsto" passa por ela, ou
 * mostra número diferente do que a geração usa.
 */
function paraCota(v: FuncaoVaga): VagaInfo {
  return {
    funcaoId: v.funcaoId,
    postoIds: (v.postos ?? []).map((p) => p.id),
    qtdPreta: v.qtdPreta,
    qtdVermelha: v.qtdVermelha,
    qtdCorrida: v.qtdCorrida,
    companhia: v.companhia ?? '',
    diasSemana: v.diasSemana,
    qtd: v.qtd,
  };
}

@Injectable()
export class EscalaService {
  constructor(
    @InjectRepository(Escalacao) private readonly escalacoes: Repository<Escalacao>,
    @InjectRepository(EscalacaoPublicada)
    private readonly publicadas: Repository<EscalacaoPublicada>,
    @InjectRepository(Militar) private readonly militares: Repository<Militar>,
    @InjectRepository(Posto) private readonly postos: Repository<Posto>,
    @InjectRepository(Funcao) private readonly funcoes: Repository<Funcao>,
    @InjectRepository(AlteracaoExcepcional)
    private readonly alteracoes: Repository<AlteracaoExcepcional>,
    @InjectRepository(FuncaoVaga) private readonly vagas: Repository<FuncaoVaga>,
    @InjectRepository(VagaExcecao) private readonly excecoesVaga: Repository<VagaExcecao>,
    @InjectRepository(Dispensa) private readonly dispensas: Repository<Dispensa>,
    private readonly dias: DiasService,
    private readonly config: ConfigService,
    private readonly ds: DataSource,
  ) {}

  /**
   * Requisito 23: gera (ou regera) a escala da janela pedida, preservando o que
   * o brigada editou à mão. Por padrão vai de hoje até hoje + horizonte.
   */
  async gerar(inicioPedido?: string, fimPedido?: string) {
    const inicio = inicioPedido ?? hojeYmd();
    const horizonte = await this.config.numero('horizonteDias', 30);
    const fim = fimPedido ?? addDays(hojeYmd(), horizonte);
    if (!isYmd(inicio) || !isYmd(fim)) throw new BadRequestException('Período inválido');
    if (diffDays(inicio, fim) < 0) {
      throw new BadRequestException('A data final é anterior à data inicial');
    }
    if (diffDays(inicio, fim) > 400) {
      throw new BadRequestException('Gere no máximo 400 dias por vez');
    }

    // Só o que foi gerado automaticamente e não está travado é refeito: as
    // edições manuais do brigada sobrevivem à regeração (requisito 18).
    await this.escalacoes.delete({
      data: Between(inicio, fim),
      origem: 'AUTO',
      travado: false,
    });

    const entrada = await this.montarEntrada(inicio, fim);
    const resultado = planejar(entrada);

    if (resultado.novas.length) {
      await this.escalacoes.insert(
        resultado.novas.map((n) => ({
          ...n,
          militarFolgaId: null,
          textoLivre: null,
          zeraFolga: true,
          origem: 'AUTO' as const,
          travado: false,
          observacao: '',
        })),
      );
    }

    return {
      inicio,
      fim,
      criadas: resultado.novas.length,
      preservadas: entrada.preservadas.length,
      vagasEmAberto: resultado.vagasEmAberto,
      intervalosRelaxados: resultado.intervalosRelaxados,
    };
  }

  /**
   * Refaz **um serviço** a partir de um dia, com as folgas de agora.
   *
   * A geração do Painel vale para tudo e começa em hoje; isto é o bisturi. Com
   * o começo de uso cheio de correção à mão, o brigada arruma a folga de um
   * serviço e precisa que **só aquele** serviço se redistribua da data tal para
   * a frente — sem encostar nos dias anteriores, que ele já acertou, nem nos
   * outros serviços, que já estão como ele quer.
   *
   * O que não é daquele serviço entra como `preservadas`: ninguém é escalado
   * duas vezes no mesmo dia, e a folga continua saindo do histórico real.
   */
  async regerarFuncao(
    dto: {
      funcaoId: number;
      inicio: string;
      fim?: string;
      incluirManuais?: boolean;
    },
    usuario: UsuarioAtual,
  ) {
    const funcao = await this.funcoes.findOne({
      where: { id: dto.funcaoId },
      relations: { vagas: { postos: true } },
    });
    if (!funcao) throw new NotFoundException('Função não encontrada');

    const hoje = hojeYmd();
    const inicio = dto.inicio;
    const horizonte = await this.config.numero('horizonteDias', 30);
    /**
     * Sem data final, vai **até o fim da escala**.
     *
     * É o que "regerar daqui para frente" quer dizer: o horizonte de geração
     * ou, se houver lançamento mais adiante — manual, troca, um horizonte que
     * já foi maior —, até o último dia daquele serviço. Pedir o dia final para
     * quem só quer "o resto" era uma pergunta sem resposta óbvia.
     */
    const ultimoDoServico = await this.escalacoes.findOne({
      where: { funcaoId: dto.funcaoId },
      order: { data: 'DESC' },
      select: { data: true },
    });
    const limite = [addDays(hoje, horizonte), ultimoDoServico?.data ?? '']
      .filter(Boolean)
      .sort()
      .at(-1)!;
    const fim = dto.fim ?? (limite > inicio ? limite : inicio);
    if (!isYmd(inicio) || !isYmd(fim)) throw new BadRequestException('Período inválido');
    if (diffDays(inicio, fim) < 0) {
      throw new BadRequestException('A data final é anterior à data inicial');
    }
    if (diffDays(inicio, fim) > 400) {
      throw new BadRequestException('Refaça no máximo 400 dias por vez');
    }
    // O passado é histórico: é dele que a folga de todo mundo sai. Refazer
    // daria outra escala para dias que já aconteceram e mudaria a conta de
    // quem não tem nada a ver com o ajuste.
    if (inicio < hoje) {
      throw new BadRequestException(
        'Só dá para refazer de hoje em diante: os dias que já passaram são o histórico de ' +
          'folga de todo mundo. Para corrigir um dia que passou, use a própria planilha.',
      );
    }

    const ehGerente = usuario.papel === 'ADMIN';

    /**
     * Quais companhias deste serviço vão ser refeitas.
     *
     * `null` é "todas", e só o gerente chega nisso. O sargenteante refaz **as
     * vagas a cargo da companhia dele**, e só as que são de graduação que ele
     * altera — assim cada escala fica segregada: as vagas das outras
     * companhias nem são apagadas, entram como ocupação e continuam iguais.
     */
    let companhiasAlvo: string[] | null = null;
    if (!ehGerente) {
      if (!(usuario.funcoesPermitidas ?? []).includes(funcao.id)) {
        throw new ForbiddenException(
          `"${funcao.nome}" não está entre as funções liberadas para você. Peça a alteração ` +
            'pela página de solicitações.',
        );
      }
      const suas = usuario.companhias ?? [];
      const dele = (funcao.vagas ?? []).filter(
        (v) =>
          (v.companhia ?? '').trim() &&
          (!suas.length || suas.some((c) => mesmaCompanhia(c, v.companhia ?? ''))) &&
          (v.postos ?? []).length > 0 &&
          (v.postos ?? []).every((posto) => !posto.soGerenteEdita),
      );
      if (!dele.length) {
        throw new ForbiddenException(
          `Em "${funcao.nome}" não há vaga a cargo da sua companhia com graduação que você ` +
            'altera. Quem refaz este serviço é o gerente da escala — peça pela página de ' +
            'solicitações.',
        );
      }
      companhiasAlvo = [...new Set(dele.map((v) => (v.companhia ?? '').trim()))];
    }

    // Limpar o que foi lançado à mão é do gerente: a linha manual pode ter
    // troca ou rendição com militar de outra companhia, e apagá-la tiraria do
    // serviço quem não é dele.
    const incluirManuais = dto.incluirManuais === true && ehGerente;

    const apagadas = await this.escalacoes.delete({
      data: Between(inicio, fim),
      funcaoId: dto.funcaoId,
      ...(companhiasAlvo ? { companhia: In(companhiasAlvo) } : {}),
      // Sem `incluirManuais`, o lançamento à mão sobrevive — é a mesma promessa
      // da geração normal.
      ...(incluirManuais ? {} : { origem: 'AUTO' as const, travado: false }),
    });

    const entrada = await this.montarEntrada(inicio, fim);
    const resultado = planejar({
      ...entrada,
      funcoes: entrada.funcoes.filter((f) => f.id === dto.funcaoId),
      vagas: entrada.vagas.filter(
        (v) =>
          v.funcaoId === dto.funcaoId &&
          (!companhiasAlvo || companhiasAlvo.some((c) => mesmaCompanhia(c, v.companhia))),
      ),
    });

    if (resultado.novas.length) {
      await this.escalacoes.insert(
        resultado.novas.map((n) => ({
          ...n,
          militarFolgaId: null,
          textoLivre: null,
          zeraFolga: true,
          origem: 'AUTO' as const,
          travado: false,
          observacao: '',
        })),
      );
    }

    return {
      funcaoId: funcao.id,
      funcao: funcao.nome,
      inicio,
      fim,
      /** Companhias refeitas; vazio = o serviço inteiro, como o gerente faz. */
      companhias: companhiasAlvo ?? [],
      apagadas: apagadas.affected ?? 0,
      criadas: resultado.novas.length,
      /** Dias em que a vaga ficou sem ninguém elegível. */
      vagasEmAberto: resultado.vagasEmAberto,
      intervalosRelaxados: resultado.intervalosRelaxados,
      /**
       * A correção de antiguidade entre funções só acontece entre serviços
       * planejados juntos. Refazendo um sozinho, o par pode ficar invertido — e
       * é a conferência do Painel que aponta.
       */
      confiraAntiguidade: !!funcao.maisAntigoQueFuncaoId,
    };
  }

  /** Monta o retrato do banco que o planejador consome. */
  private async montarEntrada(inicio: string, fim: string) {
    const [
      postos,
      militares,
      funcoes,
      vagas,
      dispensas,
      diasTipo,
      alteracoes,
      excecoesDeVaga,
    ] = await Promise.all([
      this.postos.find({ order: { ordem: 'ASC' } }),
      this.militares.find({ where: { ativo: true }, relations: { funcoesBloqueadas: true } }),
      this.funcoes.find({ where: { ativo: true }, order: { ordem: 'ASC' }, relations: { dias: true, periodos: true } }),
      this.vagas.find({ relations: { postos: true } }),
      this.dispensas.find(),
      this.dias.mapaDeExcecoes(inicio, fim),
      // Alterações excepcionais que alcançam a janela: quem deixa de concorrer
      // e quem passa a concorrer, por prazo. dataFim nulo é sem prazo.
      this.alteracoes.find({
        where: [
          { dataInicio: LessThanOrEqual(fim), dataFim: MoreThanOrEqual(inicio) },
          { dataInicio: LessThanOrEqual(fim), dataFim: IsNull() },
        ],
      }),
      this.excecoesVaga.find({ where: { data: Between(inicio, fim) } }),
    ]);

    const [historico, preservadas] = await Promise.all([
      this.escalacoes.find({
        where: { data: LessThan(inicio) },
        select: {
          data: true,
          funcaoId: true,
          militarId: true,
          militarFolgaId: true,
          militarRendicaoId: true,
          folgaRendicao: true,
          postoId: true,
          companhia: true,
          tipoEscala: true,
          zeraFolga: true,
        },
      }),
      this.escalacoes.find({
        where: { data: Between(inicio, fim) },
        select: {
          data: true,
          funcaoId: true,
          militarId: true,
          militarFolgaId: true,
          militarRendicaoId: true,
          folgaRendicao: true,
          postoId: true,
          companhia: true,
          tipoEscala: true,
          zeraFolga: true,
        },
      }),
    ]);

    const funcoesInfo: FuncaoInfo[] = funcoes.map((f) => ({
      id: f.id,
      nome: f.nome,
      sistema: f.sistema,
      ordem: f.ordem,
      exigeHabilitacao: f.exigeHabilitacao,
      preferenciaAntiguidade: f.preferenciaAntiguidade,
      intervaloMinimo: f.intervaloMinimo,
      maisAntigoQueFuncaoId: f.maisAntigoQueFuncaoId,
      contaFolga: f.contaFolga,
      // Só declara os dias quando a função é de ocorrência eventual; nulo
      // mantém o padrão de acontecer todo dia.
      diasMarcados: f.somenteDiasMarcados ? (f.dias ?? []).map((d) => d.data) : null,
      periodos: (f.periodos ?? []).map((p) => ({
        tipo: p.tipo,
        dataInicio: p.dataInicio,
        dataFim: p.dataFim,
      })),
    }));

    // Alteração por posto vale para todos os militares dele; por militar, só
    // para ele. O planejador recebe as duas já resolvidas em uma lista por
    // militar, para não ter de conhecer o alcance.
    const paraInfo = (a: AlteracaoExcepcional) => ({
      tipo: a.tipo,
      nominal: a.militarId != null,
      funcaoId: a.funcaoId,
      escalas: a.escalas,
      diasSemana: a.diasSemana,
      dataInicio: a.dataInicio,
      dataFim: a.dataFim,
    });
    const porMilitarId = new Map<number, ReturnType<typeof paraInfo>[]>();
    const porPostoId = new Map<number, ReturnType<typeof paraInfo>[]>();
    for (const a of alteracoes) {
      const alvo = a.militarId != null ? porMilitarId : a.postoId != null ? porPostoId : null;
      const chave = a.militarId ?? a.postoId;
      if (!alvo || chave == null) continue;
      const lista = alvo.get(chave) ?? [];
      lista.push(paraInfo(a));
      alvo.set(chave, lista);
    }
    const alteracoesDe = (m: { id: number; postoId: number }) => [
      ...(porPostoId.get(m.postoId) ?? []),
      ...(porMilitarId.get(m.id) ?? []),
    ];

    const militaresInfo: MilitarInfo[] = militares.map((m) => ({
      id: m.id,
      nomeGuerra: m.nomeGuerra,
      postoId: m.postoId,
      ordemAntiguidade: m.ordemAntiguidade,
      folgaDesde: m.folgaDesde,
      dataZeroPreta: m.dataZeroPreta,
      dataZeroVermelha: m.dataZeroVermelha,
      dataZeroCorrida: m.dataZeroCorrida,
      habilitadoMotorista: m.habilitadoMotorista,
      companhia: m.companhia ?? '',
      sistemaEscala: m.sistemaEscala ?? null,
      dataSaida: m.dataSaida,
      funcoesBloqueadas: (m.funcoesBloqueadas ?? []).map((f) => f.id),
      alteracoes: alteracoesDe(m),
    }));

    // Serviços de funções fora do sistema de folga (Anotador) ocupam o militar
    // no dia, mas não entram no cálculo de folga nem de intervalo.
    const foraDaFolga = new Set(funcoes.filter((f) => !f.contaFolga).map((f) => f.id));
    const marcar = (lista: typeof historico): ServicoInfo[] =>
      lista.map((s) => ({ ...s, contaFolga: !foraDaFolga.has(s.funcaoId) }) as ServicoInfo);

    return {
      inicio,
      fim,
      postos: postos.map((p) => ({ id: p.id, ordem: p.ordem, abreviacao: p.abreviacao })),
      militares: militaresInfo,
      funcoes: funcoesInfo,
      vagas: vagas.map((v) => ({
        funcaoId: v.funcaoId,
        postoIds: (v.postos ?? []).map((p) => p.id),
        qtdPreta: v.qtdPreta,
        qtdVermelha: v.qtdVermelha,
        qtdCorrida: v.qtdCorrida,
        diasSemana: v.diasSemana,
        qtd: v.qtd,
        companhia: v.companhia ?? '',
      })),
      excecoesVaga: excecoesDeVaga.map((e) => ({
        funcaoId: e.funcaoId,
        companhia: e.companhia ?? '',
        data: e.data,
        qtd: e.qtd,
      })),
      dispensas: dispensas.map((d) => ({
        militarId: d.militarId,
        dataInicio: d.dataInicio,
        dataFim: d.dataFim,
        aguardaApresentacao: d.aguardaApresentacao,
        dispensaDiaAnterior: d.dispensaDiaAnterior,
      })),
      diasTipo,
      historico: marcar(historico),
      preservadas: marcar(preservadas),
      intervaloMinimo: await this.config.numero('intervaloMinimo', 2),
    };
  }

  /**
   * Requisito 23: publica o retrato que o usuário comum vê na porta 80. Até
   * clicar aqui, nada do que o brigada mexeu aparece para a tropa.
   */
  async publicar() {
    const agora = new Date();
    const trabalho = await this.escalacoes.find();
    await this.ds.transaction(async (m) => {
      // DELETE, não TRUNCATE: no MySQL o TRUNCATE faz commit implícito e
      // romperia a atomicidade da troca do retrato publicado.
      await m.createQueryBuilder().delete().from(EscalacaoPublicada).execute();
      if (trabalho.length) {
        await m.insert(
          EscalacaoPublicada,
          trabalho.map((e) => ({
            data: e.data,
            funcaoId: e.funcaoId,
            militarId: e.militarId,
            militarFolgaId: e.militarFolgaId,
            militarRendicaoId: e.militarRendicaoId,
            folgaRendicao: e.folgaRendicao,
            textoLivre: e.textoLivre,
            postoId: e.postoId,
            companhia: e.companhia,
            tipoEscala: e.tipoEscala,
            zeraFolga: e.zeraFolga,
            origem: e.origem,
            travado: e.travado,
            observacao: e.observacao,
            publicadoEm: agora,
          })),
        );
      }
    });
    await this.config.gravar('publicadoEm', agora.toISOString());
    return { publicadas: trabalho.length, publicadoEm: agora.toISOString() };
  }

  /** O botão único do requisito 23: gera até hoje+horizonte e publica. */
  async aplicar() {
    const geracao = await this.gerar();
    const publicacao = await this.publicar();
    return { ...geracao, ...publicacao };
  }

  async status() {
    const hoje = hojeYmd();
    const [totalTrabalho, totalPublicado, cfg] = await Promise.all([
      this.escalacoes.count(),
      this.publicadas.count(),
      this.config.todas(),
    ]);
    // Consulta bruta não passa pelo transformer da coluna: o driver pode
    // devolver um Date aqui, então normalizamos para 'YYYY-MM-DD'.
    const ultima = await this.escalacoes
      .createQueryBuilder('e')
      .select('MAX(e.data)', 'max')
      .getRawOne<{ max: unknown }>();
    const pendentes = await this.escalacoes.count({
      where: { data: Between(hoje, addDays(hoje, 3650)), origem: 'MANUAL' },
    });
    // A tropa só vê o que foi publicado. Se a escala de trabalho mudou depois
    // da última publicação, o brigada precisa saber que falta clicar em aplicar.
    let pendentePublicacao = totalTrabalho !== totalPublicado;
    if (!pendentePublicacao && cfg.publicadoEm) {
      const depois = await this.escalacoes.count({
        where: { atualizadoEm: MoreThan(new Date(cfg.publicadoEm)) },
      });
      pendentePublicacao = depois > 0;
    }

    return {
      hoje,
      titulo: cfg.titulo,
      publicadoEm: cfg.publicadoEm || null,
      pendentePublicacao,
      escalacoesTrabalho: totalTrabalho,
      escalacoesPublicadas: totalPublicado,
      ultimoDiaGerado: toYmd(ultima?.max) ?? null,
      edicoesManuaisFuturas: pendentes,
      horizonteDias: Number(cfg.horizonteDias),
      intervaloMinimo: Number(cfg.intervaloMinimo),
    };
  }

  /**
   * Requisito 18: o dia aberto para edição — cada função com suas vagas por
   * posto, quem está lançado e quem são os candidatos ordenados por folga.
   */
  async dia(data: string, usuario: UsuarioAtual) {
    if (!isYmd(data)) throw new BadRequestException('Data inválida (use AAAA-MM-DD)');
    const [funcoes, vagas, lancadas, calendario, excecoesDeVaga] = await Promise.all([
      this.funcoes.find({
        where: { ativo: true },
        order: { ordem: 'ASC' },
        relations: { dias: true, periodos: true },
      }),
      this.vagas.find({ relations: { postos: true } }),
      this.escalacoes.find({
        where: { data },
        relations: {
          militar: { posto: true },
          posto: true,
          militarQueRendeu: { posto: true },
        },
      }),
      this.dias.calendario(data, data),
      this.excecoesVaga.find({ where: { data } }),
    ]);
    const excecoesDeCota = indexarExcecoesVaga(excecoesDeVaga);

    const tipoDia = calendario[0];
    const podeEditar = (funcaoId: number, companhia: string) =>
      podeEditarVaga(usuario, funcaoId, companhia);

    const candidatos = await this.candidatosDoDia(data);

    const saida = funcoes.map((f) => {
      const tipo = tipoEscalaDaFuncao(
        {
          id: f.id,
          nome: f.nome,
          sistema: f.sistema,
          ordem: f.ordem,
          exigeHabilitacao: f.exigeHabilitacao,
          preferenciaAntiguidade: f.preferenciaAntiguidade,
          intervaloMinimo: f.intervaloMinimo,
          contaFolga: f.contaFolga,
        },
        data,
        tipoDia.excecao ? { [data]: tipoDia.tipo } : {},
      );
      // Função que não ocorre hoje não tem vaga: a tela mostra zero previsto
      // em vez de oferecer lugares que ninguém vai tirar.
      const ocorre = ocorreNoDia(
        {
          id: f.id,
          nome: f.nome,
          sistema: f.sistema,
          ordem: f.ordem,
          exigeHabilitacao: f.exigeHabilitacao,
          preferenciaAntiguidade: f.preferenciaAntiguidade,
          diasMarcados: f.somenteDiasMarcados ? (f.dias ?? []).map((d) => d.data) : null,
          periodos: (f.periodos ?? []).map((p) => ({
            tipo: p.tipo,
            dataInicio: p.dataInicio,
            dataFim: p.dataFim,
          })),
        },
        data,
      );
      const daFuncao = ocorre ? vagas.filter((v) => v.funcaoId === f.id) : [];
      return {
        funcaoId: f.id,
        nome: f.nome,
        sistema: f.sistema,
        exigeHabilitacao: f.exigeHabilitacao,
        preferenciaAntiguidade: f.preferenciaAntiguidade,
        intervaloMinimo: f.intervaloMinimo,
        contaFolga: f.contaFolga,
        /** Função eventual que não acontece hoje: fica recolhida na tela. */
        somenteDiasMarcados: f.somenteDiasMarcados,
        ocorreHoje: ocorre,
        tipoEscala: tipo,
        // A função é editável quando ao menos uma das vagas dela é.
        podeEditar: daFuncao.length
          ? daFuncao.some((v) => podeEditar(f.id, v.companhia ?? ''))
          : podeEditar(f.id, ''),
        vagas: daFuncao.map((v) => ({
          id: v.id,
          postoIds: (v.postos ?? []).map((p) => p.id),
          postoAbrev: (v.postos ?? []).map((p) => p.abreviacao).join(' / '),
          rotulo: v.rotulo ?? '',
          companhia: v.companhia ?? '',
          previsto: cotaDaVaga(paraCota(v), tipo, data, excecoesDeCota),
          podeEditar: podeEditar(f.id, v.companhia ?? ''),
        })),
        escalados: lancadas
          .filter((e) => e.funcaoId === f.id)
          .map((e) => ({
            id: e.id,
            militarId: e.militarId,
            nomeGuerra: e.militar?.nomeGuerra ?? '',
            textoLivre: e.textoLivre,
            militarFolgaId: e.militarFolgaId,
            /** Rendição: quem assumiu o serviço no meio do dia. */
            militarRendicaoId: e.militarRendicaoId,
            nomeRendicao: e.militarQueRendeu?.nomeGuerra ?? '',
            folgaRendicao: e.folgaRendicao,
            postoId: e.postoId,
            postoAbrev: e.posto?.abreviacao ?? '',
            companhia: e.companhia ?? '',
            podeEditar: podeEditar(f.id, e.companhia ?? ''),
            tipoEscala: e.tipoEscala,
            zeraFolga: e.zeraFolga,
            origem: e.origem,
            travado: e.travado,
          })),
      };
    });

    return { data, dia: tipoDia, funcoes: saida, candidatos };
  }

  /**
   * O usuário pode mexer numa vaga desta função e desta companhia?
   *
   * O brigada pode tudo. O sargenteante precisa ter a função liberada e, quando
   * a vaga tem companhia responsável, responder por ela — é o que impede um
   * sargenteante de mexer na escala da companhia do outro.
   */
  /** Candidatos do dia, por posto, com a folga de cada escala e os impedimentos. */
  private async candidatosDoDia(data: string) {
    const foraDaFolga = new Set(
      (await this.funcoes.find({ where: { contaFolga: false } })).map((f) => f.id),
    );
    const [militares, dispensas, servicos, excecoesDoDia, doDia] = await Promise.all([
      this.militares.find({
        where: { ativo: true },
        relations: { posto: true, funcoesBloqueadas: true },
        // Mesma ordem da planilha: hierarquia e, dentro do posto, antiguidade.
        // `ordemAntiguidade` é numerada por posto, então sozinha ela intercala
        // as graduações na lista de candidatos.
        order: { posto: { ordem: 'ASC' }, ordemAntiguidade: 'ASC', id: 'ASC' },
      }),
      this.dispensas.find(),
      this.escalacoes.find({
        select: {
          militarId: true,
          militarFolgaId: true,
          militarRendicaoId: true,
          folgaRendicao: true,
          funcaoId: true,
          data: true,
          tipoEscala: true,
          zeraFolga: true,
        },
      }),
      // Exceções do dia e dos 40 seguintes: a apresentação de quem volta de
      // dispensa pode cair num feriado logo adiante, e a regra precisa saber.
      this.dias.mapaDeExcecoes(data, addDays(data, 40)),
      // Alterações que valem hoje: o que o militar deixa de poder tirar e o
      // que ele passa a poder, mesmo fora do posto.
      this.alteracoes.find({
        where: [
          { dataInicio: LessThanOrEqual(data), dataFim: MoreThanOrEqual(data) },
          { dataInicio: LessThanOrEqual(data), dataFim: IsNull() },
        ],
        relations: { funcao: true },
      }),
    ]);

    // Para contar folga em dias da escala é preciso o calendário desde o
    // serviço mais antigo que ainda manda na folga de alguém.
    const maisAntigo = servicos.reduce<string | null>(
      (menor, s) => (!menor || s.data < menor ? s.data : menor),
      null,
    );
    const sementesMaisAntigas = militares
      .flatMap((m) => [m.dataZeroPreta, m.dataZeroVermelha, m.dataZeroCorrida])
      .filter((d): d is string => !!d)
      .sort()[0];
    const inicioDaFolga = [maisAntigo, sementesMaisAntigas, data]
      .filter((d): d is string => !!d)
      .sort()[0];
    const excecoesParaFolga = await this.dias.mapaDeExcecoes(inicioDaFolga, data);

    const ultimoZero = new Map<string, string>();
    const ultimoServico = new Map<number, string>();
    const escaladoHoje = new Set<number>();
    const marcoDaFolga = new Map(militares.map((m) => [m.id, m.folgaDesde ?? null]));
    for (const s of servicos) {
      // Quem aparece na tabela, o titular da folga numa troca e quem rendeu:
      // os três ficam indisponíveis no dia, porque ninguém acumula dois
      // serviços. Vale até para o Anotador.
      if (s.data === data) for (const id of ocupadosPor(s)) escaladoHoje.add(id);
      if (s.data >= data) continue;
      // Mas função fora do sistema de folga não entra na conta de folga nem
      // de intervalo.
      if (foraDaFolga.has(s.funcaoId)) continue;
      for (const dono of donosDaFolga(s)) {
        // Serviço anterior ao marco de recontagem do militar não conta para a
        // folga dele (promoção com folga resetada); para o intervalo, conta.
        const marco = marcoDaFolga.get(dono) ?? null;
        if (s.zeraFolga && (!marco || s.data >= marco)) {
          const k = `${dono}:${s.tipoEscala}`;
          const atual = ultimoZero.get(k);
          if (!atual || s.data > atual) ultimoZero.set(k, s.data);
        }
        const ult = ultimoServico.get(dono);
        if (!ult || s.data > ult) ultimoServico.set(dono, s.data);
      }
    }

    return militares
      // Quem já saiu da OM não aparece como candidato a partir da data dele.
      .filter((m) => !m.dataSaida || data < m.dataSaida)
      .map((m) => {
      const sementes: Record<TipoEscala, string | null> = {
        PRETA: m.dataZeroPreta,
        VERMELHA: m.dataZeroVermelha,
        CORRIDA: m.dataZeroCorrida,
      };
      const folgas = {} as Record<TipoEscala, number | null>;
      for (const tipo of TIPOS_ESCALA) {
        const porServico = ultimoZero.get(`${m.id}:${tipo}`) ?? null;
        const semente = sementes[tipo];
        const zero =
          porServico && semente ? (porServico > semente ? porServico : semente) : porServico ?? semente;
        // Em dias da escala, como a tropa conta (ver `diasDeFolgaNaEscala`).
        folgas[tipo] = zero ? diasDeFolgaNaEscala(zero, data, tipo, excecoesParaFolga) : null;
      }
      // Mesma regra do planejador: quem tem de se apresentar só volta no dia
      // seguinte ao da apresentação, que é em dia de expediente.
      const dispensa = dispensas.find(
        (d) =>
          d.militarId === m.id &&
          inicioDaIndisponibilidade(d) <= data &&
          data <= fimDaIndisponibilidade(d, excecoesDoDia),
      );
      const ult = ultimoServico.get(m.id);
      return {
        militarId: m.id,
        nomeGuerra: m.nomeGuerra,
        postoId: m.postoId,
        postoAbrev: m.posto?.abreviacao ?? '',
        companhia: m.companhia,
        /**
         * Graduação que só o gerente altera (de cabo para cima). Vem no
         * candidato para a tela não oferecer ao sargenteante quem ele não pode
         * escalar — o servidor recusaria depois.
         */
        soGerenteEdita: m.posto?.soGerenteEdita ?? false,
        /**
         * Escala em que ele concorre, quando não segue a do serviço: é por ela
         * que a tela sabe qual das três folgas mostrar para este militar.
         */
        sistemaEscala: m.sistemaEscala ?? null,
        ordemAntiguidade: m.ordemAntiguidade,
        habilitadoMotorista: m.habilitadoMotorista,
        funcoesBloqueadas: (m.funcoesBloqueadas ?? []).map((f) => f.id),
        /**
         * Funções que ele pode tirar hoje apesar de o posto não prever — é o
         * que deixa o brigada escolhê-lo na vaga sem mexer na regra dela.
         */
        funcoesAutorizadas: doDia
          .filter(
            (a) =>
              a.tipo === 'PERMITE' &&
              (a.militarId === m.id || a.postoId === m.postoId) &&
              a.funcaoId != null,
          )
          .map((a) => a.funcaoId as number),
        /** Funções que ele está impedido de tirar hoje, e por quê. */
        funcoesImpedidas: doDia
          .filter(
            (a) =>
              a.tipo === 'PROIBE' &&
              (a.militarId === m.id || a.postoId === m.postoId) &&
              (a.diasSemana?.length ? a.diasSemana.includes(diaDaSemana(data)) : true),
          )
          .map((a) => ({
            funcaoId: a.funcaoId,
            funcaoNome: a.funcao?.nome ?? null,
            escalas: a.escalas ?? null,
            motivo: a.motivo,
          })),
        folgas,
        ultimoServico: ult ?? null,
        diasDesdeUltimoServico: ult ? diffDays(ult, data) : null,
        dispensado: !!dispensa,
        motivoDispensa: dispensa
          ? (
              `${dispensa.dataInicio} a ${dispensa.dataFim} ${dispensa.motivo}`.trim() +
              (dispensa.aguardaApresentacao
                ? ` · apresenta em ${fimDaIndisponibilidade(dispensa, excecoesDoDia)}`
                : '')
            ).trim()
          : null,
        jaEscaladoNoDia: escaladoHoje.has(m.id),
      };
    });
  }

  /**
   * Grava a edição manual de um dia. Só as funções enviadas são tocadas, e o
   * sargenteante só pode enviar as funções que o brigada liberou (requisito 25).
   * O que é gravado aqui fica travado: a regeração automática não desfaz.
   */
  async salvarDia(data: string, dto: SalvarDiaDto, usuario: UsuarioAtual) {
    if (!isYmd(data)) throw new BadRequestException('Data inválida (use AAAA-MM-DD)');

    // O escopo da edição é função + companhia: o sargenteante da 2ª Cia salva as
    // vagas da 2ª Cia sem encostar nas da 1ª Cia, dentro da mesma função.
    const escopos = dto.funcoes.map((f) => ({
      funcaoId: f.funcaoId,
      companhia: (f.companhia ?? '').trim(),
    }));
    const funcoesEnviadas = escopos.map((e) => e.funcaoId);
    const chavesEditadas = new Set(escopos.map((e) => `${e.funcaoId}:${e.companhia.toLowerCase()}`));

    for (const e of escopos) {
      if (!podeEditarVaga(usuario, e.funcaoId, e.companhia)) {
        throw new ForbiddenException(
          e.companhia
            ? `Você não responde pelas vagas da ${e.companhia} nesta função. Peça a alteração pela página de solicitações.`
            : 'Você não tem permissão para editar uma das funções enviadas. Use a página de solicitações para pedir a alteração ao gerente.',
        );
      }
    }

    const funcoes = await this.funcoes.find();
    const porId = new Map(funcoes.map((f) => [f.id, f]));
    for (const id of funcoesEnviadas) {
      if (!porId.has(id)) throw new NotFoundException(`Função ${id} não encontrada`);
    }

    const lancamentos = dto.funcoes.flatMap((f) => f.lancamentos);
    const nomeDe = async (id: number) =>
      (await this.militares.findOne({ where: { id } }))?.nomeGuerra ?? 'Um militar';

    // Cada lançamento é um militar OU um texto livre ("A Cargo da 3ª Cia").
    for (const l of lancamentos) {
      const temTexto = !!l.textoLivre?.trim();
      if (!l.militarId && !temTexto) {
        throw new BadRequestException('Cada vaga preenchida precisa de um militar ou de um texto.');
      }
      if (l.militarId && temTexto) {
        throw new BadRequestException(
          'Uma vaga não pode ter militar e texto ao mesmo tempo. Escolha um dos dois.',
        );
      }
      if (!l.militarId && !l.postoId) {
        throw new BadRequestException('Vaga com texto livre precisa indicar o posto a que ela pertence.');
      }
    }

    // Quem aparece na tabela não pode aparecer duas vezes no mesmo dia — e
    // quem rendeu aparece também, então entra na mesma conta.
    const queAparecem = lancamentos
      .flatMap((l) => [l.militarId, l.militarRendicaoId])
      .filter((id): id is number => typeof id === 'number');
    const repetido = queAparecem.find((id, i) => queAparecem.indexOf(id) !== i);
    if (repetido !== undefined) {
      throw new BadRequestException(
        `${await nomeDe(repetido)} aparece duas vezes no mesmo dia. Ninguém tira dois serviços no mesmo dia.`,
      );
    }
    // ...e ninguém pode ter duas folgas zeradas no mesmo dia. Isso ainda
    // permite a troca de posto entre dois militares no mesmo dia.
    const titulares = lancamentos.flatMap((l) => donosDaFolga(l));
    const titularRepetido = titulares.find((id, i) => titulares.indexOf(id) !== i);
    if (titularRepetido !== undefined) {
      throw new BadRequestException(
        `${await nomeDe(titularRepetido)} ficaria com dois serviços contados no mesmo dia.`,
      );
    }
    // Render a si mesmo não é rendição.
    const autoRendicao = lancamentos.find(
      (l) => l.militarRendicaoId && l.militarRendicaoId === l.militarId,
    );
    if (autoRendicao) {
      throw new BadRequestException(
        `${await nomeDe(autoRendicao.militarId!)} não pode render o próprio serviço.`,
      );
    }


    const militares = await this.militares.find({ relations: { posto: true } });
    const militarPorId = new Map(militares.map((m) => [m.id, m]));
    const calendario = await this.dias.calendario(data, data);
    const diasTipo = calendario[0].excecao ? { [data]: calendario[0].tipo } : {};

    for (const l of lancamentos) {
      if (l.militarId && !militarPorId.has(l.militarId)) {
        throw new NotFoundException(`Militar ${l.militarId} não encontrado`);
      }
      if (l.militarFolgaId && !militarPorId.has(l.militarFolgaId)) {
        throw new NotFoundException(`Titular da troca (militar ${l.militarFolgaId}) não encontrado`);
      }
    }

    // Militar, e não só vaga: de cabo para cima quem altera é o gerente, e o
    // sargenteante responde pelos soldados da companhia dele.
    //
    // A conferência é sobre **o que muda**: quem entra e quem sai do bloco. Um
    // militar que continua onde está não precisa estar no escopo de quem salva
    // — senão uma troca de outra companhia dentro da vaga dele trancaria o
    // bloco inteiro, inclusive para mexer numa vaga vizinha.
    if (usuario.papel !== 'ADMIN') {
      const doBloco = (await this.escalacoes.find({ where: { data } })).filter((e) =>
        chavesEditadas.has(`${e.funcaoId}:${(e.companhia ?? '').toLowerCase()}`),
      );
      const antes = new Set(doBloco.flatMap((e) => ocupadosPor(e)));
      const depois = new Set(lancamentos.flatMap((l) => ocupadosPor(l)));
      const mudaram = [
        ...[...depois].filter((id) => !antes.has(id)),
        ...[...antes].filter((id) => !depois.has(id)),
      ];
      for (const id of mudaram) {
        const m = militarPorId.get(id);
        if (m && !podeGerenciarMilitar(usuario, m)) {
          throw new ForbiddenException(
            `${m.posto?.abreviacao ?? ''} ${m.nomeGuerra} não está entre os militares que você ` +
              'pode escalar ou retirar: confira a companhia e a graduação dele — de cabo para ' +
              'cima, quem altera é o gerente da escala. Use a aba de solicitações.',
          );
        }
      }
    }

    // Conflito com uma função que o usuário não está editando agora.
    //
    // Conta os três papéis dos dois lados — quem aparece, o titular da folga
    // numa troca e quem rendeu. A unique do banco é (data, militarId) e não
    // alcança quem entra só como rendição: sem isto, o mesmo militar renderia
    // um serviço e tiraria outro no mesmo dia.
    const envolvidos = new Set([
      ...lancamentos.flatMap((l) => ocupadosPor(l)),
      ...titulares,
    ]);
    const foraDoEscopo = await this.escalacoes.find({ where: { data } });
    const conflito = foraDoEscopo.find((e) => {
      if (chavesEditadas.has(`${e.funcaoId}:${(e.companhia ?? '').toLowerCase()}`)) return false;
      return ocupadosPor(e).some((id) => envolvidos.has(id));
    });
    if (conflito) {
      const quem = ocupadosPor(conflito).find((id) => envolvidos.has(id));
      const nome = quem ? militarPorId.get(quem)?.nomeGuerra : null;
      throw new BadRequestException(
        `${nome ?? 'Um militar'} já está escalado em "${porId.get(conflito.funcaoId)?.nome}" neste dia.`,
      );
    }

    await this.ds.transaction(async (m) => {
      // Todos os apagamentos ANTES de qualquer inserção. Intercalar os dois
      // quebra quando o brigada move um militar de uma função para outra no
      // mesmo dia: a inserção na função nova aconteceria antes de a linha
      // antiga sair, e a unique (data, militarId) recusaria com erro de banco.
      for (const grupo of dto.funcoes) {
        const companhia = (grupo.companhia ?? '').trim();
        // Apaga só o que pertence a este escopo, não a função inteira.
        await m.delete(Escalacao, { data, funcaoId: grupo.funcaoId, companhia });
      }

      for (const grupo of dto.funcoes) {
        const companhia = (grupo.companhia ?? '').trim();
        const funcao = porId.get(grupo.funcaoId)!;
        const tipo = tipoEscalaDaFuncao(
          {
            id: funcao.id,
            nome: funcao.nome,
            sistema: funcao.sistema,
            ordem: funcao.ordem,
            exigeHabilitacao: funcao.exigeHabilitacao,
            preferenciaAntiguidade: funcao.preferenciaAntiguidade,
            intervaloMinimo: funcao.intervaloMinimo,
            contaFolga: funcao.contaFolga,
          },
          data,
          diasTipo,
        );
        if (!grupo.lancamentos.length) continue;
        await m.insert(
          Escalacao,
          grupo.lancamentos.map((l) => {
            const militar = l.militarId ? militarPorId.get(l.militarId)! : null;
            // Troca consigo mesmo não é troca: grava como serviço comum.
            const titular =
              l.militarFolgaId && l.militarFolgaId !== l.militarId ? l.militarFolgaId : null;
            const texto = l.textoLivre?.trim() || null;
            // Função fora do sistema de folga não zera nada, mesmo que o
            // formulário mande o contrário.
            const zera = funcao.contaFolga ? (l.zeraFolga ?? true) : false;
            return {
              data,
              funcaoId: grupo.funcaoId,
              militarId: l.militarId ?? null,
              companhia,
              textoLivre: militar ? null : texto,
              // Texto livre não tem folga a zerar nem troca a registrar.
              militarFolgaId: militar ? titular : null,
              // Rendição só existe sobre um militar: vaga de texto livre não
              // tem quem render.
              militarRendicaoId: militar ? (l.militarRendicaoId ?? null) : null,
              folgaRendicao: militar && l.militarRendicaoId ? (l.folgaRendicao ?? 'TITULAR') : null,
              postoId: l.postoId ?? militar!.postoId,
              // Na escala do militar, quando ele tem a sua: é a conta de folga
              // dele que este serviço zera. Sem militar (texto livre), o tipo
              // do serviço basta.
              tipoEscala: militar
                ? tipoEscalaDoMilitar(militar, tipo, data, diasTipo)
                : tipo,
              zeraFolga: militar ? zera : false,
              origem: 'MANUAL' as const,
              travado: true,
              observacao: '',
            };
          }),
        );
      }
    });

    return this.dia(data, usuario);
  }

  /** Destrava o dia para que a próxima geração automática possa refazê-lo. */
  async destravarDia(data: string, usuario: UsuarioAtual) {
    if (usuario.papel !== 'ADMIN') throw new ForbiddenException('Apenas o gerente pode destravar um dia');
    if (!isYmd(data)) throw new BadRequestException('Data inválida');
    await this.escalacoes.update({ data }, { travado: false, origem: 'AUTO' });
    return this.dia(data, usuario);
  }

  /** Remove um serviço. A folga volta a contar da data anterior (requisito 22). */
  async removerEscalacao(id: number, usuario: UsuarioAtual) {
    const e = await this.escalacoes.findOne({ where: { id } });
    if (!e) throw new NotFoundException('Escalação não encontrada');

    // Era uma cópia à mão da regra de escopo, e conferia só a função: quem
    // tivesse a função liberada apagava o serviço de qualquer militar, de
    // qualquer companhia e de qualquer graduação. Agora é a regra única, nas
    // duas pontas — a vaga e quem está nela.
    if (!podeEditarVaga(usuario, e.funcaoId, e.companhia ?? '')) {
      throw new ForbiddenException(
        'Este serviço não está entre os que você pode editar. Peça a alteração pela página de solicitações.',
      );
    }
    for (const militarId of ocupadosPor(e)) {
      const m = await this.militares.findOne({
        where: { id: militarId },
        relations: { posto: true },
      });
      if (m && !podeGerenciarMilitar(usuario, m)) {
        throw new ForbiddenException(
          `${m.posto?.abreviacao ?? ''} ${m.nomeGuerra} não está entre os militares que você ` +
            'pode retirar do serviço: confira a companhia e a graduação dele — de cabo para ' +
            'cima, quem altera é o gerente da escala.',
        );
      }
    }

    await this.escalacoes.delete(id);
    return { ok: true };
  }

  /**
   * Monta o Boletim Interno do dia a partir da escala de trabalho — é o que o
   * brigada copia para o BI. A versão pública usa o retrato publicado.
   */
  async boletim(data: string) {
    if (!isYmd(data)) throw new BadRequestException('Data inválida (use AAAA-MM-DD)');
    const [funcoes, escalacoes] = await Promise.all([
      this.funcoes.find({ where: { ativo: true } }),
      this.escalacoes.find({
        where: { data },
        relations: {
          militar: { posto: true },
          posto: true,
          militarQueRendeu: { posto: true },
        },
      }),
    ]);
    return montarBoletim(data, paraFuncoesBI(funcoes), paraEscaladosBI(escalacoes));
  }

  /**
   * Confere a escala que está gravada hoje, sem gerar nada. Pega o caso mais
   * comum na prática: o brigada lança uma dispensa, cadastra uma vaga nova ou
   * desativa um militar depois de gerar, e esquece de gerar de novo.
   */
  async problemas(inicioPedido?: string, fimPedido?: string) {
    const inicio = inicioPedido ?? hojeYmd();
    const horizonte = await this.config.numero('horizonteDias', 30);
    const fim = fimPedido ?? addDays(hojeYmd(), horizonte);
    if (!isYmd(inicio) || !isYmd(fim) || diffDays(inicio, fim) < 0) {
      throw new BadRequestException('Período inválido');
    }

    const [
      escalacoes,
      funcoes,
      vagas,
      dispensas,
      excecoes,
      intervaloMinimo,
      alteracoes,
      excecoesDeVaga,
    ] = await Promise.all([
      this.escalacoes.find({
        where: { data: Between(inicio, fim) },
        relations: { militar: { posto: true }, posto: true, funcao: true },
        order: { data: 'ASC' },
      }),
      this.funcoes.find({
        where: { ativo: true },
        order: { ordem: 'ASC' },
        relations: { dias: true, periodos: true },
      }),
      this.vagas.find(),
      this.dispensas.find({ relations: { militar: true } }),
      this.dias.mapaDeExcecoes(inicio, fim),
      this.config.numero('intervaloMinimo', 2),
      this.alteracoes.find({
        where: [
          { dataInicio: LessThanOrEqual(fim), dataFim: MoreThanOrEqual(inicio) },
          { dataInicio: LessThanOrEqual(fim), dataFim: IsNull() },
        ],
      }),
      this.excecoesVaga.find({ where: { data: Between(inicio, fim) } }),
    ]);
    const excecoesDeCota = indexarExcecoesVaga(excecoesDeVaga);

    const emDispensa: { data: string; funcao: string; militar: string; periodo: string }[] = [];
    const inativos: { data: string; funcao: string; militar: string }[] = [];
    const vagasEmAberto: {
      data: string;
      funcao: string;
      posto: string;
      companhia: string;
      faltando: number;
    }[] = [];
    const intervalosCurtos: { militar: string; de: string; para: string; dias: number }[] = [];
    /**
     * Lançado à mão num dia em que uma alteração excepcional o impede. A
     * geração respeita a restrição, mas o que o brigada travou à mão fica —
     * então o certo é mostrar, não apagar em silêncio.
     */
    const impedidos: { data: string; funcao: string; militar: string; motivo: string }[] = [];
    /**
     * Antiguidade invertida entre duas funções — o moderno mandando no antigo.
     *
     * A geração não produz isto; aparece de lançamento à mão ou de troca de
     * serviço. Troca é decisão de quem trocou, então aqui é aviso, não erro: a
     * linha diz quem está onde para o brigada decidir se desfaz.
     */
    const antiguidadeInvertida: {
      data: string;
      funcao: string;
      militar: string;
      funcaoSubordinada: string;
      militarSubordinado: string;
      troca: boolean;
    }[] = [];

    for (const e of escalacoes) {
      if (!e.militarId) continue;
      // Inclui o dia da apresentação: quem volta de dispensa com apresentação
      // ainda não entra em escala no dia em que se apresenta.
      const d = dispensas.find(
        (x) =>
          x.militarId === e.militarId &&
          inicioDaIndisponibilidade(x) <= e.data &&
          e.data <= fimDaIndisponibilidade(x, excecoes),
      );
      if (d) {
        emDispensa.push({
          data: e.data,
          funcao: e.funcao?.nome ?? '',
          militar: `${e.militar?.posto?.abreviacao ?? ''} ${e.militar?.nomeGuerra ?? ''}`.trim(),
          periodo:
            `${d.dataInicio} a ${d.dataFim}` +
            (d.aguardaApresentacao
              ? ` (apresenta em ${fimDaIndisponibilidade(d, excecoes)}, volta no dia seguinte)`
              : '') +
            (d.motivo ? ` — ${d.motivo}` : ''),
        });
      }
      // Militar removido da escala não contamina o que já passou: o serviço que
      // ele tirou antes de sair é histórico, e é dele que a folga dos outros
      // depende. O aviso é só para serviço marcado **a partir** do dia da
      // saída — era o falso alarme que aparecia ao remover alguém com data
      // futura, apontando os serviços legítimos dos dias anteriores.
      const saiuEm = e.militar?.dataSaida ?? null;
      if (e.militar && !e.militar.ativo && (!saiuEm || e.data >= saiuEm)) {
        inativos.push({
          data: e.data,
          funcao: e.funcao?.nome ?? '',
          militar: `${e.militar.posto?.abreviacao ?? ''} ${e.militar.nomeGuerra}`.trim(),
        });
      }
    }

    // Vagas previstas contra o que está lançado, dia a dia.
    const foraDaFolga = new Set(funcoes.filter((f) => !f.contaFolga).map((f) => f.id));
    for (const data of intervaloDatas(inicio, fim)) {
      const doDia = escalacoes.filter((e) => e.data === data);
      for (const funcao of funcoes) {
        if (!funcao.contaFolga) continue; // preenchida à mão, não é cobrança
        // Só é cobrado nos dias em que de fato ocorre: serviço eventual fora
        // dos dias marcados, ou suspenso por período, não é falta de ninguém.
        if (
          !ocorreNoDia(
            {
              id: funcao.id,
              nome: funcao.nome,
              sistema: funcao.sistema,
              ordem: funcao.ordem,
              exigeHabilitacao: funcao.exigeHabilitacao,
              preferenciaAntiguidade: funcao.preferenciaAntiguidade,
              diasMarcados: funcao.somenteDiasMarcados
                ? (funcao.dias ?? []).map((d) => d.data)
                : null,
              periodos: (funcao.periodos ?? []).map((p) => ({
                tipo: p.tipo,
                dataInicio: p.dataInicio,
                dataFim: p.dataFim,
              })),
            },
            data,
          )
        ) {
          continue;
        }
        const tipo = tipoEscalaDaFuncao(
          {
            id: funcao.id,
            nome: funcao.nome,
            sistema: funcao.sistema,
            ordem: funcao.ordem,
            exigeHabilitacao: funcao.exigeHabilitacao,
            preferenciaAntiguidade: funcao.preferenciaAntiguidade,
            intervaloMinimo: funcao.intervaloMinimo,
            contaFolga: funcao.contaFolga,
          },
          data,
          excecoes,
        );
        for (const v of vagas.filter((x) => x.funcaoId === funcao.id)) {
          const previsto = cotaDaVaga(paraCota(v), tipo, data, excecoesDeCota);
          if (previsto <= 0) continue;
          const daVaga = v.companhia ?? '';
          const postosDaVaga = (v.postos ?? []).map((p) => p.id);
          // Quem tem permissão conta como se o posto dele estivesse na vaga:
          // senão o Sd que cobre o Cabo de Dia apareceria como vaga em aberto.
          const temAutorizacao = (militarId: number | null, postoId: number) =>
            alteracoes.some(
              (a) =>
                a.tipo === 'PERMITE' &&
                (a.militarId === militarId || a.postoId === postoId) &&
                (a.funcaoId == null || a.funcaoId === funcao.id) &&
                a.dataInicio <= data &&
                (!a.dataFim || data <= a.dataFim),
            );
          const lancado = doDia.filter(
            (e) =>
              e.funcaoId === funcao.id &&
              (postosDaVaga.includes(e.postoId) || temAutorizacao(e.militarId, e.postoId)) &&
              mesmaCompanhia(e.companhia, daVaga),
          ).length;
          if (lancado < previsto) {
            vagasEmAberto.push({
              data,
              funcao: funcao.nome,
              posto: (v.postos ?? []).map((p) => p.abreviacao).join(' / ') || '—',
              companhia: daVaga,
              faltando: previsto - lancado,
            });
          }
        }
      }
    }

    // Quem foi lançado à mão onde uma alteração excepcional não permite.
    for (const e of escalacoes) {
      if (!e.militarId) continue;
      const tipo = e.tipoEscala;
      const proibicao = alteracoes.find(
        (a) =>
          a.tipo === 'PROIBE' &&
          (a.militarId === e.militarId || a.postoId === e.postoId) &&
          (a.funcaoId == null || a.funcaoId === e.funcaoId) &&
          (!a.escalas?.length || a.escalas.includes(tipo)) &&
          (!a.diasSemana?.length || a.diasSemana.includes(diaDaSemana(e.data))) &&
          a.dataInicio <= e.data &&
          (!a.dataFim || e.data <= a.dataFim),
      );
      if (!proibicao) continue;
      impedidos.push({
        data: e.data,
        funcao: e.funcao?.nome ?? '',
        militar: `${e.militar?.posto?.abreviacao ?? ''} ${e.militar?.nomeGuerra ?? ''}`.trim(),
        motivo:
          proibicao.motivo ||
          `alteração de ${proibicao.dataInicio} a ${proibicao.dataFim ?? 'sem prazo'}`,
      });
    }

    // Intervalo entre serviços, por quem gasta a folga — inclusive quem rendeu.
    const porMilitar = new Map<number, { data: string; nome: string }[]>();
    const nomePorMilitarId = new Map(
      (await this.militares.find({ relations: { posto: true } })).map((m) => [
        m.id,
        `${m.posto?.abreviacao ?? ''} ${m.nomeGuerra}`.trim(),
      ]),
    );
    for (const e of escalacoes) {
      if (foraDaFolga.has(e.funcaoId)) continue;
      for (const dono of donosDaFolga(e)) {
        const lista = porMilitar.get(dono) ?? [];
        lista.push({ data: e.data, nome: nomePorMilitarId.get(dono) ?? '' });
        porMilitar.set(dono, lista);
      }
    }
    for (const lista of porMilitar.values()) {
      lista.sort((a, b) => a.data.localeCompare(b.data));
      for (let i = 1; i < lista.length; i++) {
        const dias = diffDays(lista[i - 1].data, lista[i].data);
        if (dias <= intervaloMinimo) {
          intervalosCurtos.push({
            militar: lista[i].nome,
            de: lista[i - 1].data,
            para: lista[i].data,
            dias,
          });
        }
      }
    }

    // Antiguidade entre funções, pelos pares que o brigada configurou.
    const pares = funcoes.filter((f) => f.maisAntigoQueFuncaoId);
    if (pares.length) {
      const ordemDoPosto = new Map(
        (await this.postos.find()).map((p) => [p.id, p.ordem]),
      );
      // Mais antigo = posto mais alto e, dentro dele, menor ordem de antiguidade.
      const chave = (e: Escalacao) => [
        ordemDoPosto.get(e.militar?.postoId ?? 0) ?? 999,
        e.militar?.ordemAntiguidade ?? 9999,
      ];
      const nomeDe = (e: Escalacao) =>
        `${e.militar?.posto?.abreviacao ?? ''} ${e.militar?.nomeGuerra ?? ''}`.trim();
      for (const f of pares) {
        for (const data of new Set(escalacoes.map((e) => e.data))) {
          const daFuncao = escalacoes.filter(
            (e) => e.data === data && e.funcaoId === f.id && e.militarId,
          );
          const daOutra = escalacoes.filter(
            (e) => e.data === data && e.funcaoId === f.maisAntigoQueFuncaoId && e.militarId,
          );
          for (const chefe of daFuncao) {
            for (const subordinado of daOutra) {
              const [pc, ac] = chave(chefe);
              const [ps, as_] = chave(subordinado);
              if (ps > pc || (ps === pc && as_ >= ac)) continue;
              antiguidadeInvertida.push({
                data,
                funcao: chefe.funcao?.nome ?? f.nome,
                militar: nomeDe(chefe),
                funcaoSubordinada: subordinado.funcao?.nome ?? '',
                militarSubordinado: nomeDe(subordinado),
                // Numa troca a inversão pode ser deliberada.
                troca: !!(chefe.militarFolgaId || subordinado.militarFolgaId),
              });
            }
          }
        }
      }
    }

    const total =
      emDispensa.length +
      inativos.length +
      vagasEmAberto.length +
      intervalosCurtos.length +
      antiguidadeInvertida.length;
    return {
      inicio,
      fim,
      total,
      emDispensa,
      inativos,
      impedidos,
      vagasEmAberto,
      intervalosCurtos,
      antiguidadeInvertida,
    };
  }

}


/** Converte as funções do banco para o que o montador do boletim espera. */
export function paraFuncoesBI(funcoes: Funcao[]): FuncaoBI[] {
  return funcoes.map((f) => ({
    id: f.id,
    nome: f.nome,
    rotuloBI: f.rotuloBI,
    secaoBI: f.secaoBI,
    mostrarVazioBI: f.mostrarVazioBI,
    ordemBI: f.ordemBI,
    ordem: f.ordem,
  }));
}

/** Idem para os lançamentos do dia. Numa troca sai quem de fato tira o serviço. */
export function paraEscaladosBI(
  escalacoes: { funcaoId: number; postoId: number; textoLivre: string | null;
    posto?: { abreviacao: string; ordem: number } | null;
    militar?: { nomeGuerra: string; ordemAntiguidade: number } | null }[],
): EscaladoBI[] {
  return escalacoes.map((e) => ({
    funcaoId: e.funcaoId,
    postoId: e.postoId,
    postoAbrev: e.posto?.abreviacao ?? '',
    postoOrdem: e.posto?.ordem ?? 999,
    nomeGuerra: e.militar?.nomeGuerra ?? '',
    textoLivre: e.textoLivre,
    ordemAntiguidade: e.militar?.ordemAntiguidade ?? 999,
  }));
}
