import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, IsNull, MoreThanOrEqual, Repository } from 'typeorm';
import {
  addDays,
  addMeses,
  diaDaSemana,
  diffDays,
  hojeYmd,
  isYmd,
  mesDe,
  primeiroDiaDoMes,
  semanasDoMes,
  ultimoDiaDoMes,
} from '../common/date-utils';
import { TIPOS_ESCALA, TipoEscala } from '../common/enums';
import { ConfigService } from '../crud/configuracao';
import { DiasService } from '../crud/dias';
import { EscalacaoPublicada, Funcao, Militar } from '../entities';
import { montarBoletim } from './boletim';
import { paraEscaladosBI, paraFuncoesBI } from './escala.service';
import { diasDeFolgaNaEscala, tipoDoDia } from './planejador';

/** AAAA-MM com mês de verdade: `2026-13` passava e virava data inválida. */
const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Janela que a tropa pode consultar, conforme o parâmetro do brigada. */
export interface JanelaPublica {
  politica: string;
  /** Primeiro e último dia consultáveis; vazio = sem limite daquele lado. */
  de: string;
  ate: string;
  mesesPermitidos: string[];
}

@Injectable()
export class PublicoService {
  constructor(
    @InjectRepository(EscalacaoPublicada) private readonly publicadas: Repository<EscalacaoPublicada>,
    @InjectRepository(Funcao) private readonly funcoes: Repository<Funcao>,
    @InjectRepository(Militar) private readonly militares: Repository<Militar>,
    private readonly dias: DiasService,
    private readonly config: ConfigService,
  ) {}

  /**
   * O que a tropa pode consultar. Por padrão são três meses — o anterior, o
   * atual e o próximo —, mas o brigada pode apertar para o mês corrente, a
   * semana corrente ou um período específico.
   */
  async janela(): Promise<JanelaPublica> {
    const cfg = await this.config.todas();
    const hoje = hojeYmd();
    const atual = mesDe(hoje);
    const politica = cfg.visibilidadePublica || 'TRES_MESES';

    if (politica === 'SEMANA_ATUAL') {
      const de = addDays(hoje, -diaDaSemana(hoje));
      const ate = addDays(de, 6);
      return { politica, de, ate, mesesPermitidos: [...new Set([mesDe(de), mesDe(ate)])] };
    }
    if (politica === 'MES_ATUAL') {
      return {
        politica,
        de: primeiroDiaDoMes(atual),
        ate: ultimoDiaDoMes(atual),
        mesesPermitidos: [atual],
      };
    }
    if (politica === 'PERIODO') {
      const de = cfg.visibilidadeInicio || '';
      const ate = cfg.visibilidadeFim || '';
      const meses: string[] = [];
      if (de && ate) {
        for (let m = mesDe(de); m <= mesDe(ate); m = addMeses(m, 1)) meses.push(m);
      }
      return { politica, de, ate, mesesPermitidos: meses.length ? meses : [atual] };
    }
    return {
      politica: 'TRES_MESES',
      de: '',
      ate: '',
      mesesPermitidos: [addMeses(atual, -1), atual, addMeses(atual, 1)],
    };
  }

  private async validarMes(mes: string): Promise<string> {
    if (!RE_MES.test(mes)) throw new BadRequestException('Mês inválido (use AAAA-MM)');
    const janela = await this.janela();
    if (!janela.mesesPermitidos.includes(mes)) {
      throw new BadRequestException(
        `A escala pública mostra apenas: ${janela.mesesPermitidos.join(', ')}`,
      );
    }
    return mes;
  }

  async mesesDisponiveis() {
    const janela = await this.janela();
    const atual = mesDe(hojeYmd());
    return {
      anterior: janela.mesesPermitidos[0],
      atual: janela.mesesPermitidos.includes(atual) ? atual : janela.mesesPermitidos[0],
      proximo: janela.mesesPermitidos[janela.mesesPermitidos.length - 1],
      permitidos: janela.mesesPermitidos,
      politica: janela.politica,
      de: janela.de,
      ate: janela.ate,
    };
  }

