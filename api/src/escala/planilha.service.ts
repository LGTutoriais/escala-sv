import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import type { Workbook } from 'exceljs';
import { diffDays, intervaloDatas, isYmd, nomeDoDiaBr } from '../common/date-utils';
import { TipoEscala } from '../common/enums';
import { ConfigService } from '../crud/configuracao';
import { DiasService } from '../crud/dias';
import { UsuarioAtual } from '../auth/usuario-atual';
import { Dispensa, Escalacao, Funcao, FuncaoVaga, VagaExcecao } from '../entities';
import { VisaoGeralService } from './visao-geral.service';
import {
  VagaInfo,
  cotaDaVaga,
  fimDaIndisponibilidade,
  indexarExcecoesVaga,
  ocorreNoDia,
  tipoDoDia,
  tipoEscalaDaFuncao,
} from './planejador';

/** A vaga do banco no formato de `cotaDaVaga`, a regra única de cota. */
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

/** Cores do documento, para não repetir o código hexadecimal em cada célula. */
const COR = {
  cabecalho: 'FF1F3864',
  cabecalhoTexto: 'FFFFFFFF',
  vermelha: 'FFFCE4E4',
  feriado: 'FFFFF2CC',
  faixa: 'FFF2F2F2',
  borda: 'FFBFBFBF',
  // As mesmas da Visualização geral, para quem olha os dois reconhecer.
  servico: 'FF2563EB',
  servicoTexto: 'FFFFFFFF',
  /** O "T" da troca: mesmo azul em tom claro, como na tela. */
  troca: 'FF93C5FD',
  trocaTexto: 'FF10335F',
  dispensa: 'FFFDE047',
  apresentacao: 'FF4ADE80',
  outraFuncao: 'FFE2E8F0',
  diaVermelho: 'FFFECACA',
  naoOcorre: 'FFEDEDED',
};

/**
 * Os blocos que a Visualização geral monta, para as abas por função. Derivados
 * do retorno do serviço: mudou lá, o compilador cobra aqui.
 */
type VisaoMontada = Awaited<ReturnType<VisaoGeralService['montar']>>;
type BlocoDaVisao = VisaoMontada['funcoes'][number];
type MilitarDaVisao = BlocoDaVisao['militares'][number];

/**
 * A escala em `.xlsx`, para o brigada guardar e consultar sem rede.
 *
 * Não é backup do sistema — isso é o `.sql` da aba de backup. É a escala
 * legível: se a rede cair na véspera do fim de semana, o arquivo no pendrive
 * responde quem está de serviço.
 */
@Injectable()
export class PlanilhaService {
  constructor(
    @InjectRepository(Escalacao) private readonly escalacoes: Repository<Escalacao>,
    @InjectRepository(Funcao) private readonly funcoes: Repository<Funcao>,
    @InjectRepository(Dispensa) private readonly dispensas: Repository<Dispensa>,
    @InjectRepository(VagaExcecao) private readonly excecoesVaga: Repository<VagaExcecao>,
    private readonly dias: DiasService,
    private readonly config: ConfigService,
    private readonly visao: VisaoGeralService,
  ) {}

