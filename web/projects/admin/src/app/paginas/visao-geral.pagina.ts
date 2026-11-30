import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  BlocoVisao,
  CelulaVisao,
  DispensaVisao,
  MilitarVisao,
  ResultadoRegerar,
  TipoEscala,
  VisaoGeral,
  dataBr,
  nomeDoDia,
  hojeYmd,
  nomeDoMes,
} from '@escala/shared';
import { Api } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

/** O que a célula clicada precisa saber de si para o painel de edição. */
interface CelulaAberta {
  bloco: BlocoVisao;
  militar: MilitarVisao;
  indice: number;
  data: string;
  tipoEscala: TipoEscala;
  celula: CelulaVisao;
  dispensa: DispensaVisao | null;
  /** Valor do campo de folga enquanto o brigada digita. */
  folga: number;
  /** Qual das três contas está sendo corrigida. Começa na escala do dia. */
  escalaDaFolga: TipoEscala;
}

/**
 * Visualização geral: a planilha que a escala por dia não dá.
 *
 * Um bloco por função, um militar por linha, um dia por coluna. Em cada
 * cruzamento, a folga daquele militar na escala daquele dia — ou um "X" quando
 * ele está de serviço. Com o mês inteiro à vista dá para enxergar de relance
 * quem está acumulando folga e qual semana vai ficar descoberta, que é o que a
 * planilha antiga mostrava e as telas por dia não mostram.
 *
 * As edições vão para os mesmos lugares da Escala do dia, então as duas telas
 * sempre contam a mesma história.
 */
@Component({
  selector: 'visao-geral-pagina',
  imports: [FormsModule, RouterLink],
  templateUrl: './visao-geral.pagina.html',
  styleUrls: ['./listas.scss', './visao-geral.pagina.scss'],
})
export class VisaoGeralPagina {
  private readonly api = inject(Api);
  private readonly avisos = inject(Avisos);
  readonly auth = inject(Auth);
  private readonly router = inject(Router);

  readonly dados = signal<VisaoGeral | null>(null);
  readonly carregando = signal(true);
  readonly mes = signal(hojeYmd().slice(0, 7));
  readonly aberta = signal<CelulaAberta | null>(null);
  readonly salvando = signal(false);
  /** Oculta as funções sem ninguém previsto, que são a maioria no começo. */
  readonly soComMovimento = signal(true);

  readonly dataBr = dataBr;
  readonly nomeDoDia = nomeDoDia;
  readonly nomeDoMes = nomeDoMes;
  readonly hoje = hojeYmd();

  constructor() {
    void this.carregar();
  }

  /**
   * Recarrega a planilha.
   *
   * `silencioso` mantém a tabela na tela enquanto os dados novos chegam. É o
   * que preserva a rolagem: trocar a tabela por "Montando a planilha…" encolhe
   * a página, e o navegador joga a rolagem para o topo — depois de cada
   * gravação o brigada voltava para o começo do mês e tinha de procurar a
   * célula de novo.
   */
  async carregar(silencioso = false) {
    if (!silencioso) this.carregando.set(true);
    try {
      const d = await this.api.visaoGeral(this.mes());
      this.dados.set(d);
      this.mes.set(d.mes);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      if (!silencioso) this.carregando.set(false);
    }
  }