  async cabecalho() {
    const cfg = await this.config.todas();
    return { titulo: cfg.titulo, publicadoEm: cfg.publicadoEm || null, hoje: hojeYmd() };
  }

  /**
   * A Previsão de Escala da semana, no formato do documento que o sargenteante
   * assina: uma linha por serviço, sete colunas de dia, o efetivo previsto e o
   * bloco de assinatura.
   *
   * A semana da previsão não é a da tela: ela começa no dia configurado
   * (quinta-feira, por exemplo) e vai até a véspera do mesmo dia na semana
   * seguinte.
   */
  async previsaoSemanal(inicioPedido?: string) {
    const cfg = await this.config.todas();
    const diaInicial = Number(cfg.previsaoDiaInicial ?? 4) % 7;
    const inicio = inicioPedido ? inicioPedido : this.inicioDaPrevisao(hojeYmd(), diaInicial);
    // Regex sozinha aceitaria 2026-13-40; isYmd confere o calendário.
    if (!isYmd(inicio)) {
      throw new BadRequestException('Data inválida (use AAAA-MM-DD)');
    }
    const fim = addDays(inicio, 6);

    const [linhas, funcoes, excecoes, feriados] = await Promise.all([
      this.publicadas.find({
        where: { data: Between(inicio, fim) },
        relations: { militar: true, posto: true, funcao: true },
      }),
      this.funcoes.find({ where: { ativo: true, naPrevisao: true }, relations: { vagas: true } }),
      this.dias.mapaDeExcecoes(inicio, fim),
      this.dias.feriadosDoPeriodo(inicio, fim),
    ]);
    const nomePorId = new Map<number, { nome: string; abrev: string }>(
      (await this.militares.find({ relations: { posto: true } })).map((m) => [
        m.id,
        { nome: m.nomeGuerra, abrev: m.posto?.abreviacao ?? '' },
      ]),
    );

    const dias: string[] = [];
    for (let i = 0; i < 7; i++) dias.push(addDays(inicio, i));

    const ordenadas = [...funcoes].sort(
      (a, b) => (a.ordemPrevisao || a.ordem) - (b.ordemPrevisao || b.ordem) || a.id - b.id,
    );

    const servicos = ordenadas.map((f) => ({
      funcaoId: f.id,
      rotulo: f.rotuloPrevisao || f.nome,
      /** Quantos entram por dia; é a coluna EFETIVO do documento. */
      efetivo: this.efetivoDaFuncao(f),
      celulas: dias.map((data) => {
        const doDia = linhas.filter((l) => l.data === data && l.funcaoId === f.id);
        return doDia.map((l) => {
          if (!l.militarId) return { texto: l.textoLivre ?? '', titular: '', substituto: '' };
          const quemTira = `${l.posto?.abreviacao ?? ''} ${l.militar?.nomeGuerra ?? ''}`.trim();
          const dono = l.militarFolgaId ? nomePorId.get(l.militarFolgaId) : null;
          // No documento, quem sai em cima é o titular da folga e quem está
          // entre parênteses é quem de fato tira o serviço.
          return dono
            ? { texto: '', titular: `${dono.abrev} ${dono.nome}`.trim(), substituto: quemTira }
            : { texto: '', titular: quemTira, substituto: '' };
        });
      }),
    }));

    return {
      inicio,
      fim,
      numero: this.numeroDaPrevisao(inicio, cfg),
      cabecalho: [cfg.previsaoLinha1, cfg.previsaoLinha2, cfg.previsaoLinha3, cfg.previsaoLinha4]
        .map((l) => (l ?? '').trim())
        .filter(Boolean),
      observacao: cfg.previsaoObs ?? '',
      brigadaNome: cfg.brigadaNome ?? '',
      brigadaFuncao: cfg.brigadaFuncao ?? '',
      publicadoEm: cfg.publicadoEm || null,
      dias: dias.map((data) => ({
        data,
        diaSemana: diaDaSemana(data),
        tipo: tipoDoDia(data, excecoes),
        feriado: feriados.get(data) ?? null,
      })),
      servicos,
    };
  }

