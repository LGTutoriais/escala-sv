import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  Alteracao,
  Funcao,
  Militar,
  type OpcaoBusca,
  Posto,
  SeletorBusca,
  servicosDoMilitar as servicosAtivos,
  TipoEscala,
  dataBr,
  hojeYmd,
} from '@escala/shared';
import { Api } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

const DIAS = [
  { n: 0, nome: 'dom' },
  { n: 1, nome: 'seg' },
  { n: 2, nome: 'ter' },
  { n: 3, nome: 'qua' },
  { n: 4, nome: 'qui' },
  { n: 5, nome: 'sex' },
  { n: 6, nome: 'sáb' },
];

/** Alcance: um militar, vários militares de uma vez, ou um posto inteiro. */
type Alcance = 'MILITAR' | 'VARIOS' | 'POSTO';

interface Rascunho {
  id?: number;
  alcance: Alcance;
  tipo: 'PROIBE' | 'PERMITE';
  militarId: number | null;
  militarIds: Record<number, boolean>;
  postoId: number | null;
  funcaoId: number | null;
  escalas: Record<TipoEscala, boolean>;
  diasSemana: Record<number, boolean>;
  dataInicio: string;
  modo: 'DIAS' | 'DATA' | 'SEM_PRAZO';
  dias: number;
  dataFim: string;
  motivo: string;
}

/**
 * Alterações excepcionais na disputa por serviço.
 *
 * O padrão do sistema é: todo militar ativo concorre a tudo o que o posto dele
 * prevê, nas duas escalas, em qualquer dia da semana. Esta tela é o lugar das
 * exceções com prazo — que na rotina do batalhão são frequentes.
 */
@Component({
  selector: 'alteracoes-pagina',
  imports: [FormsModule, SeletorBusca],
  templateUrl: './alteracoes.pagina.html',
  styleUrl: './listas.scss',
})
export class AlteracoesPagina {
  private readonly api = inject(Api);
  readonly auth = inject(Auth);
  private readonly avisos = inject(Avisos);

  readonly alteracoes = signal<Alteracao[]>([]);
  readonly militares = signal<Militar[]>([]);
  readonly postos = signal<Posto[]>([]);
  readonly funcoes = signal<Funcao[]>([]);
  readonly carregando = signal(true);
  readonly historico = signal(false);
  readonly editando = signal<Rascunho | null>(null);
  readonly marcadas = signal<Record<number, boolean>>({});

  readonly dataBr = dataBr;
  readonly DIAS = DIAS;
  /** As três escalas, para a linha de marcação no formulário. */
  readonly ESCALAS: TipoEscala[] = ['PRETA', 'VERMELHA', 'CORRIDA'];

  marcadaEscala(r: Rascunho, t: TipoEscala): boolean {
    return r.escalas[t];
  }

  // Um filtro por coluna do efetivo, como na tela de retirada.
  readonly fMilitar = signal('');
  readonly fCia = signal('');
  readonly fServico = signal('');

  constructor() {
    void this.carregar();
  }