  async gerar(
    inicio: string,
    fim: string,
    usuario: UsuarioAtual,
  ): Promise<{ nome: string; livro: Workbook }> {
    if (!isYmd(inicio) || !isYmd(fim)) {
      throw new BadRequestException('Datas inválidas (use AAAA-MM-DD)');
    }
    if (diffDays(inicio, fim) < 0) {
      throw new BadRequestException('A data final não pode ser antes da inicial');
    }
    if (diffDays(inicio, fim) > 400) {
      throw new BadRequestException('O período não pode passar de 400 dias');
    }

    const [linhas, funcoes, dispensas, excecoes, feriados, cfg, cotas] = await Promise.all([
      this.escalacoes.find({
        where: { data: Between(inicio, fim) },
        relations: { militar: { posto: true }, militarTitular: { posto: true }, posto: true },
        order: { data: 'ASC' },
      }),
      this.funcoes.find({
        where: { ativo: true },
        relations: { vagas: { postos: true }, dias: true, periodos: true },
        order: { ordem: 'ASC' },
      }),
      this.dispensas.find({ relations: { militar: { posto: true } } }),
      this.dias.mapaDeExcecoes(inicio, fim),
      this.dias.feriadosDoPeriodo(inicio, fim),
      this.config.todas(),
      this.excecoesVaga.find({ where: { data: Between(inicio, fim) } }),
    ]);

    // Carregado por require para o import não puxar a biblioteca inteira na
    // subida da API: o arquivo só é gerado quando alguém clica em baixar.
    const ExcelJS = require('exceljs') as typeof import('exceljs');
    const livro = new ExcelJS.Workbook();
    livro.creator = cfg.titulo || 'Escala de Serviço';
    livro.created = new Date();

    const datas = intervaloDatas(inicio, fim);
    this.abaEscala(livro, datas, funcoes, linhas, excecoes, feriados, cfg, indexarExcecoesVaga(cotas));
    // Uma aba por função, no formato da tela de Visualização geral — é a parte
    // que o brigada consulta quando a rede cai, e vem da mesma conta que a
    // tela usa, não de um cálculo paralelo.
    const visao = await this.visao.montar(inicio, fim, usuario);
    for (const bloco of visao.funcoes) this.abaDaFuncao(livro, visao.dias, bloco);
    this.abaRetiradas(livro, dispensas, excecoes, inicio, fim);

    return { nome: `escala-${inicio}-a-${fim}.xlsx`, livro };
  }

