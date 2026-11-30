import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  Companhia,
  Funcao,
  Militar,
  Posto,
  dataBr,
  folgaCurta,
  funcaoOcorreEm,
  funcaoTemVaga,
  hojeYmd,
  somarDias,
} from '@escala/shared';
import { Api, RelatorioImportacao } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

interface Rascunho {
  id?: number;
  nomeGuerra: string;
  nomeCompleto: string;
  companhia: string;
  postoId: number;
  ativo: boolean;
  habilitadoMotorista: boolean;
  dataZeroPreta: string | null;
  dataZeroVermelha: string | null;
  dataZeroCorrida: string | null;
  dataSaida: string | null;
  observacao: string;
  /** Marcadas = concorre. O que for desmarcado vira bloqueio. */
  concorre: Record<number, boolean>;
}

@Component({
  selector: 'efetivo-pagina',
  imports: [FormsModule, DragDropModule, RouterLink],
  templateUrl: './efetivo.pagina.html',
  styleUrl: './listas.scss',
})
export class EfetivoPagina {
  private readonly api = inject(Api);
  private readonly avisos = inject(Avisos);
  readonly auth = inject(Auth);

  readonly militares = signal<Militar[]>([]);
  readonly postos = signal<Posto[]>([]);
  readonly funcoes = signal<Funcao[]>([]);
  readonly carregando = signal(true);
  readonly filtro = signal('');

  readonly editando = signal<Rascunho | null>(null);

  // ------------------------------------- folga inicial de vários de uma vez
  readonly folgasEmLote = signal(false);
  readonly selecionados = signal<Record<number, boolean>>({});
  readonly buscaLote = signal('');
  readonly filtroPostoLote = signal<number | 'todos'>('todos');
  readonly filtroCiaLote = signal<string>('todas');
  readonly loteCampos = signal({
    aplicarPreta: true,
    dataZeroPreta: hojeYmd(),
    aplicarVermelha: true,
    dataZeroVermelha: hojeYmd(),
    aplicarCorrida: false,
    dataZeroCorrida: '',
  });

  // ---------------------------------------------------- promoção e retorno
  /**
   * Promoção: a graduação nova e o dia em que ela vale.
   *
   * O servidor faz as três coisas de uma vez — tira ele da escala antiga,
   * entra como o mais moderno do novo posto e com a maior folga de lá, para
   * tirar serviço o quanto antes.
   */
  readonly promovendo = signal<{
    militar: Militar;
    postoId: number | null;
    data: string;
    /** Recomeçar a contagem de folga na graduação nova. */
    resetarFolga: boolean;
    observacao: string;
  } | null>(null);

  /** Trazer de volta: o dia a partir do qual ele volta a concorrer. */
  readonly retornando = signal<{ militar: Militar; data: string; motivo: string } | null>(null);

  abrirPromocao(m: Militar) {
    // Vem marcado: promovido que entra com a folga do posto antigo sai atrás de
    // todo mundo e demora para tirar serviço, que é o oposto do que se quer.
    this.promovendo.set({
      militar: m,
      postoId: null,
      data: hojeYmd(),
      resetarFolga: true,
      observacao: '',
    });
  }

  mudarPromocao(campo: 'postoId' | 'data' | 'resetarFolga' | 'observacao', valor: unknown) {
    this.promovendo.update((p) => (p ? { ...p, [campo]: valor } : p));
  }

  /**
   * Graduações que a promoção oferece.
   *
   * A atual entra na lista de propósito: quem já foi promovido e ficou com a
   * folga do posto antigo recomeça a contagem por aqui, marcando "Resetar a
   * folga" — sem ter de inventar uma segunda promoção.
   */
  readonly postosParaPromover = computed(() => this.postos().filter((p) => p.ativo));