  /** A data em que começa a previsão que contém `data`. */
  private inicioDaPrevisao(data: string, diaInicial: number): string {
    const recuo = (diaDaSemana(data) - diaInicial + 7) % 7;
    return addDays(data, -recuo);
  }

  /**
   * Numeração do documento, que **recomeça em 1 a cada ano**: a previsão cuja
   * quinta-feira já cai no ano novo é a nº 1 daquele ano.
   *
   * A contagem natural é a de semanas desde a primeira previsão do ano. O
   * número informado em Parâmetros serve de correção e vale só dentro do
   * próprio ano dele — por isso a virada zera de qualquer forma, sem ninguém
   * ter de voltar aqui em janeiro.
   */
  private numeroDaPrevisao(inicio: string, cfg: Record<string, string>): number {
    const diaInicial = Number(cfg.previsaoDiaInicial ?? 4) % 7;
    const ano = Number(inicio.slice(0, 4));
    const primeira = this.primeiraPrevisaoDoAno(ano, diaInicial);
    const natural = Math.round(diffDays(primeira, inicio) / 7) + 1;

    const base = Number(cfg.previsaoNumero);
    const semana = cfg.previsaoNumeroSemana ?? '';
    if (base > 0 && isYmd(semana) && Number(semana.slice(0, 4)) === ano) {
      const naquela = Math.round(diffDays(primeira, semana) / 7) + 1;
      const corrigido = natural + (base - naquela);
      if (corrigido > 0) return corrigido;
    }
    return natural;
  }

  /** Primeiro dia do ano que cai no dia da semana em que a previsão começa. */
  private primeiraPrevisaoDoAno(ano: number, diaInicial: number): string {
    const jan1 = `${ano}-01-01`;
    return addDays(jan1, (diaInicial - diaDaSemana(jan1) + 7) % 7);
  }

  /**
   * Coluna EFETIVO do documento: **o maior previsto da semana**.
   *
   * O documento tem uma linha por serviço e um número só, mas a cota pode
   * mudar de um dia para o outro — por tipo de dia ou por dia da semana. O
   * maior é o que faz sentido num efetivo previsto: é o que o serviço chega a
   * pedir. Somar ou tirar média daria um número que nenhum dia tem.
   */
  private efetivoDaFuncao(f: Funcao): number {
    const vagas = f.vagas ?? [];
    let maior = 0;
    for (let dia = 0; dia < 7; dia++) {
      const doDia = vagas.reduce((t, v) => {
        if (v.diasSemana?.length) return t + (v.diasSemana.includes(dia) ? (v.qtd ?? 0) : 0);
        // Sem dias declarados, a linha vale todo dia: conta a maior das duas.
        return t + Math.max(v.qtdPreta, v.qtdVermelha, v.qtdCorrida);
      }, 0);
      if (doDia > maior) maior = doDia;
    }
    return maior;
  }