  /** Aba principal: um dia por linha, um serviço por coluna. */
  private abaEscala(
    livro: Workbook,
    datas: string[],
    funcoes: Funcao[],
    linhas: Escalacao[],
    excecoes: Record<string, TipoEscala>,
    feriados: Map<string, string>,
    cfg: Record<string, string>,
    cotas: Map<string, number>,
  ) {
    const aba = livro.addWorksheet('Escala', {
      views: [{ state: 'frozen', xSplit: 3, ySplit: 2 }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    // Só as funções que de fato aparecem no período, para não gerar coluna vazia.
    const comGente = new Set(linhas.map((e) => e.funcaoId));
    const colunas = funcoes.filter(
      (f) => comGente.has(f.id) || datas.some((d) => this.previstoNoDia(f, d, excecoes, cotas) > 0),
    );

    aba.mergeCells(1, 1, 1, 3 + colunas.length);
    const titulo = aba.getCell(1, 1);
    titulo.value = `${cfg.titulo || 'Escala de Serviço'} — ${datas[0]} a ${datas[datas.length - 1]}`;
    titulo.font = { bold: true, size: 13 };
    titulo.alignment = { horizontal: 'center' };

    const cab = ['Dia', 'Semana', 'Escala', ...colunas.map((f) => f.nome)];
    const linhaCab = aba.getRow(2);
    linhaCab.values = cab;
    this.estilizarCabecalho(linhaCab, cab.length);

    const porDiaFuncao = new Map<string, Escalacao[]>();
    for (const e of linhas) {
      const chave = `${e.data}:${e.funcaoId}`;
      const lista = porDiaFuncao.get(chave) ?? [];
      lista.push(e);
      porDiaFuncao.set(chave, lista);
    }

    for (const data of datas) {
      const tipo = tipoDoDia(data, excecoes);
      const feriado = feriados.get(data);
      const valores: (string | Date)[] = [
        this.comoData(data),
        nomeDoDiaBr(data),
        tipo === 'VERMELHA' ? (feriado ? `vermelha — ${feriado}` : 'vermelha') : 'preta',
      ];
      for (const f of colunas) {
        valores.push(this.textoDaCelula(porDiaFuncao.get(`${data}:${f.id}`) ?? []));
      }
      const linha = aba.addRow(valores);
      linha.alignment = { vertical: 'top', wrapText: true };
      linha.getCell(1).numFmt = 'dd/mm/yyyy';
      if (tipo === 'VERMELHA') {
        for (let c = 1; c <= cab.length; c++) {
          linha.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COR.vermelha } };
        }
      }
      if (feriado) linha.getCell(3).font = { bold: true };
      this.contornar(linha, cab.length);
    }

    aba.getColumn(1).width = 12;
    aba.getColumn(2).width = 14;
    aba.getColumn(3).width = 22;
    for (let c = 4; c <= cab.length; c++) aba.getColumn(c).width = 26;
    aba.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2, column: cab.length } };
  }

  /** Quem é escalado, com a marca da troca igual à da Previsão. */
  private textoDaCelula(doDia: Escalacao[]): string {
    return doDia
      .map((e) => {
        if (!e.militarId) return e.textoLivre ?? '';
        const quem = `${e.posto?.abreviacao ?? ''} ${e.militar?.nomeGuerra ?? ''}`.trim();
        if (!e.militarFolgaId || !e.militarTitular) return quem;
        const titular =
          `${e.militarTitular.posto?.abreviacao ?? ''} ${e.militarTitular.nomeGuerra}`.trim();
        // Mesma convenção do documento em papel: titular e, entre parênteses,
        // quem de fato tira o serviço.
        return `${titular} (${quem})`;
      })
      .filter(Boolean)
      .join('\n');
  }

  /**
   * Uma função por aba, no formato da Visualização geral: militar na linha, dia
   * na coluna, o número de dias de folga na célula e, onde há serviço, a letra
   * — **X** em quem gasta a folga, **T** em quem foi no lugar de outro (troca)
   * e **R** em quem rendeu. O porquê de cada letra vai no comentário da célula,
   * que é o equivalente do aviso ao passar o mouse na tela.
   *
   * As cores são as da tela. Sem elas o arquivo viraria um campo de números
   * iguais, e o que o brigada procura — quem está de serviço, quem está fora —
   * é justamente o que a cor responde antes da leitura.
   */
  private abaDaFuncao(
    livro: Workbook,
    dias: { data: string; diaSemana: number; tipo: TipoEscala; feriado: string | null }[],
    bloco: BlocoDaVisao,
  ) {
    const aba = livro.addWorksheet(this.nomeDeAba(livro, bloco.nome), {
      views: [{ state: 'frozen', xSplit: 4, ySplit: 3 }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    const colunas = 4 + dias.length;

    aba.mergeCells(1, 1, 1, colunas);
    const titulo = aba.getCell(1, 1);
    titulo.value =
      `${bloco.nome} — ${this.diaMes(dias[0].data)} a ${this.diaMes(dias[dias.length - 1].data)}` +
      (bloco.contaFolga ? '' : ' (fora do sistema de folga)');
    titulo.font = { bold: true, size: 13 };
    titulo.alignment = { horizontal: 'center' };

    // Duas linhas de cabeçalho: o número do dia e, acima, a letra do dia da
    // semana — do jeito que a planilha de parede era lida.
    const linhaSemana = aba.getRow(2);
    linhaSemana.values = ['', '', '', '', ...dias.map((d) => nomeDoDiaBr(d.data).slice(0, 3))];
    const linhaCab = aba.getRow(3);
    linhaCab.values = ['Posto', 'Nome de guerra', 'Companhia', 'Ano', ...dias.map((d) => +d.data.slice(8))];
    this.estilizarCabecalho(linhaSemana, colunas);
    this.estilizarCabecalho(linhaCab, colunas);
    for (let i = 0; i < dias.length; i++) {
      if (dias[i].tipo !== 'VERMELHA') continue;
      for (const linha of [linhaSemana, linhaCab]) {
        linha.getCell(5 + i).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COR.diaVermelho },
        };
        linha.getCell(5 + i).font = { bold: true, color: { argb: COR.cabecalho } };
      }
    }
    for (let i = 0; i < dias.length; i++) {
      const f = dias[i].feriado;
      if (f) linhaSemana.getCell(5 + i).note = f;
    }

    for (const m of bloco.militares) {
      const valores: (string | number)[] = [
        m.postoAbrev,
        m.nomeGuerra,
        m.companhia || '',
        m.svNoAno,
      ];
      for (const c of m.celulas) {
        // As mesmas três letras da tela: X em quem gasta a folga, T em quem foi
        // no lugar de outro e R em quem rendeu. O travessão diz "sem contagem
        // neste dia", que é diferente de célula vazia por dispensa ou por
        // serviço que não ocorre.
        valores.push(this.letraDaCelula(c) ?? (c.folga === null ? '—' : c.folga));
      }
      const linha = aba.addRow(valores);
      linha.alignment = { horizontal: 'center' };
      for (let c = 1; c <= 3; c++) linha.getCell(c).alignment = { horizontal: 'left' };

      for (let i = 0; i < dias.length; i++) {
        const celula = linha.getCell(5 + i);
        const dado = m.celulas[i];
        const dispensa = this.dispensaNoDia(m, dias[i].data);
        const cor = dado?.escalado || dado?.rendeu
          ? COR.servico
          : dado?.cobrindoPara !== undefined
            ? COR.troca
            : dispensa?.apresentacao === dias[i].data
            ? COR.apresentacao
            : dispensa
              ? COR.dispensa
              : dado?.outraFuncao
                ? COR.outraFuncao
                : dado?.naoOcorre
                  ? COR.naoOcorre
                  : dias[i].tipo === 'VERMELHA'
                    ? COR.diaVermelho
                    : null;
        if (cor) celula.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cor } };
        if (dado?.escalado || dado?.rendeu) {
          celula.font = { bold: true, color: { argb: COR.servicoTexto } };
        } else if (dado?.cobrindoPara !== undefined) {
          celula.font = { bold: true, color: { argb: COR.trocaTexto } };
        }
        // O comentário da célula é o que a tela mostra ao passar o mouse.
        const aviso = this.avisoDaCelula(dado);
        if (aviso) celula.note = aviso;
        if (dispensa) {
          celula.value = dispensa.apresentacao === dias[i].data ? 'A' : '';
          // O motivo vira comentário: é o que a tela mostra ao passar o mouse.
          celula.note = dispensa.motivo || 'fora da escala';
        } else if (dado?.outraFuncao) {
          celula.value = '·';
          celula.note = `de serviço em ${dado.outraFuncao}`;
        } else if (dado?.naoOcorre) {
          celula.value = '';
        }
      }
      this.contornar(linha, colunas);
    }

    if (!bloco.militares.length) {
      aba.addRow(['Nenhum militar concorre a este serviço no período.']);
    }

    // Linha de fechamento, igual à da tela: escalados sobre previsto no dia.
    const total = aba.addRow([
      '',
      'escalados / previsto',
      '',
      '',
      ...dias.map((_, i) => {
        const escalados = bloco.militares.filter((m) => m.celulas[i]?.deServico).length;
        return bloco.previsto[i] ? `${escalados}/${bloco.previsto[i]}` : '';
      }),
    ]);
    total.font = { bold: true };
    total.alignment = { horizontal: 'center' };
    total.getCell(2).alignment = { horizontal: 'left' };
    this.contornar(total, colunas);

    aba.getColumn(1).width = 8;
    aba.getColumn(2).width = 20;
    aba.getColumn(3).width = 12;
    aba.getColumn(4).width = 6;
    for (let c = 5; c <= colunas; c++) aba.getColumn(c).width = 4.2;
  }

  /** A dispensa que cobre o dia, se houver — as faixas vêm por militar. */
  private dispensaNoDia(m: MilitarDaVisao, data: string) {
    return m.dispensas.find((d) => d.de <= data && data <= d.ate);
  }

  private diaMes(ymd: string): string {
    return `${ymd.slice(8)}/${ymd.slice(5, 7)}`;
  }

  /**
   * Nome de aba que o Excel aceita: 31 caracteres, sem `[]:*?/\` e sem repetir.
   * Duas funções podem ter nomes longos que só diferem no fim ("Sargento de Dia
   * à Subunidade A" e "... B"), e aí o truque é numerar.
   */
  private nomeDeAba(livro: Workbook, nome: string): string {
    const limpo = nome.replace(/[[\]:*?/\\]/g, '-').trim() || 'Função';
    let candidato = limpo.slice(0, 31);
    let n = 2;
    while (livro.getWorksheet(candidato)) {
      const sufixo = ` (${n++})`;
      candidato = limpo.slice(0, 31 - sufixo.length) + sufixo;
    }
    return candidato;
  }

  /** Quem está fora da escala, com o dia da apresentação quando houver. */
  private abaRetiradas(
    livro: Workbook,
    dispensas: Dispensa[],
    excecoes: Record<string, TipoEscala>,
    inicio: string,
    fim: string,
  ) {
    const aba = livro.addWorksheet('Retirados da escala', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    const cab = ['Posto', 'Nome de guerra', 'Companhia', 'De', 'Até', 'Apresenta em', 'Motivo'];
    const linhaCab = aba.getRow(1);
    linhaCab.values = cab;
    this.estilizarCabecalho(linhaCab, cab.length);

    const noPeriodo = dispensas
      .filter((d) => d.dataInicio <= fim && fimDaIndisponibilidade(d, excecoes) >= inicio)
      .sort((a, b) => a.dataInicio.localeCompare(b.dataInicio));

    for (const d of noPeriodo) {
      const linha = aba.addRow([
        d.militar?.posto?.abreviacao ?? '',
        d.militar?.nomeGuerra ?? '',
        d.militar?.companhia ?? '',
        this.comoData(d.dataInicio),
        this.comoData(d.dataFim),
        d.aguardaApresentacao ? this.comoData(fimDaIndisponibilidade(d, excecoes)) : '',
        d.motivo,
      ]);
      for (const c of [4, 5, 6]) linha.getCell(c).numFmt = 'dd/mm/yyyy';
      this.contornar(linha, cab.length);
    }

    const larguras = [8, 22, 14, 12, 12, 14, 40];
    larguras.forEach((w, i) => (aba.getColumn(i + 1).width = w));
    aba.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cab.length } };
  }

  // ------------------------------------------------------------- auxiliares
  private previstoNoDia(
    f: Funcao,
    data: string,
    excecoes: Record<string, TipoEscala>,
    cotas: Map<string, number>,
  ): number {
    const info = {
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
    };
    if (!ocorreNoDia(info, data)) return 0;
    const tipo = tipoEscalaDaFuncao(info, data, excecoes);
    return (f.vagas ?? []).reduce(
      (t, v) => t + cotaDaVaga(paraCota(v), tipo, data, cotas),
      0,
    );
  }

  /** Data como data de verdade, para o Excel ordenar e filtrar certo. */
  private comoData(ymd: string): Date {
    const [a, m, d] = ymd.split('-').map(Number);
    return new Date(Date.UTC(a, m - 1, d));
  }

  private estilizarCabecalho(linha: import('exceljs').Row, colunas: number) {
    linha.font = { bold: true, color: { argb: COR.cabecalhoTexto } };
    linha.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    linha.height = 28;
    for (let c = 1; c <= colunas; c++) {
      linha.getCell(c).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: COR.cabecalho },
      };
    }
    this.contornar(linha, colunas);
  }

  /**
   * A letra da célula, ou nulo quando ela mostra folga.
   *
   * Mesma ordem de perguntas da tela: rendição, folga contada, troca. Vive aqui
   * ao lado da planilha para as duas saídas não divergirem.
   */
  private letraDaCelula(c: { escalado?: boolean; rendeu?: boolean; cobrindoPara?: string }) {
    if (c.rendeu) return 'R';
    if (c.escalado) return 'X';
    if (c.cobrindoPara !== undefined) return 'T';
    return null;
  }

  /** O aviso que a tela mostra ao passar o mouse, para virar comentário aqui. */
  private avisoDaCelula(c?: {
    escalado?: boolean;
    rendeu?: boolean;
    cobrindoPara?: string;
    cobertoPor?: string;
    rendicaoDe?: string;
    rendidoPor?: string;
  }): string | null {
    if (!c) return null;
    if (c.rendeu) {
      return `Rendição: assumiu o serviço${c.rendicaoDe ? ` no lugar de ${c.rendicaoDe}` : ''}.`;
    }
    if (c.escalado) {
      const partes: string[] = [];
      if (c.cobertoPor) partes.push(`Troca: quem tirou o serviço foi ${c.cobertoPor}.`);
      if (c.rendidoPor) partes.push(`Houve rendição: ${c.rendidoPor} assumiu no meio.`);
      return partes.length ? `${partes.join(' ')} A folga deste serviço conta para ele.` : null;
    }
    if (c.cobrindoPara !== undefined) {
      return `Está tirando o serviço de ${c.cobrindoPara || 'outro militar'} — a folga é do titular.`;
    }
    return null;
  }

  private contornar(linha: import('exceljs').Row, colunas: number) {
    const lado = { style: 'thin' as const, color: { argb: COR.borda } };
    for (let c = 1; c <= colunas; c++) {
      linha.getCell(c).border = { top: lado, left: lado, bottom: lado, right: lado };
    }
  }
}
