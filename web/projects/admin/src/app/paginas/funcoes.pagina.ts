import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  Companhia,
  dataBr,
  diaDaSemana,
  Funcao,
  hojeYmd,
  Militar,
  nomeDoMes,
  somarDias,
  PreferenciaAntiguidade,
  Posto,
  SistemaFuncao,
  type PeriodoFuncao,
  Vaga,
} from '@escala/shared';
import { Api } from '../nucleo/api';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

interface LinhaVaga extends Vaga {
  /** Chave só da tela, para o @for não se perder ao reordenar. */
  chave: number;
}

@Component({
  selector: 'funcoes-pagina',
  imports: [FormsModule, DragDropModule, RouterLink],
  templateUrl: './funcoes.pagina.html',
  styleUrl: './listas.scss',
})
export class FuncoesPagina {
  private readonly api = inject(Api);
  private readonly avisos = inject(Avisos);

  readonly funcoes = signal<Funcao[]>([]);
  readonly postos = signal<Posto[]>([]);
  readonly militares = signal<Militar[]>([]);
  readonly carregando = signal(true);

  readonly editando = signal<Partial<Funcao> | null>(null);
  readonly vagasDe = signal<Funcao | null>(null);

  // --------------------------------------------- dias de serviço eventual
  readonly diasDe = signal<Funcao | null>(null);
  readonly soDiasMarcados = signal(false);
  readonly diasMarcados = signal<string[]>([]);
  readonly mesDias = signal(hojeYmd().slice(0, 7));
  readonly nomeDoMes = nomeDoMes;
  readonly diasDaSemana = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

  /** Períodos que ligam ou desligam o serviço; editados no mesmo modal. */
  readonly linhasPeriodo = signal<(PeriodoFuncao & { chave: number })[]>([]);
  private proximaChavePeriodo = 0;
  readonly linhasVaga = signal<LinhaVaga[]>([]);

  // ------------------------------------------- quem concorre, em lote
  readonly concorrentesDe = signal<Funcao | null>(null);
  readonly concorre = signal<Record<number, boolean>>({});
  readonly filtroBusca = signal('');
  readonly filtroPosto = signal<number | 'todos'>('todos');
  readonly filtroCia = signal<string>('todas');
  readonly soPostosPrevistos = signal(true);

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