  /**
   * A escala do mês organizada em semanas de domingo a sábado, pronta para a
   * tabela da tela pública. Dias de escala vermelha vêm marcados (requisito 16).
   */
  async escalaDoMes(mesPedido: string) {
    const mes = await this.validarMes(mesPedido);
    const janela = await this.janela();
    const semanas = semanasDoMes(mes);
    const inicio = semanas[0].dias[0];
    const fim = semanas[semanas.length - 1].dias[6];

    const [linhas, funcoes, excecoes, manuais, feriados, cfg] = await Promise.all([
      this.publicadas.find({
        where: { data: Between(inicio, fim) },
        relations: { militar: true, posto: true, funcao: true },
      }),
      this.funcoes.find({ where: { ativo: true }, order: { ordem: 'ASC' } }),
      this.dias.mapaDeExcecoes(inicio, fim),
      this.dias.excecoesManuais(inicio, fim),
      this.dias.feriadosDoPeriodo(inicio, fim),
      this.config.todas(),
    ]);

    // Nomes dos titulares de troca e de quem rendeu, para rotular a célula.
    const nomePorId = new Map<number, string>(
      (await this.militares.find({ select: { id: true, nomeGuerra: true } })).map((m) => [
        m.id,
        m.nomeGuerra,
      ]),
    );

    const porDia = new Map<string, typeof linhas>();
    for (const l of linhas) {
      const lista = porDia.get(l.data);
      if (lista) lista.push(l);
      else porDia.set(l.data, [l]);
    }

    const primeiro = primeiroDiaDoMes(mes);
    const ultimo = ultimoDiaDoMes(mes);

    // Dia fora da janela aparece na grade, mas sem nomes: o recorte do brigada
    // vale também quando a semana atravessa o limite.
    const visivel = (data: string) =>
      (!janela.de || data >= janela.de) && (!janela.ate || data <= janela.ate);

    const montarDia = (data: string) => {
      const doDia = visivel(data) ? (porDia.get(data) ?? []) : [];
      return {
        data,
        diaSemana: diaDaSemana(data),
        tipo: tipoDoDia(data, excecoes),
        // "Alterado" é só o que o brigada mexeu; feriado tem nome próprio.
        excecao: manuais.has(data),
        feriado: feriados.get(data) ?? null,
        doMes: data >= primeiro && data <= ultimo,
        hoje: data === hojeYmd(),
        visivel: visivel(data),
        funcoes: funcoes.map((f) => ({
          funcaoId: f.id,
          militares: doDia
            .filter((l) => l.funcaoId === f.id)
            .map((l) => ({
              militarId: l.militarId,
              // Vaga sem militar nomeado mostra o texto posto pelo brigada.
              nomeGuerra: l.militar?.nomeGuerra ?? l.textoLivre ?? '',
              textoLivre: l.textoLivre,
              postoAbrev: l.militar ? (l.posto?.abreviacao ?? '') : '',
              postoId: l.postoId,
              // Troca de serviço: quem aparece é o substituto; o nome do
              // titular vai junto para a tabela poder sinalizar a troca.
              trocaCom: l.militarFolgaId ? (nomePorId.get(l.militarFolgaId) ?? null) : null,
              /** Rendição: quem assumiu o serviço no meio do dia. */
              rendidoPor: l.militarRendicaoId
                ? (nomePorId.get(l.militarRendicaoId) ?? null)
                : null,
            }))
            .sort((a, b) => a.postoId - b.postoId || a.nomeGuerra.localeCompare(b.nomeGuerra)),
        })),
      };
    };

    return {
      mes,
      titulo: cfg.titulo,
      publicadoEm: cfg.publicadoEm || null,
      hoje: hojeYmd(),
      meses: await this.mesesDisponiveis(),
      janela,
      /** Domingo da semana corrente: é por ela que a tela abre. */
      semanaAtual: addDays(hojeYmd(), -diaDaSemana(hojeYmd())),
      funcoes: funcoes.map((f) => ({ id: f.id, nome: f.nome, sistema: f.sistema })),
      semanas: semanas
        .map((s) => ({ inicio: s.inicio, fim: s.fim, dias: s.dias.map(montarDia) }))
        // Semana inteiramente fora da janela nem é enviada.
        .filter((s) => s.dias.some((d) => d.visivel)),
    };
  }

  /** Boletim do dia a partir do que está publicado para a tropa. */
  async boletim(data: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new BadRequestException('Data inválida');
    const [funcoes, publicadas] = await Promise.all([
      this.funcoes.find({ where: { ativo: true } }),
      this.publicadas.find({
        where: { data },
        relations: { militar: { posto: true }, posto: true },
      }),
    ]);
    return montarBoletim(data, paraFuncoesBI(funcoes), paraEscaladosBI(publicadas));
  }