  async confirmarPromocao() {
    const p = this.promovendo();
    if (!p) return;
    if (!p.postoId) {
      this.avisos.atencao('Escolha a graduação nova.');
      return;
    }
    try {
      const r = await this.api.promoverMilitar(p.militar.id, {
        postoId: p.postoId,
        data: p.data,
        resetarFolga: p.resetarFolga,
        observacao: p.observacao.trim() || undefined,
      });
      this.avisos.ok(
        `${r.nomeGuerra}: ${r.de} → ${r.para} em ${dataBr(r.data)}. ` +
          `${r.servicosFuturosApagados} serviço(s) da escala antiga apagado(s)` +
          (r.folgaResetada
            ? '; folga recomeçada em 900 dias nas duas escalas, para ele tirar serviço assim ' +
              'que o intervalo permitir.'
            : '; a folga dele continua como estava.'),
      );
      if (r.trocasDesvinculadas) {
        this.avisos.atencao(
          `${r.trocasDesvinculadas} troca(s) em que ele era o titular perderam o vínculo: ` +
            'a folga passou para quem tira o serviço.',
        );
      }
      this.promovendo.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  abrirRetorno(m: Militar) {
    this.retornando.set({ militar: m, data: hojeYmd(), motivo: '' });
  }

  mudarRetorno(campo: 'data' | 'motivo', valor: unknown) {
    this.retornando.update((r) => (r ? { ...r, [campo]: valor } : r));
  }

  async confirmarRetorno() {
    const r = this.retornando();
    if (!r) return;
    try {
      const res = await this.api.retornarMilitar(r.militar.id, {
        data: r.data,
        motivo: r.motivo.trim() || undefined,
      });
      this.avisos.ok(
        `${res.nomeGuerra} volta à escala em ${dataBr(res.volta)}.` +
          (res.ponte
            ? ` Até lá fica lançado como fora da escala (${dataBr(res.ponte.de)} a ${dataBr(res.ponte.ate)}).`
            : ''),
      );
      this.retornando.set(null);
      this.aba.set('ATUAIS');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  readonly importando = signal(false);
  readonly relatorio = signal<RelatorioImportacao | null>(null);
  readonly csv = signal('');
  readonly nomeArquivo = signal('');

  readonly dataBr = dataBr;
  readonly folgaCurta = folgaCurta;

  /**
   * Postos oferecidos no cadastro: os ativos, mais o do militar que está aberto,
   * para não parecer que ele ficou sem posto ao editar alguém de uma graduação
   * já desativada.
   */
  readonly postosDisponiveis = computed(() => {
    const atual = this.editando()?.postoId;
    return this.postos().filter((p) => p.ativo || p.id === atual);
  });

  /**
   * As duas caixas da tela.
   *
   * Quem já saiu da escala não fica no meio de quem está escalando: vira
   * histórico, consultável e reversível na outra aba.
   */
  readonly aba = signal<'ATUAIS' | 'ANTIGOS'>('ATUAIS');

  /** Já saiu: a data de saída chegou. Saída marcada para a frente continua aqui. */
  private jaSaiu(m: Militar): boolean {
    return !!m.dataSaida && m.dataSaida <= hojeYmd();
  }

  readonly antigos = computed(() => {
    const termo = this.filtro().trim().toLowerCase();
    return this.militares()
      .filter((m) => this.jaSaiu(m))
      .filter(
        (m) =>
          !termo ||
          m.nomeGuerra.toLowerCase().includes(termo) ||
          (m.companhia ?? '').toLowerCase().includes(termo) ||
          (m.posto?.abreviacao ?? '').toLowerCase().includes(termo),
      )
      .sort((a, b) => (b.dataSaida ?? '').localeCompare(a.dataSaida ?? ''));
  });

  /** Efetivo agrupado por posto, na ordem da hierarquia. */
  readonly grupos = computed(() => {
    const termo = this.filtro().trim().toLowerCase();
    const militares = termo
      ? this.militares().filter(
          (m) =>
            m.nomeGuerra.toLowerCase().includes(termo) ||
            m.companhia.toLowerCase().includes(termo) ||
            m.nomeCompleto.toLowerCase().includes(termo),
        )
      : this.militares();

    return this.postos()
      .map((posto) => ({
        posto,
        militares: militares
          .filter((m) => m.postoId === posto.id && !this.jaSaiu(m))
          .sort((a, b) => a.ordemAntiguidade - b.ordemAntiguidade),
      }))
      .filter((g) => g.militares.length > 0);
  });

  /**
   * As companhias cadastradas, na ordem que o brigada definiu.
   *
   * Antes esta lista era deduzida dos militares já cadastrados, o que dava um
   * laço: a companhia só aparecia depois de alguém estar nela.
   */
  readonly companhiasCadastradas = signal<Companhia[]>([]);

  readonly companhias = computed(() =>
    this.companhiasCadastradas()
      .filter((c) => c.ativo)
      .map((c) => c.nome),
  );

  /**
   * Este militar está entre os que o usuário pode alterar?
   *
   * O sargenteante **vê** o efetivo inteiro — é consulta, e ele precisa dela —
   * mas só mexe nos soldados da companhia dele. Botão que levaria a 403 não
   * aparece: a regra é a de `common/escopo.ts`, no servidor, e aqui só se
   * evita o beco sem saída.
   */
  podeMexer(m: Militar): boolean {
    return this.auth.podeGerenciarMilitar(m.companhia, m.posto?.soGerenteEdita);
  }

  /** Efetivo mostrado no seletor do lote, conforme os filtros. */
  readonly militaresDoLote = computed(() => {
    const termo = this.buscaLote().trim().toLowerCase();
    const posto = this.filtroPostoLote();
    const cia = this.filtroCiaLote();
    return this.militares()
      .filter((m) => m.ativo)
      // Folga é alteração: o lote só oferece quem ele pode alterar, senão o
      // salvamento inteiro voltaria recusado por causa de um de fora.
      .filter((m) => this.podeMexer(m))
      .filter((m) => posto === 'todos' || m.postoId === posto)
      .filter((m) => cia === 'todas' || (m.companhia ?? '').trim() === cia)
      .filter(
        (m) =>
          !termo ||
          m.nomeGuerra.toLowerCase().includes(termo) ||
          (m.companhia ?? '').toLowerCase().includes(termo) ||
          (m.posto?.abreviacao ?? '').toLowerCase().includes(termo),
      );
  });

  readonly totalSelecionado = computed(
    () => Object.values(this.selecionados()).filter(Boolean).length,
  );

  /** Quem ainda não tem nenhuma data de início de contagem cadastrada. */
  readonly semFolgaInicial = computed(
    () =>
      this.militares().filter(
        (m) => m.ativo && !m.dataZeroPreta && !m.dataZeroVermelha && !m.dataZeroCorrida,
      ).length,
  );

  constructor() {
    void this.carregar();
  }

  // ------------------------------------- folga inicial de vários de uma vez
  abrirFolgasEmLote() {
    this.buscaLote.set('');
    this.filtroPostoLote.set('todos');
    this.filtroCiaLote.set('todas');
    this.selecionados.set({});
    this.folgasEmLote.set(true);
  }

  alternarSelecionado(id: number, marcado: boolean) {
    this.selecionados.update((s) => ({ ...s, [id]: marcado }));
  }

  marcarListados(marcado: boolean) {
    const alvo = { ...this.selecionados() };
    for (const m of this.militaresDoLote()) alvo[m.id] = marcado;
    this.selecionados.set(alvo);
  }

  /** Marca só quem ainda está sem nenhuma data — o caso típico após importar. */
  marcarSemFolga() {
    const alvo = { ...this.selecionados() };
    for (const m of this.militaresDoLote()) {
      alvo[m.id] = !m.dataZeroPreta && !m.dataZeroVermelha && !m.dataZeroCorrida;
    }
    this.selecionados.set(alvo);
  }

  mudarLote<K extends keyof ReturnType<typeof this.loteCampos>>(campo: K, valor: unknown) {
    this.loteCampos.update((c) => ({ ...c, [campo]: valor }));
  }

  async salvarFolgasEmLote() {
    const ids = Object.entries(this.selecionados())
      .filter(([, marcado]) => marcado)
      .map(([id]) => Number(id));
    if (!ids.length) {
      this.avisos.atencao('Selecione ao menos um militar.');
      return;
    }
    const c = this.loteCampos();
    if (!c.aplicarPreta && !c.aplicarVermelha && !c.aplicarCorrida) {
      this.avisos.atencao('Marque ao menos uma escala para aplicar.');
      return;
    }
    try {
      const r = await this.api.definirFolgasLote({
        militarIds: ids,
        aplicarPreta: c.aplicarPreta,
        dataZeroPreta: c.aplicarPreta ? c.dataZeroPreta || null : undefined,
        aplicarVermelha: c.aplicarVermelha,
        dataZeroVermelha: c.aplicarVermelha ? c.dataZeroVermelha || null : undefined,
        aplicarCorrida: c.aplicarCorrida,
        dataZeroCorrida: c.aplicarCorrida ? c.dataZeroCorrida || null : undefined,
      });
      this.avisos.ok(
        `Início da contagem definido para ${r.atualizados} militar(es). Gere a escala de novo para valer.`,
      );
      this.folgasEmLote.set(false);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async carregar() {
    this.carregando.set(true);
    try {
      const [militares, postos, funcoes, companhias] = await Promise.all([
        this.api.militaresComFolga(),
        this.api.postos(),
        this.api.funcoes(),
        this.api.companhias(),
      ]);
      this.militares.set(militares);
      this.postos.set(postos);
      this.funcoes.set(funcoes);
      this.companhiasCadastradas.set(companhias);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  // ------------------------------------------------------------- cadastro
  novo() {
    const primeiro = this.postos()[0];
    this.editando.set({
      nomeGuerra: '',
      nomeCompleto: '',
      companhia: '',
      postoId: primeiro?.id ?? 0,
      ativo: true,
      habilitadoMotorista: false,
      // Requisito 21: por padrão, começa a contar de hoje.
      dataZeroPreta: hojeYmd(),
      dataZeroVermelha: hojeYmd(),
      dataZeroCorrida: null,
      dataSaida: null,
      observacao: '',
      concorre: Object.fromEntries(this.funcoes().map((f) => [f.id, true])),
    });
  }

  editar(m: Militar) {
    const bloqueadas = new Set((m.funcoesBloqueadas ?? []).map((f) => f.id));
    this.editando.set({
      id: m.id,
      nomeGuerra: m.nomeGuerra,
      nomeCompleto: m.nomeCompleto ?? '',
      companhia: m.companhia ?? '',
      postoId: m.postoId,
      ativo: m.ativo,
      habilitadoMotorista: m.habilitadoMotorista,
      dataZeroPreta: m.dataZeroPreta,
      dataZeroVermelha: m.dataZeroVermelha,
      dataZeroCorrida: m.dataZeroCorrida,
      dataSaida: m.dataSaida,
      observacao: m.observacao ?? '',
      concorre: Object.fromEntries(this.funcoes().map((f) => [f.id, !bloqueadas.has(f.id)])),
    });
  }

  mudar<K extends keyof Rascunho>(campo: K, valor: Rascunho[K]) {
    const atual = this.editando();
    if (atual) this.editando.set({ ...atual, [campo]: valor });
  }

  /**
   * Serviços do grupo do posto dele: os que alguma vaga prevê para esse posto.
   *
   * A lista inteira trazia os 18 serviços marcados para todo mundo, o que fazia
   * parecer que um Major concorre a Cabo de Dia. Quem decide isso é a vaga, não
   * o militar — então aqui aparecem só os que cabem a ele, e os demais ficam
   * recolhidos.
   */
  readonly funcoesDoGrupo = computed(() => {
    const r = this.editando();
    const postoId = r?.postoId;
    if (!postoId) return this.funcoes();
    return this.funcoes().filter((f) =>
      (f.vagas ?? []).some((v) => (v.postoIds ?? []).includes(postoId)),
    );
  });

  /** Os que o posto dele não prevê — ficam atrás de um expansor. */
  readonly funcoesDeFora = computed(() => {
    const doGrupo = new Set(this.funcoesDoGrupo().map((f) => f.id));
    return this.funcoes().filter((f) => !doGrupo.has(f.id));
  });

  /** Para o rótulo do expansor e o aviso de serviço desligado. */
  descricaoDeFora(f: Funcao): string {
    if (!funcaoTemVaga(f)) return 'sem vaga definida';
    if (!funcaoOcorreEm(f)) return 'desligado neste período';
    const postos = [
      ...new Set((f.vagas ?? []).flatMap((v) => v.postoIds ?? [])),
    ]
      .map((id) => this.postos().find((p) => p.id === id)?.abreviacao)
      .filter(Boolean);
    return postos.length ? `é de ${postos.join(', ')}` : '';
  }

  readonly mostrarDeFora = signal(false);

  alternarFuncao(funcaoId: number, concorre: boolean) {
    const atual = this.editando();
    if (!atual) return;
    this.editando.set({ ...atual, concorre: { ...atual.concorre, [funcaoId]: concorre } });
  }

  marcarTodasFuncoes(valor: boolean) {
    const atual = this.editando();
    if (!atual) return;
    this.editando.set({
      ...atual,
      // Só o grupo dele: marcar ou desmarcar um serviço que o posto não prevê
      // gravaria bloqueio individual à toa, e esse bloqueio depois venceria até
      // uma liberação por período.
      concorre: {
        ...atual.concorre,
        ...Object.fromEntries(this.funcoesDoGrupo().map((f) => [f.id, valor])),
      },
    });
  }

  /** Converte "tantos dias de folga" na data em que zerou (requisitos 5 e 21). */
  folgaParaData(dias: string, campo: 'dataZeroPreta' | 'dataZeroVermelha' | 'dataZeroCorrida') {
    const n = Number(dias);
    if (!Number.isFinite(n) || n < 0) return;
    this.mudar(campo, somarDias(hojeYmd(), -n));
  }

  async salvar() {
    const r = this.editando();
    if (!r?.nomeGuerra.trim()) {
      this.avisos.atencao('Informe o nome de guerra.');
      return;
    }
    const corpo = {
      nomeGuerra: r.nomeGuerra.trim(),
      nomeCompleto: r.nomeCompleto.trim(),
      companhia: r.companhia.trim(),
      postoId: Number(r.postoId),
      ativo: r.ativo,
      habilitadoMotorista: r.habilitadoMotorista,
      dataZeroPreta: r.dataZeroPreta || null,
      dataZeroVermelha: r.dataZeroVermelha || null,
      dataZeroCorrida: r.dataZeroCorrida || null,
      dataSaida: r.dataSaida || null,
      observacao: r.observacao.trim(),
      funcoesBloqueadas: this.funcoes().filter((f) => !r.concorre[f.id]).map((f) => f.id),
    };
    try {
      if (r.id) await this.api.salvarMilitar(r.id, corpo);
      else await this.api.criarMilitar(corpo);
      this.avisos.ok('Militar salvo.');
      this.editando.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  // ------------------------------------------- saída da escala (transferência)
  readonly saindo = signal<{ militar: Militar; dataSaida: string; limparFuturos: boolean; motivo: string } | null>(null);

  abrirSaida(m: Militar) {
    this.saindo.set({
      militar: m,
      dataSaida: m.dataSaida ?? hojeYmd(),
      limparFuturos: true,
      motivo: '',
    });
  }

  mudarSaida(campo: 'dataSaida' | 'limparFuturos' | 'motivo', valor: unknown) {
    const atual = this.saindo();
    if (atual) this.saindo.set({ ...atual, [campo]: valor });
  }

  async confirmarSaida() {
    const s = this.saindo();
    if (!s?.dataSaida) {
      this.avisos.atencao('Informe a partir de quando ele sai da escala.');
      return;
    }
    try {
      const r = await this.api.definirSaida(s.militar.id, {
        dataSaida: s.dataSaida,
        limparFuturos: s.limparFuturos,
        motivo: s.motivo.trim() || undefined,
      });
      const detalhe = r.servicosFuturosApagados
        ? ` ${r.servicosFuturosApagados} serviço(s) futuro(s) liberado(s).`
        : '';
      this.avisos.ok(
        `${r.nomeGuerra} removido da escala a partir de ${dataBr(r.dataSaida)}. O histórico dele ` +
          `foi mantido e ele está na aba Antigos militares.${detalhe}`,
      );
      this.saindo.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async desfazerSaida(m: Militar) {
    if (!confirm(`Trazer ${m.nomeGuerra} de volta para a escala?`)) return;
    try {
      await this.api.cancelarSaida(m.id);
      this.avisos.ok(`${m.nomeGuerra} voltou a concorrer.`);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  /** Remover de vez só faz sentido para quem nunca entrou em escala. */
  async remover(m: Militar) {
    if (!confirm(`Remover ${m.nomeGuerra} do cadastro?`)) return;
    try {
      await this.api.removerMilitar(m.id);
      this.avisos.ok('Militar removido do cadastro.');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  /**
   * Requisito 20: antiguidade dentro do posto, por arrasto.
   *
   * A lista reordenada é a **mesma que está na tela** — a do grupo, já sem quem
   * saiu da escala. Era aqui o defeito: o arrasto devolvia um índice da lista
   * visível e a conta era feita numa lista maior, que ainda tinha os antigos
   * militares. Com um deles no meio do posto, o arrasto mexia em outro nome ou
   * a gravação voltava recusada por "lista incompleta".
   */
  async aoSoltar(postoId: number, evento: CdkDragDrop<Militar[]>) {
    if (this.filtro().trim()) {
      this.avisos.atencao('Limpe o filtro antes de reordenar a antiguidade.');
      return;
    }
    const doPosto = [
      ...(this.grupos().find((g) => g.posto.id === postoId)?.militares ?? []),
    ];
    if (doPosto.length < 2) return;
    moveItemInArray(doPosto, evento.previousIndex, evento.currentIndex);
    this.militares.update((todos) =>
      todos.map((m) => {
        const i = doPosto.findIndex((x) => x.id === m.id);
        return i >= 0 ? { ...m, ordemAntiguidade: i + 1 } : m;
      }),
    );
    try {
      await this.api.ordenarMilitares(postoId, doPosto.map((m) => m.id));
      this.avisos.ok('Antiguidade atualizada.');
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
      await this.carregar();
    }
  }

  // ---------------------------------------------------------- importação
  abrirImportacao() {
    this.importando.set(true);
    this.relatorio.set(null);
    this.csv.set('');
    this.nomeArquivo.set('');
  }

  async escolherArquivo(evento: Event) {
    const entrada = evento.target as HTMLInputElement;
    const arquivo = entrada.files?.[0];
    if (!arquivo) return;
    this.nomeArquivo.set(arquivo.name);
    this.csv.set(await arquivo.text());
    await this.previa();
  }

  /**
   * Gera o modelo.csv para o brigada preencher. Vai com BOM e ponto e vírgula
   * porque é assim que o Excel em português abre o arquivo com os acentos
   * certos e já separado em colunas.
   */
  baixarModelo() {
    const postos = this.postos().filter((p) => p.ativo);
    const hoje = hojeYmd();
    const diasAtras = (n: number) => {
      const [a, m, d] = somarDias(hoje, -n).split('-');
      return `${d}/${m}/${a}`; // formato brasileiro, que é o que o Excel entende
    };
    const exemplos = postos
      .slice(0, 3)
      .map((p, i) => `${p.nome};NOME ${i + 1};1ª Cia;${diasAtras(3 + i * 2)};${diasAtras(8 + i * 3)};`);
    const linhas = [
      'Posto/Graduação;Nome de Guerra;Companhia;Última Escala Preta;Última Escala Vermelha;Última Escala Corrida',
      ...(exemplos.length ? exemplos : [`Capitão;NOME 1;Cmdo;${diasAtras(3)};${diasAtras(8)};`]),
    ];
    const conteudo = '\ufeff' + linhas.join('\r\n') + '\r\n';
    const blob = new Blob([conteudo], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modelo.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    this.avisos.ok(
      'modelo.csv baixado. Apague as linhas de exemplo antes de importar; as três últimas colunas são opcionais.',
    );
  }

  /** Nomes de posto que a importação aceita, para o brigada copiar. */
  nomesDePosto(): string {
    return this.postos().filter((p) => p.ativo).map((p) => p.nome).join(' · ');
  }

  async previa() {
    if (!this.csv().trim()) {
      this.avisos.atencao('Escolha um arquivo .csv primeiro.');
      return;
    }
    try {
      this.relatorio.set(await this.api.importarCsv(this.csv(), false));
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async confirmarImportacao() {
    try {
      const r = await this.api.importarCsv(this.csv(), true);
      this.avisos.ok(
        `Importação concluída: ${r.resumo.novos} novo(s), ${r.resumo.atualizados} atualizado(s).`,
      );
      this.importando.set(false);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  nomeDaFuncao(id: number) {
    return this.funcoes().find((f) => f.id === id)?.nome ?? '';
  }

  bloqueiosDe(m: Militar): string {
    const nomes = (m.funcoesBloqueadas ?? []).map((f) => f.nome);
    if (!nomes.length) return '';
    const total = this.funcoes().length;
    if (nomes.length === total) return 'não concorre a nenhum serviço';
    // Quando sobra pouca coisa, é mais claro dizer a que ele concorre.
    if (nomes.length > total - 3) {
      const concorre = this.funcoes().filter((f) => !nomes.includes(f.nome)).map((f) => f.nome);
      return `só concorre a: ${concorre.join(', ')}`;
    }
    return `não concorre a: ${nomes.join(', ')}`;
  }
}