  async mudarMes(delta: number) {
    const [ano, mes] = this.mes().split('-').map(Number);
    const d = new Date(Date.UTC(ano, mes - 1 + delta, 1));
    this.mes.set(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    await this.carregar();
  }

  async irParaMes(valor: string) {
    if (!/^\d{4}-\d{2}$/.test(valor)) return;
    this.mes.set(valor);
    await this.carregar();
  }

  readonly blocos = computed(() => {
    const d = this.dados();
    if (!d) return [];
    if (!this.soComMovimento()) return d.funcoes;
    // Função sem ninguém previsto no mês e sem ninguém lançado só ocupa espaço.
    return d.funcoes.filter(
      (b) =>
        b.previsto.some((n) => n > 0) ||
        b.militares.some((m) => m.celulas.some((c) => c.escalado || c.deServico)),
    );
  });

  readonly escondidas = computed(() => {
    const d = this.dados();
    return d ? d.funcoes.length - this.blocos().length : 0;
  });

  /**
   * Quantos estão de serviço nesta função em cada dia, para a linha de total.
   *
   * Conta quem **vai** ao serviço, não quem gasta a folga: numa troca, a vaga
   * está preenchida pelo substituto, e contar o titular dobraria o número.
   */
  lancados(bloco: BlocoVisao, indice: number): number {
    return bloco.militares.filter((m) => m.celulas[indice]?.deServico).length;
  }

  // ------------------------------------------------------------ as células
  /** A dispensa que cobre este dia, se houver. */
  dispensaEm(militar: MilitarVisao, data: string): DispensaVisao | null {
    return militar.dispensas.find((x) => x.de <= data && data <= x.ate) ?? null;
  }

  /**
   * A classe da célula decide a cor, e a ordem das perguntas é a ordem de
   * importância: estar de serviço vence estar de folga, e a apresentação vence
   * o amarelo da retirada porque é o dia em que ele volta.
   */
  classeDaCelula(
    bloco: BlocoVisao,
    militar: MilitarVisao,
    celula: CelulaVisao,
    data: string,
  ): string {
    if (celula.naoOcorre) return 'cel-nao-ocorre';
    // "R" tem a mesma cor do "X": os dois são serviço que conta folga.
    if (celula.escalado || celula.rendeu) return 'cel-servico';
    // "T" em azul-claro: está de serviço, mas a folga é de outro.
    if (celula.cobrindoPara !== undefined) return 'cel-troca';
    if (celula.outraFuncao) return 'cel-outra';
    const d = this.dispensaEm(militar, data);
    // Véspera e apresentação são o mesmo verde: dias em que ele está fora sem
    // estar de licença — um antes de sair, o outro ao voltar.
    if (d?.apresentacao === data || d?.vespera === data) return 'cel-apresentacao';
    if (d) return 'cel-dispensa';
    if (celula.proibido) return 'cel-proibido';
    // Sobrou a célula comum, a que mostra só o número da folga: nela o dia de
    // escala vermelha fica vermelho, que é o que o brigada precisa enxergar de
    // longe. As células que já têm cor própria não mudam — a cor delas diz uma
    // coisa mais específica que o tipo do dia.
    return this.tipoDoDia(bloco, data) === 'VERMELHA' ? 'cel-vermelha' : '';
  }

  /**
   * O que a célula mostra.
   *
   * Três letras, e cada uma responde uma pergunta diferente do mesmo serviço:
   * **X** em quem gasta a folga, **T** em quem foi no lugar de outro (troca) e
   * **R** em quem assumiu no meio do serviço (rendição).
   */
  textoDaCelula(militar: MilitarVisao, celula: CelulaVisao, data: string): string {
    if (celula.naoOcorre) return '';
    if (celula.rendeu) return 'R';
    if (celula.escalado) return 'X';
    if (celula.cobrindoPara !== undefined) return 'T';
    if (celula.outraFuncao) return '·';
    const d = this.dispensaEm(militar, data);
    if (d?.apresentacao === data) return 'A';
    if (d?.vespera === data) return 'V';
    if (d) return '';
    return celula.folga === null ? '—' : String(celula.folga);
  }

  /** O que aparece ao passar o mouse. */
  tituloDaCelula(
    bloco: BlocoVisao,
    militar: MilitarVisao,
    celula: CelulaVisao,
    data: string,
  ): string {
    const quem = `${militar.postoAbrev} ${militar.nomeGuerra}`;
    const dia = dataBr(data);
    if (celula.naoOcorre) return `${dia}: ${bloco.nome} não ocorre neste dia`;
    if (celula.rendeu) {
      return (
        `Rendição: ${quem} assumiu o ${bloco.nome} de ${dia}` +
        (celula.rendicaoDe ? ` no lugar de ${celula.rendicaoDe}` : '') +
        ' — a folga segue o que foi definido no lançamento da rendição'
      );
    }
    if (celula.escalado) {
      const partes = [`${quem} conta a folga do ${bloco.nome} de ${dia}`];
      if (celula.cobertoPor) partes.push(`quem tirou o serviço foi ${celula.cobertoPor} (troca)`);
      else partes.push('e está de serviço');
      if (celula.rendidoPor) partes.push(`houve rendição: ${celula.rendidoPor} assumiu no meio`);
      return partes.join(' — ');
    }
    if (celula.cobrindoPara !== undefined) {
      return (
        `${quem} está tirando o ${bloco.nome} de ${dia} para ` +
        `${celula.cobrindoPara || 'outro militar'} — a folga conta para ` +
        `${celula.cobrindoPara ? 'ele' : 'o titular'}, não para ${militar.nomeGuerra}`
      );
    }
    if (celula.outraFuncao) return `${quem} está em ${celula.outraFuncao} em ${dia}`;
    const d = this.dispensaEm(militar, data);
    if (d?.apresentacao === data) {
      return `${quem} se apresenta em ${dia} — volta à escala no dia seguinte`;
    }
    if (d?.vespera === data) {
      return (
        `${quem} não tira serviço em ${dia}: é a véspera da retirada` +
        (d.motivo ? ` — ${d.motivo}` : '') +
        `. A retirada vai até ${dataBr(d.ate)}.`
      );
    }
    if (d) {
      return `${quem} fora da escala de ${dataBr(d.de)} a ${dataBr(d.ate)}` +
        (d.motivo ? ` — ${d.motivo}` : '');
    }
    const base =
      celula.folga === null
        ? `${quem}: sem folga contada em ${dia} — ou nunca tirou nesta escala, ou o` +
          ' último serviço registrado é posterior a este dia'
        : `${quem}: ${celula.folga} dia(s) de folga na escala ${this.tipoDoDia(bloco, data).toLowerCase()}`;
    return celula.proibido ? `${base} · impedido por alteração excepcional` : base;
  }

  /** O tipo de escala que vale para esta função neste dia. */
  tipoDoDia(bloco: BlocoVisao, data: string): TipoEscala {
    if (bloco.escalaCorrida) return 'CORRIDA';
    return this.dados()?.dias.find((d) => d.data === data)?.tipo ?? 'PRETA';
  }

  // ------------------------------------------------------------ edição
  abrir(bloco: BlocoVisao, militar: MilitarVisao, indice: number) {
    const d = this.dados();
    if (!d) return;
    const data = d.dias[indice].data;
    const celula = militar.celulas[indice];
    this.aberta.set({
      bloco,
      militar,
      indice,
      data,
      tipoEscala: this.tipoDoDia(bloco, data),
      celula,
      dispensa: this.dispensaEm(militar, data),
      folga: celula.folga ?? 0,
      // Começa na escala do dia, que é a que a célula mostra; o brigada pode
      // trocar para corrigir outra conta sem sair da tela.
      escalaDaFolga: this.tipoDoDia(bloco, data),
    });
  }

  fechar() {
    this.aberta.set(null);
    this.retirada.set(null);
  }

  /**
   * Quem está neste serviço neste dia, para o brigada trocar sem sair da tela.
   *
   * Sai da própria planilha: a coluna do dia já diz quem tem X naquele bloco.
   * Com a lista à vista, "editar quem tira o serviço" é tirar um e pôr outro —
   * antes era preciso adivinhar quem estava lá ou abrir a Escala do dia.
   */
  readonly escaladosNoDia = computed(() => {
    const a = this.aberta();
    if (!a) return [];
    return a.bloco.militares
      .filter((m) => m.celulas[a.indice]?.deServico)
      .map((m) => ({
        militar: m,
        rendeu: !!m.celulas[a.indice]?.rendeu,
        /** Está no lugar de outro: a folga deste serviço não é dele. */
        cobrindoPara: m.celulas[a.indice]?.cobrindoPara ?? '',
        ehOAberto: m.militarId === a.militar.militarId,
      }));
  });

  /** Quantos são previstos neste bloco neste dia. */
  readonly previstoNoDia = computed(() => {
    const a = this.aberta();
    return a ? (a.bloco.previsto[a.indice] ?? 0) : 0;
  });

  /** Tira um militar deste serviço neste dia, direto da lista. */
  async tirarDoServico(militarId: number, nome: string) {
    const a = this.aberta();
    if (!a || this.salvando()) return;
    this.salvando.set(true);
    try {
      await this.api.alternarCelula({
        data: a.data,
        funcaoId: a.bloco.funcaoId,
        militarId,
        escalado: false,
      });
      this.avisos.ok(`${nome} tirado de ${a.bloco.nome}, ${dataBr(a.data)}.`);
      const chave = { bloco: a.bloco.funcaoId, militar: a.militar.militarId, indice: a.indice };
      await this.carregar(true);
      this.reabrir(chave);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.salvando.set(false);
    }
  }

  /** Reabre a mesma célula depois de recarregar, para a janela não fechar. */
  private reabrir(chave: { bloco: number; militar: number; indice: number }) {
    const d = this.dados();
    const bloco = d?.funcoes.find((f) => f.funcaoId === chave.bloco);
    const militar = bloco?.militares.find((m) => m.militarId === chave.militar);
    if (bloco && militar) this.abrir(bloco, militar, chave.indice);
    else this.fechar();
  }

  async alternarServico() {
    const a = this.aberta();
    if (!a || this.salvando()) return;
    this.salvando.set(true);
    try {
      const r = await this.api.alternarCelula({
        data: a.data,
        funcaoId: a.bloco.funcaoId,
        militarId: a.militar.militarId,
        // O botão mexe em quem **vai** ao serviço, não no X da folga: numa
        // troca, o titular leva o X sem estar lançado.
        escalado: !a.celula.deServico,
      });
      this.avisos.ok(
        r.escalado
          ? `${a.militar.nomeGuerra} escalado em ${a.bloco.nome}, ${dataBr(a.data)}.`
          : `${a.militar.nomeGuerra} tirado de ${a.bloco.nome}, ${dataBr(a.data)}.`,
      );
      const chave = { bloco: a.bloco.funcaoId, militar: a.militar.militarId, indice: a.indice };
      await this.carregar(true);
      this.reabrir(chave);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.salvando.set(false);
    }
  }

  async salvarFolga() {
    const a = this.aberta();
    if (!a || this.salvando()) return;
    this.salvando.set(true);
    try {
      const r = await this.api.definirFolgaNaVisao({
        militarId: a.militar.militarId,
        data: a.data,
        tipoEscala: a.escalaDaFolga,
        dias: Number(a.folga),
      });
      if (r.aviso) this.avisos.atencao(r.aviso);
      else {
        this.avisos.ok(
          `Folga de ${a.militar.nomeGuerra} na escala ${a.escalaDaFolga.toLowerCase()}: ` +
            `${a.folga} dia(s) em ${dataBr(a.data)}.`,
        );
      }
      const chave = { bloco: a.bloco.funcaoId, militar: a.militar.militarId, indice: a.indice };
      await this.carregar(true);
      this.reabrir(chave);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.salvando.set(false);
    }
  }

  mudarFolga(valor: number) {
    this.aberta.update((a) => (a ? { ...a, folga: valor } : a));
  }

  /**
   * Troca a escala que está sendo corrigida. Ao trocar, o campo passa a mostrar
   * a folga daquela escala naquele dia — senão o brigada gravaria na vermelha o
   * número que leu da preta.
   */
  mudarEscalaDaFolga(valor: TipoEscala) {
    this.aberta.update((a) => {
      if (!a) return a;
      const atual = this.folgaDaCelulaEm(a.militar, a.indice, valor);
      return { ...a, escalaDaFolga: valor, folga: atual ?? 0 };
    });
  }

  /**
   * A folga do militar naquele dia numa escala específica.
   *
   * A célula só carrega a folga da escala do dia; para as outras duas o valor
   * vem do bloco daquela escala, quando existe na tela. Sem isso, trocar de
   * escala mostraria o número da escala errada.
   */
  private folgaDaCelulaEm(
    militar: MilitarVisao,
    indice: number,
    escala: TipoEscala,
  ): number | null {
    const d = this.dados();
    if (!d) return null;
    const data = d.dias[indice].data;
    for (const bloco of d.funcoes) {
      if (this.tipoDoDia(bloco, data) !== escala) continue;
      const dele = bloco.militares.find((m) => m.militarId === militar.militarId);
      const folga = dele?.celulas[indice]?.folga;
      if (folga !== undefined) return folga;
    }
    return null;
  }

  // ------------------------------ refazer este serviço a partir de um dia
  /**
   * O mesmo refazer do Painel, começando pelo serviço em que ele já está.
   *
   * É aqui que o brigada corrige folga à mão, célula por célula, então é aqui
   * que ele precisa do "agora redistribua o resto do mês com essas folgas" —
   * sem ter de ir a outra tela e escolher o serviço de novo.
   */
  readonly refazendo = signal<{
    bloco: BlocoVisao;
    inicio: string;
    fim: string;
    incluirManuais: boolean;
  } | null>(null);
  readonly salvandoRefazer = signal(false);

  abrirRefazer(bloco: BlocoVisao) {
    const d = this.dados();
    const hoje = hojeYmd();
    // Começa no primeiro dia do mês visto que ainda não passou: refazer o
    // passado o servidor recusa, e é isso que o brigada quer de todo jeito.
    const primeiro = d?.dias.find((x) => x.data >= hoje)?.data ?? hoje;
    // Sem data final: o servidor vai até o fim da escala, que é o que
    // "regerar daqui para frente" quer dizer.
    this.refazendo.set({ bloco, inicio: primeiro, fim: '', incluirManuais: false });
  }

  mudarRefazer(campo: 'inicio' | 'fim' | 'incluirManuais', valor: unknown) {
    this.refazendo.update((r) => (r ? { ...r, [campo]: valor } : r));
  }

  async confirmarRefazer() {
    const r = this.refazendo();
    if (!r || this.salvandoRefazer()) return;
    if (
      r.incluirManuais &&
      !confirm(
        `Refazer ${r.bloco.nome} de ${dataBr(r.inicio)} em diante vai APAGAR também os ` +
          'lançamentos feitos à mão nesse período, inclusive trocas e rendições. Continuar?',
      )
    ) {
      return;
    }
    this.salvandoRefazer.set(true);
    try {
      const res: ResultadoRegerar = await this.api.regerarFuncao({
        funcaoId: r.bloco.funcaoId,
        inicio: r.inicio,
        fim: r.fim || undefined,
        incluirManuais: r.incluirManuais,
      });
      this.avisos.ok(
        `${res.funcao}: ${res.criadas} serviço(s) distribuído(s) de ${dataBr(res.inicio)} a ` +
          `${dataBr(res.fim)}.`,
      );
      if (res.vagasEmAberto.length) {
        this.avisos.atencao(
          `${res.vagasEmAberto.length} vaga(s) ficaram em aberto — confira no Painel.`,
        );
      }
      this.refazendo.set(null);
      await this.carregar(true);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.salvandoRefazer.set(false);
    }
  }

  // ------------------------------------------- editor rápido de um dia

  /**
   * A coluna de um dia aberta para edição em bloco.
   *
   * Corrigir o começo de uso célula por célula é inviável: são dezenas de
   * militares por serviço e o brigada tem a planilha antiga na mão para
   * transcrever. Aqui ele vê a coluna inteira, já preenchida com a folga de
   * cada um, digita e salva de uma vez.
   */
  readonly editorDia = signal<{
    bloco: BlocoVisao;
    indice: number;
    data: string;
    tipo: TipoEscala;
    linhas: {
      militarId: number;
      nome: string;
      postoAbrev: string;
      companhia: string;
      /** O que estava na tela ao abrir, para gravar só o que mudou. */
      original: string;
      valor: string;
      escaladoAntes: boolean;
      foraDaEscala: boolean;
      emOutra: string;
    }[];
  } | null>(null);

  abrirEditorDia(bloco: BlocoVisao, indice: number) {
    this.naoAplicadas.set([]);
    const d = this.dados();
    if (!d) return;
    const data = d.dias[indice].data;
    const linhas = bloco.militares
      .filter((m) => m.podeEditar)
      .map((m) => {
        const c = m.celulas[indice];
        // Lançado de fato: é disso que "entra/sai de serviço" trata.
        const escalado = !!c?.deServico;
        // Quem está de serviço aparece com 0: é a folga que ele tem naquele
        // dia, e é o número que o brigada digita para escalar alguém.
        const valor = escalado ? '0' : c?.folga === null || c?.folga === undefined ? '' : String(c.folga);
        return {
          militarId: m.militarId,
          nome: m.nomeGuerra,
          postoAbrev: m.postoAbrev,
          companhia: m.companhia,
          original: valor,
          valor,
          escaladoAntes: escalado,
          foraDaEscala: !!this.dispensaEm(m, data),
          emOutra: c?.outraFuncao ?? '',
        };
      });
    this.editorDia.set({ bloco, indice, data, tipo: this.tipoDoDia(bloco, data), linhas });
  }

  fecharEditorDia() {
    this.naoAplicadas.set([]);
    this.editorDia.set(null);
  }

  /**
   * O campo da coluna do dia guarda **texto**, e é por isso que esta conversão
   * existe.
   *
   * O `input type="number"` do Angular devolve `number` (ou `null` quando
   * vazio), e aí `valor.trim()` — usado para saber o que mudou e o que gravar —
   * estourava no meio do clique: o botão de salvar parecia morto, porque o
   * tratador quebrava antes de chegar na API. Guardando texto, campo vazio
   * continua sendo "não mexe" e o número digitado continua comparável com o
   * original.
   */
  mudarLinhaDoDia(indice: number, valor: unknown) {
    const texto = valor === null || valor === undefined ? '' : String(valor);
    this.editorDia.update((e) =>
      e
        ? {
            ...e,
            linhas: e.linhas.map((l, i) => (i === indice ? { ...l, valor: texto } : l)),
          }
        : e,
    );
  }

  /** Quantas linhas o brigada mexeu — é o que o botão de salvar anuncia. */
  readonly alteradasNoDia = computed(
    () =>
      this.editorDia()?.linhas.filter((l) => String(l.valor ?? '') !== l.original).length ?? 0,
  );

  /** O que vai acontecer com aquela linha, em uma frase. */
  efeitoDaLinha(l: { valor: string; original: string; escaladoAntes: boolean }): string {
    const texto = String(l.valor ?? '');
    if (texto === l.original) return '';
    if (texto.trim() === '') return 'nada (campo vazio não mexe)';
    const n = Number(texto);
    if (!Number.isFinite(n) || n < 0) return 'número inválido';
    if (n === 0) return l.escaladoAntes ? 'continua de serviço' : 'entra de serviço';
    return l.escaladoAntes ? `sai do serviço e fica com ${n} de folga` : `${n} dia(s) de folga`;
  }

  /**
   * O que a gravação devolveu por linha, quando o número pedido não aconteceu.
   *
   * Folga é a data do último serviço: pedir 9 em quem tirou serviço há 5 dias
   * grava a semente, mas a tela continua mostrando 5. Antes isso saía num
   * aviso que passava batido e parecia que o botão não salvava; agora fica na
   * própria linha, com o dia do serviço que está no caminho.
   */
  readonly naoAplicadas = signal<
    {
      militarId: number;
      nomeGuerra: string;
      pedido: number;
      aplicado: number;
      conflito: { data: string; funcaoId: number; funcao: string; compartilhado: boolean } | null;
    }[]
  >([]);

  /** Dá para resolver sozinho: nenhuma das linhas presas tem troca/rendição. */
  readonly daParaLimpar = computed(
    () =>
      this.auth.ehAdmin() &&
      this.naoAplicadas().length > 0 &&
      this.naoAplicadas().every((l) => l.conflito && !l.conflito.compartilhado),
  );

  conflitoDaLinha(militarId: number) {
    return this.naoAplicadas().find((l) => l.militarId === militarId) ?? null;
  }

  async salvarColunaDoDia(limparNoCaminho = false) {
    const e = this.editorDia();
    if (!e || this.salvando()) return;
    const linhas = e.linhas
      .filter((l) => String(l.valor ?? '') !== l.original && String(l.valor ?? '').trim() !== '')
      .map((l) => {
        const n = Number(l.valor);
        if (n === 0) return { militarId: l.militarId, escalar: true };
        // Número positivo em quem está de serviço: tira do serviço e grava a
        // folga. Sem isso o lançamento continuaria lá, contradizendo o número.
        return l.escaladoAntes
          ? { militarId: l.militarId, escalar: false, folga: n }
          : { militarId: l.militarId, folga: n };
      });
    if (!linhas.length) {
      this.avisos.atencao('Nada mudou nesta coluna.');
      return;
    }
    this.salvando.set(true);
    try {
      const r = await this.api.salvarColunaDoDia({
        data: e.data,
        funcaoId: e.bloco.funcaoId,
        linhas,
        limparNoCaminho,
      });
      const presas = (r.resultados ?? []).filter((l) => l.aplicado !== l.pedido);
      const partes = [
        r.escalados ? `${r.escalados} escalado(s)` : '',
        r.retirados ? `${r.retirados} tirado(s) do serviço` : '',
        r.folgasGravadas ? `${r.folgasGravadas} folga(s) gravada(s)` : '',
        r.servicosApagados ? `${r.servicosApagados} serviço(s) apagado(s)` : '',
      ].filter(Boolean);
      this.avisos.ok(`${dataBr(e.data)}: ${partes.join(', ') || 'nada a gravar'}.`);
      this.naoAplicadas.set(presas);
      if (presas.length) {
        // Fica aberto de propósito: o brigada precisa ver qual linha não foi e
        // por quê, com o dia do serviço que está no caminho.
        this.avisos.atencao(
          `${presas.length} folga(s) não chegaram ao número pedido: há serviço mais recente ` +
            'mandando na conta. Veja as linhas marcadas.',
        );
        await this.carregar(true);
        return;
      }
      this.fecharEditorDia();
      await this.carregar(true);
    } catch (err) {
      this.avisos.erro(mensagemDoErro(err));
    } finally {
      this.salvando.set(false);
    }
  }

  // ------------------------------------------------- retirar da escala

  /**
   * Rascunho da retirada lançada daqui.
   *
   * São os mesmos campos da aba *Retirar da escala*, e a gravação é o mesmo
   * endpoint — então o lançamento nasce idêntico, apareça ele onde aparecer. O
   * que a tela poupa é o caminho: o brigada está varrendo o mês, vê quem tem de
   * sair e lança ali, com o militar e o primeiro dia já preenchidos.
   */
  /**
   * O botão só aparece para quem pode lançar retirada. Sem isto ele apareceria
   * e o servidor recusaria — a tela não deve oferecer o que vai dar 403.
   */
  readonly podeRetirar = computed(() => this.auth.pode('RETIRAR_ESCALA'));

  readonly retirada = signal<{
    militarId: number;
    nome: string;
    dataInicio: string;
    modo: 'DIAS' | 'DATA';
    dias: number;
    dataFim: string;
    motivo: string;
    aguardaApresentacao: boolean;
  } | null>(null);

  abrirRetirada() {
    const a = this.aberta();
    if (!a) return;
    this.retirada.set({
      militarId: a.militar.militarId,
      nome: `${a.militar.postoAbrev} ${a.militar.nomeGuerra}`.trim(),
      // O dia da célula é o primeiro dia fora da escala: é o que o brigada
      // está olhando quando decide tirar alguém.
      dataInicio: a.data,
      modo: 'DIAS',
      dias: 1,
      dataFim: a.data,
      motivo: '',
      aguardaApresentacao: false,
    });
  }

  fecharRetirada() {
    this.retirada.set(null);
  }

  mudarRetirada<K extends keyof NonNullable<ReturnType<typeof this.retirada>>>(
    campo: K,
    valor: NonNullable<ReturnType<typeof this.retirada>>[K],
  ) {
    this.retirada.update((r) => (r ? { ...r, [campo]: valor } : r));
  }

  async salvarRetirada() {
    const a = this.aberta();
    const r = this.retirada();
    if (!a || !r || this.salvando()) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.dataInicio)) {
      this.avisos.atencao('Informe o primeiro dia fora da escala.');
      return;
    }
    if (r.modo === 'DIAS' && (!Number(r.dias) || Number(r.dias) < 1)) {
      this.avisos.atencao('Informe quantos dias, a partir de 1.');
      return;
    }
    this.salvando.set(true);
    try {
      const resposta = await this.api.criarDispensa({
        militarId: r.militarId,
        dataInicio: r.dataInicio,
        motivo: r.motivo.trim(),
        aguardaApresentacao: r.aguardaApresentacao,
        ...(r.modo === 'DIAS' ? { dias: Number(r.dias) } : { dataFim: r.dataFim }),
      });
      // Lançar retirada tira o militar dos serviços cobertos e repreenche a
      // vaga: dizer isso é o que evita o brigada achar que nada aconteceu.
      const liberados = resposta?.liberados ?? 0;
      this.avisos.ok(
        `${r.nome} retirado da escala.` +
          (liberados
            ? ` ${liberados} serviço(s) liberado(s) e a vaga repreenchida.`
            : ' Ele não tinha serviço marcado no período.'),
      );
      if (resposta?.avisoFolga) this.avisos.atencao(resposta.avisoFolga);
      this.fecharRetirada();
      const chave = { bloco: a.bloco.funcaoId, militar: a.militar.militarId, indice: a.indice };
      await this.carregar(true);
      this.reabrir(chave);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.salvando.set(false);
    }
  }

  /** Vai para a tela de retirada já com aquela retirada aberta. */
  async editarDispensa(id: number) {
    this.fechar();
    await this.router.navigate(['/dispensas'], { queryParams: { editar: id } });
  }

  /** Vai para a Escala do dia naquele dia. */
  async irParaODia(data: string) {
    this.fechar();
    await this.router.navigate(['/dia'], { queryParams: { data } });
  }
}