  /** Lista enxuta para o militar se achar na busca da previsão. */
  async militaresPublicos() {
    const militares = await this.militares.find({
      where: { ativo: true },
      relations: { posto: true },
      order: { posto: { ordem: 'ASC' }, ordemAntiguidade: 'ASC' },
    });
    return militares.map((m) => ({
      id: m.id,
      nomeGuerra: m.nomeGuerra,
      postoAbrev: m.posto?.abreviacao ?? '',
      companhia: m.companhia,
    }));
  }

  /** Requisito 8: quando o militar entra de serviço de novo, e qual a folga dele. */
  async previsao(militarId: number) {
    const militar = await this.militares.findOne({
      where: { id: militarId },
      relations: { posto: true },
    });
    if (!militar) throw new NotFoundException('Militar não encontrado');
    const hoje = hojeYmd();

    const [futuros, todos] = await Promise.all([
      // O que a tropa vê: os dias em que ELE aparece na escala.
      this.publicadas.find({
        where: { militarId, data: MoreThanOrEqual(hoje) },
        relations: { funcao: true },
        order: { data: 'ASC' },
        take: 12,
      }),
      // O que conta folga: inclui os serviços em que ele é o titular de uma
      // troca, mesmo que outro militar tenha ocupado o lugar dele.
      this.publicadas.find({
        where: [{ militarId, militarFolgaId: IsNull() }, { militarFolgaId: militarId }],
        select: { data: true, tipoEscala: true, zeraFolga: true },
      }),
    ]);

    const sementes: Record<TipoEscala, string | null> = {
      PRETA: militar.dataZeroPreta,
      VERMELHA: militar.dataZeroVermelha,
      CORRIDA: militar.dataZeroCorrida,
    };
    // A folga é contada em dias DA ESCALA, que é como a tropa conta e como a
    // planilha de parede contava: sábado não acumula folga preta.
    const maisAntigo = Object.values(sementes)
      .filter((d): d is string => !!d)
      .sort()[0];
    const excecoes = await this.dias.mapaDeExcecoes(maisAntigo ?? hoje, hoje);
    const folgas = {} as Record<TipoEscala, { ultimoZero: string | null; dias: number | null }>;
    for (const tipo of TIPOS_ESCALA) {
      let zero = sementes[tipo];
      for (const s of todos) {
        if (s.tipoEscala !== tipo || !s.zeraFolga || s.data > hoje) continue;
        // Serviço anterior ao marco de recontagem não conta para a folga dele.
        if (militar.folgaDesde && s.data < militar.folgaDesde) continue;
        if (!zero || s.data > zero) zero = s.data;
      }
      folgas[tipo] = {
        ultimoZero: zero,
        dias: zero ? diasDeFolgaNaEscala(zero, hoje, tipo, excecoes) : null,
      };
    }

    return {
      militar: {
        id: militar.id,
        nomeGuerra: militar.nomeGuerra,
        postoAbrev: militar.posto?.abreviacao ?? '',
        companhia: militar.companhia,
        /**
         * Escala dele, quando não segue a do serviço: quem está em corrida tem
         * uma contagem só, e a tela mostra uma só.
         */
        sistemaEscala: militar.sistemaEscala ?? null,
      },
      hoje,
      folgas,
      proximos: futuros.map((s) => ({
        data: s.data,
        funcao: s.funcao?.nome ?? '',
        /** Preenchido quando ele está cobrindo o serviço de outro militar. */
        cobrindo: s.militarFolgaId ? (s.militarFolgaId === militarId ? null : true) : null,
        tipoEscala: s.tipoEscala,
        emDias: diffDays(hoje, s.data),
      })),
    };
  }
}