  /** Efetivo exibido no seletor, conforme os filtros. */
  readonly militaresFiltrados = computed(() => {
    const f = this.concorrentesDe();
    const termo = this.filtroBusca().trim().toLowerCase();
    const posto = this.filtroPosto();
    const cia = this.filtroCia();
    const previstos = new Set((f?.vagas ?? []).flatMap((v) => v.postoIds ?? []));

    return this.militares()
      .filter((m) => m.ativo)
      .filter((m) => !this.soPostosPrevistos() || !previstos.size || previstos.has(m.postoId))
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

  readonly totalConcorrendo = computed(
    () => Object.values(this.concorre()).filter(Boolean).length,
  );

  /** Quantos dos que estão aparecendo na lista estão marcados. */
  readonly listadosConcorrendo = computed(() => {
    const mapa = this.concorre();
    return this.militaresFiltrados().filter((m) => mapa[m.id]).length;
  });

  readonly totalAtivos = computed(() => this.militares().filter((m) => m.ativo).length);

  constructor() {
    void this.carregar();
  }

  async carregar() {
    this.carregando.set(true);
    try {
      const [funcoes, postos, militares, companhias] = await Promise.all([
        this.api.funcoes(),
        this.api.postos(),
        this.api.militares(),
        this.api.companhias(),
      ]);
      this.funcoes.set(funcoes);
      this.postos.set(postos);
      this.militares.set(militares);
      this.companhiasCadastradas.set(companhias);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  novo() {
    this.editando.set({
      nome: '',
      sistema: 'PRETA_VERMELHA',
      ativo: true,
      exigeHabilitacao: false,
      preferenciaAntiguidade: 'INDIFERENTE',
      intervaloMinimo: null,
      maisAntigoQueFuncaoId: null,
      contaFolga: true,
      rotuloBI: '',
      secaoBI: 'INTERNA',
      mostrarVazioBI: false,
      ordemBI: 0,
    });
  }

  editar(f: Funcao) {
    this.editando.set({ ...f });
  }

  /** As outras funções, para escolher o par de hierarquia sem se apontar. */
  readonly outrasFuncoes = computed(() => {
    const atual = this.editando()?.id;
    return this.funcoes().filter((f) => f.id !== atual);
  });

  /** Nome da função subordinada, para o resumo da lista. */
  nomeDaFuncao(id: number | null | undefined): string {
    return this.funcoes().find((f) => f.id === id)?.nome ?? '';
  }

  mudar(campo: keyof Funcao, valor: unknown) {
    const atual = this.editando();
    if (atual) this.editando.set({ ...atual, [campo]: valor });
  }

  async salvar() {
    const f = this.editando();
    if (!f?.nome?.trim()) {
      this.avisos.atencao('Informe o nome da função.');
      return;
    }
    const corpo = {
      nome: f.nome.trim(),
      sistema: (f.sistema ?? 'PRETA_VERMELHA') as SistemaFuncao,
      ativo: f.ativo ?? true,
      exigeHabilitacao: f.exigeHabilitacao ?? false,
      contaFolga: f.contaFolga ?? true,
      preferenciaAntiguidade: (f.preferenciaAntiguidade ?? 'INDIFERENTE') as PreferenciaAntiguidade,
      // Vazio volta para o valor geral dos parâmetros.
      intervaloMinimo:
        f.intervaloMinimo === null || f.intervaloMinimo === undefined || String(f.intervaloMinimo) === ''
          ? null
          : Number(f.intervaloMinimo),
      maisAntigoQueFuncaoId: f.maisAntigoQueFuncaoId ?? null,
    };
    try {
      if (f.id) await this.api.salvarFuncao(f.id, corpo);
      else await this.api.criarFuncao(corpo);
      this.avisos.ok('Função salva.');
      this.editando.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async remover(f: Funcao) {
    if (!confirm(`Remover a função "${f.nome}"?`)) return;
    try {
      await this.api.removerFuncao(f.id);
      this.avisos.ok('Função removida.');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async aoSoltar(evento: CdkDragDrop<Funcao[]>) {
    const lista = [...this.funcoes()];
    moveItemInArray(lista, evento.previousIndex, evento.currentIndex);
    this.funcoes.set(lista);
    try {
      await this.api.ordenarFuncoes(lista.map((f) => f.id));
      this.avisos.ok('Ordem das funções atualizada.');
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
      await this.carregar();
    }
  }

  /**
   * Requisito 13: quantos militares entram por dia nesta função. A quantidade é
   * da função, não do posto — sentinela são 9, e os postos marcados dizem quem
   * pode preencher esses 9 (Sd EV, Sd EP ou os dois), o que muda conforme a
   * época do ano. A mesma função ainda pode ser repartida entre companhias — é
   * o "2 a cargo da 2ª Cia e 3 a cargo da 1ª Cia".
   */
  abrirVagas(f: Funcao) {
    this.vagasDe.set(f);
    const existentes = (f.vagas ?? []).map((v, i) => ({
      ...v,
      postoIds: [...(v.postoIds ?? [])],
      companhia: v.companhia ?? '',
      rotulo: v.rotulo ?? '',
      chave: i,
    }));
    this.proximaChave = existentes.length;
    // Função ainda sem vagas abre com uma linha em branco, para não parecer travada.
    this.linhasVaga.set(existentes.length ? existentes : [this.linhaNova()]);
  }

  private proximaChave = 0;

  private linhaNova(): LinhaVaga {
    return {
      chave: this.proximaChave++,
      postoIds: [],
      companhia: '',
      rotulo: '',
      qtdPreta: 0,
      qtdVermelha: 0,
      qtdCorrida: 0,
    };
  }

  /** Marca ou desmarca um posto como elegível, sem tocar na quantidade. */
  alternarPosto(chave: number, postoId: number) {
    this.linhasVaga.update((l) =>
      l.map((x) =>
        x.chave === chave
          ? {
              ...x,
              postoIds: x.postoIds.includes(postoId)
                ? x.postoIds.filter((id) => id !== postoId)
                : [...x.postoIds, postoId].sort((a, b) => a - b),
            }
          : x,
      ),
    );
  }

  adicionarVaga() {
    this.linhasVaga.update((l) => [...l, this.linhaNova()]);
  }

  removerVaga(chave: number) {
    this.linhasVaga.update((l) => l.filter((x) => x.chave !== chave));
  }

  mudarVaga(chave: number, campo: keyof LinhaVaga, valor: unknown) {
    const numerico = campo === 'qtdPreta' || campo === 'qtdVermelha' || campo === 'qtdCorrida';
    const valorFinal = numerico ? Math.max(0, Math.min(200, Number(valor) || 0)) : valor;
    this.linhasVaga.update((l) =>
      l.map((x) => (x.chave === chave ? { ...x, [campo]: valorFinal } : x)),
    );
  }

  nomeDoPosto(id: number): string {
    const p = this.postos().find((x) => x.id === id);
    return p ? `${p.abreviacao} — ${p.nome}${p.ativo ? '' : ' (inativo)'}` : '';
  }

  async salvarVagas() {
    const f = this.vagasDe();
    if (!f) return;
    const linhas = this.linhasVaga();
    // O backend também confere, mas avisar aqui evita a ida e volta.
    const chaves = linhas.map(
      (v) => `${[...v.postoIds].sort((a, b) => a - b).join('-')}:${(v.companhia ?? '').trim().toLowerCase()}`,
    );
    const repetida = chaves.find((c, i) => chaves.indexOf(c) !== i);
    if (repetida !== undefined) {
      this.avisos.atencao('Há duas linhas com os mesmos postos e a mesma companhia.');
      return;
    }
    const comQuantidade = linhas.filter(
      (v) => v.qtdPreta + v.qtdVermelha + v.qtdCorrida > 0,
    );
    const semPosto = comQuantidade.find((v) => !v.postoIds.length);
    if (semPosto) {
      this.avisos.atencao('Há uma linha com quantidade mas sem nenhum posto marcado.');
      return;
    }
    try {
      await this.api.salvarVagas(
        f.id,
        linhas.map(({ postoIds, companhia, rotulo, qtdPreta, qtdVermelha, qtdCorrida }) => ({
          postoIds,
          companhia: (companhia ?? '').trim(),
          rotulo: (rotulo ?? '').trim(),
          qtdPreta,
          qtdVermelha,
          qtdCorrida,
        })),
      );
      this.avisos.ok('Vagas salvas.');
      this.vagasDe.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  // ------------------------------------------- quem concorre, em lote
  abrirConcorrentes(f: Funcao) {
    this.concorrentesDe.set(f);
    this.filtroBusca.set('');
    this.filtroPosto.set('todos');
    this.filtroCia.set('todas');
    this.soPostosPrevistos.set((f.vagas ?? []).length > 0);
    // Bloqueio é exceção: quem não está bloqueado, concorre.
    const mapa: Record<number, boolean> = {};
    for (const m of this.militares()) {
      const bloqueado = (m.funcoesBloqueadas ?? []).some((b) => b.id === f.id);
      mapa[m.id] = !bloqueado;
    }
    this.concorre.set(mapa);
  }

  alternarConcorrente(militarId: number, marcado: boolean) {
    this.concorre.update((c) => ({ ...c, [militarId]: marcado }));
  }

  marcarListados(marcado: boolean) {
    const alvo = { ...this.concorre() };
    for (const m of this.militaresFiltrados()) alvo[m.id] = marcado;
    this.concorre.set(alvo);
  }

  async salvarConcorrentes() {
    const f = this.concorrentesDe();
    if (!f) return;
    const mapa = this.concorre();
    const concorrem: number[] = [];
    const naoConcorrem: number[] = [];
    for (const m of this.militares()) {
      (mapa[m.id] ? concorrem : naoConcorrem).push(m.id);
    }
    try {
      await this.api.salvarConcorrentes(f.id, concorrem, naoConcorrem);
      this.avisos.ok(
        `${concorrem.length} militar(es) concorrem a ${f.nome}. Gere a escala de novo para valer.`,
      );
      this.concorrentesDe.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  /** Quantos militares concorrem hoje a esta função, para mostrar na lista. */
  resumoConcorrentes(f: Funcao): string {
    const ativos = this.militares().filter((m) => m.ativo);
    const previstos = new Set((f.vagas ?? []).flatMap((v) => v.postoIds ?? []));
    const doPosto = previstos.size ? ativos.filter((m) => previstos.has(m.postoId)) : ativos;
    const concorrendo = doPosto.filter(
      (m) => !(m.funcoesBloqueadas ?? []).some((b) => b.id === f.id),
    ).length;
    if (!doPosto.length) return '';
    return `${concorrendo} de ${doPosto.length} concorrem`;
  }

  /** Intervalo mostrado na lista: o próprio da função, ou o geral. */
  textoIntervalo(f: Funcao): string | null {
    return f.intervaloMinimo === null || f.intervaloMinimo === undefined
      ? null
      : `${f.intervaloMinimo} dia(s) de intervalo`;
  }

  /**
   * Em quais dias um serviço de ocorrência eventual acontece.
   *
   * Serviço externo cai em poucas datas do mês. Deixar o sistema escalar todo
   * dia e o brigada apagar o resto é trabalho repetido, então aqui ele marca
   * os dias no calendário e só neles alguém é escalado.
   */
  abrirDias(f: Funcao) {
    this.diasDe.set(f);
    this.soDiasMarcados.set(!!f.somenteDiasMarcados);
    this.diasMarcados.set([...(f.dias ?? [])]);
    // Abre no mês do primeiro dia futuro marcado; sem nenhum, no mês corrente.
    const hoje = hojeYmd();
    const proximo = [...(f.dias ?? [])].sort().find((d) => d >= hoje);
    this.mesDias.set((proximo ?? f.dias?.[0] ?? hoje).slice(0, 7));
    this.linhasPeriodo.set(
      (f.periodos ?? []).map((p, i) => ({ ...p, motivo: p.motivo ?? '', chave: i })),
    );
    this.proximaChavePeriodo = (f.periodos ?? []).length;
  }

  fecharDias() {
    this.diasDe.set(null);
  }

  // ------------------------------------- períodos que ligam/desligam o serviço
  adicionarPeriodo(tipo: 'SUSPENSO' | 'SOMENTE') {
    const hoje = hojeYmd();
    this.linhasPeriodo.update((l) => [
      ...l,
      {
        chave: this.proximaChavePeriodo++,
        tipo,
        dataInicio: hoje,
        dataFim: somarDias(hoje, 13),
        motivo: '',
      },
    ]);
  }

  removerPeriodo(chave: number) {
    this.linhasPeriodo.update((l) => l.filter((p) => p.chave !== chave));
  }

  mudarPeriodo<K extends keyof PeriodoFuncao>(chave: number, campo: K, valor: PeriodoFuncao[K]) {
    this.linhasPeriodo.update((l) =>
      l.map((p) => (p.chave === chave ? { ...p, [campo]: valor } : p)),
    );
  }

  readonly temPeriodoSomente = computed(() =>
    this.linhasPeriodo().some((p) => p.tipo === 'SOMENTE'),
  );

  mudarMesDias(delta: number) {
    const [ano, mes] = this.mesDias().split('-').map(Number);
    const d = new Date(Date.UTC(ano, mes - 1 + delta, 1));
    this.mesDias.set(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }

  /** Células da grade: nulos no começo para o dia 1 cair no dia da semana certo. */
  readonly celulasDoMes = computed<(string | null)[]>(() => {
    const mes = this.mesDias();
    const [ano, m] = mes.split('-').map(Number);
    const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();
    const celulas: (string | null)[] = [];
    for (let i = 0; i < diaDaSemana(`${mes}-01`); i++) celulas.push(null);
    for (let d = 1; d <= ultimo; d++) celulas.push(`${mes}-${String(d).padStart(2, '0')}`);
    while (celulas.length % 7 !== 0) celulas.push(null);
    return celulas;
  });

  readonly diasDoMesAberto = computed(() =>
    this.diasMarcados()
      .filter((d) => d.startsWith(this.mesDias()))
      .sort(),
  );

  /** "3, 10, 17 e 24" — como o brigada leria em voz alta. */
  listaDoMes(): string {
    const numeros = this.diasDoMesAberto().map((d) => String(+d.slice(8)));
    if (numeros.length <= 1) return numeros.join('');
    return `${numeros.slice(0, -1).join(', ')} e ${numeros[numeros.length - 1]}`;
  }

  ehFimDeSemana(data: string): boolean {
    const d = diaDaSemana(data);
    return d === 0 || d === 6;
  }

  alternarDia(data: string) {
    this.diasMarcados.update((l) =>
      l.includes(data) ? l.filter((d) => d !== data) : [...l, data].sort(),
    );
  }

  limparMes() {
    const mes = this.mesDias();
    this.diasMarcados.update((l) => l.filter((d) => !d.startsWith(mes)));
  }

  async salvarDias() {
    const f = this.diasDe();
    if (!f) return;
    const periodos = this.linhasPeriodo();
    const invertido = periodos.find((p) => p.dataFim < p.dataInicio);
    if (invertido) {
      this.avisos.atencao('Há um período que termina antes de começar.');
      return;
    }
    try {
      await this.api.salvarDiasDaFuncao(f.id, this.soDiasMarcados(), this.diasMarcados());
      await this.api.salvarPeriodosDaFuncao(
        f.id,
        periodos.map(({ tipo, dataInicio, dataFim, motivo }) => ({
          tipo,
          dataInicio,
          dataFim,
          motivo: (motivo ?? '').trim(),
        })),
      );
      this.avisos.ok('Salvo. Gere a escala de novo para valer.');
      this.diasDe.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  /** Selo da lista: "só em dias marcados · 4 à frente" */
  resumoDias(f: Funcao): string {
    const dias = f.dias ?? [];
    const somente = (f.periodos ?? []).filter((p) => p.tipo === 'SOMENTE');
    if (!dias.length && somente.length) {
      return `só em ${somente.length} período(s)`;
    }
    if (!dias.length) return 'sem dia marcado: não ocorre';
    const hoje = hojeYmd();
    const futuros = dias.filter((d) => d >= hoje).length;
    return futuros
      ? `só em dias marcados · ${futuros} à frente`
      : 'só em dias marcados · nenhum à frente';
  }

  /** Selo da lista para períodos que desligam o serviço. */
  resumoPeriodos(f: Funcao): string {
    const hoje = hojeYmd();
    const sus = (f.periodos ?? []).filter((p) => p.tipo === 'SUSPENSO');
    const agora = sus.find((p) => p.dataInicio <= hoje && hoje <= p.dataFim);
    if (agora) return `suspenso até ${dataBr(agora.dataFim)}`;
    const futuro = sus.filter((p) => p.dataInicio > hoje).sort((a, b) => a.dataInicio.localeCompare(b.dataInicio))[0];
    return futuro ? `suspensão marcada para ${dataBr(futuro.dataInicio)}` : '';
  }

  /** Resumo das vagas para a lista: "1/1 Sd EP · 9 Sd EP / Sd EV (2ª Cia)" */
  resumoVagas(f: Funcao): string {
    if (!f.vagas?.length) return 'sem vagas definidas';
    const nome = (id: number) => this.postos().find((p) => p.id === id)?.abreviacao ?? '?';
    return f.vagas
      .map((v) => {
        // Linha por dia da semana tem cota única e os dias em que vale; a
        // antiga tem uma cota por tipo de dia.
        const quantidade = v.diasSemana?.length
          ? `${v.qtd ?? 0} ${this.diasCurtos(v.diasSemana)}`
          : f.sistema === 'CORRIDA'
            ? `${v.qtdCorrida}`
            : `${v.qtdPreta}/${v.qtdVermelha}`;
        const quem = (v.postoIds ?? []).map(nome).join(' / ') || 'nenhum posto marcado';
        const dono = v.companhia ? ` (${v.companhia})` : '';
        return `${quantidade} ${quem}${dono}`;
      })
      .join(' · ');
  }

  /** "seg,qua,sex" — para o resumo caber numa linha. */
  diasCurtos(dias: number[]): string {
    const nomes = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
    return [...dias].sort((a, b) => a - b).map((d) => nomes[d] ?? '?').join(',');
  }

  /** A função usa cota por dia da semana? Então a janela de Vagas não edita. */
  porDiaDaSemana(f: Funcao | null | undefined): boolean {
    return !!(f?.vagas ?? []).some((v) => v.diasSemana?.length);
  }
}