  async carregar() {
    this.carregando.set(true);
    try {
      const [alteracoes, militares, postos, funcoes] = await Promise.all([
        this.api.alteracoes(this.historico()),
        this.api.militares(),
        this.api.postos(),
        this.api.funcoes(),
      ]);
      this.alteracoes.set(alteracoes);
      this.militares.set(militares);
      this.postos.set(postos);
      this.funcoes.set(funcoes);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  async alternarHistorico(valor: boolean) {
    this.historico.set(valor);
    await this.carregar();
  }

  // ------------------------------------------------------- efetivo e filtros
  private semAcento(t: string) {
    return (t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  /**
   * Serviços que o militar pode tirar hoje: os que a vaga do posto dele prevê
   * (ou que uma alteração libera), menos os que ele não concorre e os
   * impedidos. Serviço desligado não entra — anunciar o Auxiliar do Cabo da
   * Guarda fora de época de curso daria a entender que ele está na escala.
   */
  servicosDoMilitar(m: Militar): string[] {
    const hoje = hojeYmd();
    const vale = (a: Alteracao) =>
      a.dataInicio <= hoje &&
      (!a.dataFim || hoje <= a.dataFim) &&
      (a.militarId === m.id || a.postoId === m.postoId);
    const minhas = this.alteracoes().filter(vale);
    const proibicoes = minhas.filter((a) => a.tipo === 'PROIBE');
    return servicosAtivos(m, this.funcoes(), {
      liberadas: new Set(
        minhas
          .filter((a) => a.tipo === 'PERMITE' && a.funcaoId != null)
          .map((a) => a.funcaoId as number),
      ),
      impedidas: new Set(
        proibicoes.filter((a) => a.funcaoId != null).map((a) => a.funcaoId as number),
      ),
      impedeTudo: proibicoes.some((a) => a.funcaoId == null),
    }).map((f) => f.nome);
  }

  /**
   * Alteração é alteração: o sargenteante só marca os soldados da companhia
   * dele. A tabela continua mostrando o batalhão — ela serve para ver o que
   * cada um tira —, mas a caixa de marcar e o seletor só trazem os dele.
   */
  podeMexer(m: Militar): boolean {
    return this.auth.podeGerenciarMilitar(m.companhia, m.posto?.soGerenteEdita);
  }

  readonly efetivoFiltrado = computed(() => {
    const fm = this.semAcento(this.fMilitar().trim());
    const fc = this.semAcento(this.fCia().trim());
    const fs = this.semAcento(this.fServico().trim());
    return this.militares()
      .filter((m) => m.ativo)
      .filter((m) => {
        const quem = `${m.posto?.abreviacao ?? ''} ${m.nomeGuerra}`;
        const servicos = this.servicosDoMilitar(m).join(' ');
        return (
          (!fm || this.semAcento(quem).includes(fm)) &&
          (!fc || this.semAcento(m.companhia ?? '').includes(fc)) &&
          (!fs || this.semAcento(servicos).includes(fs))
        );
      });
  });

  readonly temFiltro = computed(() => !!(this.fMilitar() || this.fCia() || this.fServico()));

  limparFiltros() {
    this.fMilitar.set('');
    this.fCia.set('');
    this.fServico.set('');
  }

  /** As alterações em vigor de um militar, para a coluna de situação. */
  alteracoesDoMilitar(m: Militar): Alteracao[] {
    return this.alteracoes().filter(
      (a) => a.militarId === m.id || a.postoId === m.postoId,
    );
  }

  // ------------------------------------------------------------- seleção
  marcar(id: number, valor: boolean) {
    this.marcadas.update((s) => ({ ...s, [id]: valor }));
  }

  marcarTodosFiltrados(valor: boolean) {
    const novo: Record<number, boolean> = { ...this.marcadas() };
    // "Marcar todos" marca os que ele pode alterar; com um de fora na lista, o
    // lançamento em lote voltaria recusado inteiro.
    for (const m of this.efetivoFiltrado()) {
      if (this.podeMexer(m)) novo[m.id] = valor;
    }
    this.marcadas.set(novo);
  }

  readonly idsMarcados = computed(() =>
    Object.entries(this.marcadas())
      .filter(([, v]) => v)
      .map(([k]) => Number(k)),
  );

  limparSelecao() {
    this.marcadas.set({});
  }

  // --------------------------------------------------------------- edição
  private rascunhoBase(alcance: Alcance): Rascunho {
    return {
      alcance,
      tipo: 'PROIBE',
      militarId: null,
      militarIds: {},
      postoId: null,
      funcaoId: null,
      escalas: { PRETA: false, VERMELHA: false, CORRIDA: false },
      diasSemana: {},
      dataInicio: hojeYmd(),
      modo: 'DIAS',
      dias: 14,
      dataFim: '',
      motivo: '',
    };
  }

  nova(alcance: Alcance = 'MILITAR') {
    this.editando.set(this.rascunhoBase(alcance));
  }

  /** Abre o formulário já com os militares marcados na tabela. */
  novaParaMarcados() {
    const ids = this.idsMarcados();
    if (!ids.length) {
      this.avisos.atencao('Marque ao menos um militar na tabela.');
      return;
    }
    const r = this.rascunhoBase('VARIOS');
    r.militarIds = Object.fromEntries(ids.map((id) => [id, true]));
    this.editando.set(r);
  }

  editar(a: Alteracao) {
    const r = this.rascunhoBase(a.postoId != null ? 'POSTO' : 'MILITAR');
    this.editando.set({
      ...r,
      id: a.id,
      tipo: a.tipo,
      militarId: a.militarId,
      postoId: a.postoId,
      funcaoId: a.funcaoId,
      escalas: {
        PRETA: a.escalas.includes('PRETA'),
        VERMELHA: a.escalas.includes('VERMELHA'),
        CORRIDA: a.escalas.includes('CORRIDA'),
      },
      diasSemana: Object.fromEntries(a.diasSemana.map((d) => [d, true])),
      dataInicio: a.dataInicio,
      modo: a.dataFim ? 'DATA' : 'SEM_PRAZO',
      dataFim: a.dataFim ?? '',
      motivo: a.motivo,
    });
  }

  mudar<K extends keyof Rascunho>(campo: K, valor: Rascunho[K]) {
    this.editando.update((r) => (r ? { ...r, [campo]: valor } : r));
  }

  alternarEscala(tipo: TipoEscala) {
    this.editando.update((r) =>
      r ? { ...r, escalas: { ...r.escalas, [tipo]: !r.escalas[tipo] } } : r,
    );
  }

  alternarDia(n: number) {
    this.editando.update((r) =>
      r ? { ...r, diasSemana: { ...r.diasSemana, [n]: !r.diasSemana[n] } } : r,
    );
  }

  alternarMilitarNoLote(id: number) {
    this.editando.update((r) =>
      r ? { ...r, militarIds: { ...r.militarIds, [id]: !r.militarIds[id] } } : r,
    );
  }

  readonly quantosNoLote = computed(
    () => Object.values(this.editando()?.militarIds ?? {}).filter(Boolean).length,
  );

  readonly opcoesMilitares = computed<OpcaoBusca[]>(() => [
    { valor: null, rotulo: '— escolha o militar —' },
    ...this.militares()
      .filter((m) => m.ativo)
      .filter((m) => this.podeMexer(m))
      .map((m) => ({
        valor: m.id,
        rotulo: `${m.posto?.abreviacao ?? ''} ${m.nomeGuerra}`.trim(),
        detalhe: m.companhia || undefined,
      })),
  ]);

  readonly opcoesPostos = computed<OpcaoBusca[]>(() => [
    { valor: null, rotulo: '— escolha o posto —' },
    ...this.postos().map((p) => ({
      valor: p.id,
      rotulo: p.abreviacao,
      detalhe: p.nome,
    })),
  ]);

  readonly opcoesFuncoes = computed<OpcaoBusca[]>(() => {
    const r = this.editando();
    const todos = { valor: null, rotulo: 'todos os serviços' };
    const lista = this.funcoes()
      .filter((f) => f.ativo)
      .map((f) => ({ valor: f.id, rotulo: f.nome }));
    // Liberar "todos os serviços" tornaria a restrição de posto sem efeito, e o
    // servidor recusa — então a opção não é oferecida para PERMITE.
    return r?.tipo === 'PERMITE' ? lista : [todos, ...lista];
  });

  async salvar() {
    const r = this.editando();
    if (!r) return;

    if (r.modo === 'DIAS' && !(Number(r.dias) > 0)) {
      this.avisos.atencao('Informe por quantos dias a alteração vale.');
      return;
    }
    if (r.modo === 'DATA' && !r.dataFim) {
      this.avisos.atencao('Informe até que dia a alteração vale.');
      return;
    }
    const escalas = (Object.keys(r.escalas) as TipoEscala[]).filter((t) => r.escalas[t]);
    const diasSemana = Object.entries(r.diasSemana)
      .filter(([, v]) => v)
      .map(([k]) => Number(k));
    const prazo =
      r.modo === 'SEM_PRAZO'
        ? { semPrazo: true }
        : r.modo === 'DIAS'
          ? { dias: r.dias }
          : { dataFim: r.dataFim };
    const comum = {
      tipo: r.tipo,
      funcaoId: r.funcaoId,
      escalas,
      diasSemana,
      dataInicio: r.dataInicio,
      motivo: r.motivo.trim(),
      ...prazo,
    };

    try {
      if (r.alcance === 'VARIOS') {
        const ids = Object.entries(r.militarIds)
          .filter(([, v]) => v)
          .map(([k]) => Number(k));
        if (!ids.length) {
          this.avisos.atencao('Marque ao menos um militar.');
          return;
        }
        const res = await this.api.criarAlteracoesEmLote({ ...comum, militarIds: ids });
        this.avisos.ok(`${res.criadas} alteração(ões) lançada(s).`);
        this.limparSelecao();
      } else if (r.alcance === 'POSTO') {
        if (!r.postoId) {
          this.avisos.atencao('Escolha o posto.');
          return;
        }
        await this.api.criarAlteracao({ ...comum, postoId: r.postoId });
        this.avisos.ok('Alteração lançada para o posto inteiro.');
      } else {
        if (!r.militarId) {
          this.avisos.atencao('Escolha o militar.');
          return;
        }
        const corpo = { ...comum, militarId: r.militarId };
        if (r.id) await this.api.salvarAlteracao(r.id, corpo);
        else await this.api.criarAlteracao(corpo);
        this.avisos.ok('Alteração salva.');
      }
      this.editando.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async remover(a: Alteracao) {
    const quem = a.nomeGuerra ?? `todos os ${a.postoAbrev}`;
    if (!confirm(`Remover a alteração de ${quem}?`)) return;
    try {
      await this.api.removerAlteracao(a.id);
      this.avisos.ok('Alteração removida.');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  /** "não tira Sentinela · vermelha · seg a qui · até 30/11/2026" */
  resumo(a: Alteracao): string {
    const partes: string[] = [];
    partes.push(a.tipo === 'PROIBE' ? 'não tira' : 'passa a tirar');
    partes.push(a.funcaoNome ?? 'qualquer serviço');
    if (a.escalas.length) partes.push(a.escalas.map((e) => e.toLowerCase()).join(' e '));
    if (a.diasSemana.length) {
      partes.push(a.diasSemana.map((d) => DIAS[d].nome).join(', '));
    }
    partes.push(a.dataFim ? `até ${dataBr(a.dataFim)}` : 'sem prazo');
    return partes.join(' · ');
  }
}
