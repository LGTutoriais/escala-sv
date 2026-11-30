import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  Dispensa,
  Funcao,
  servicosDoMilitar as servicosAtivos,
  Militar,
  type OpcaoBusca,
  SeletorBusca,
  dataBr,
  hojeYmd,
} from '@escala/shared';
import { Api } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

type ModoFim = 'DIAS' | 'DATA';



interface Rascunho {
  id?: number;
  militarId: number | null;
  dataInicio: string;
  modo: ModoFim;
  dias: number;
  dataFim: string;
  motivo: string;
  /** Só volta à escala no dia seguinte ao da apresentação, que é em dia útil. */
  aguardaApresentacao: boolean;
  /** Também não tira serviço na véspera: quem viaja no dia anterior. */
  dispensaDiaAnterior: boolean;
  /** Lançar a mesma dispensa para vários militares de uma vez. */
  varios: boolean;
  selecionados: Record<number, boolean>;
}

@Component({
  selector: 'dispensas-pagina',
  imports: [FormsModule, SeletorBusca],
  templateUrl: './dispensas.pagina.html',
  styleUrl: './listas.scss',
})
export class DispensasPagina {
  private readonly api = inject(Api);
  readonly auth = inject(Auth);
  private readonly avisos = inject(Avisos);

  readonly dispensas = signal<Dispensa[]>([]);
  readonly militares = signal<Militar[]>([]);
  readonly carregando = signal(true);
  readonly soVigentes = signal(true);
  readonly editando = signal<Rascunho | null>(null);
  readonly busca = signal('');

  // Um filtro por coluna: com mais de cem dispensas, achar a de um militar ou
  // de um período na lista inteira era procurar com o olho.
  readonly fMilitar = signal('');
  readonly fPeriodo = signal('');
  readonly fMotivo = signal('');
  readonly fServico = signal('');
  readonly funcoes = signal<Funcao[]>([]);

  readonly dataBr = dataBr;

  /**
   * Serviços que o militar pode tirar hoje — só os que estão ligados. Um
   * serviço desligado (Aux Cb Gd fora de curso, plantão suspenso) não entra:
   * listá-lo daria a entender que ele concorre, e não concorre.
   */
  servicosDoMilitar(m: Militar | undefined | null): string[] {
    if (!m) return [];
    return servicosAtivos(m, this.funcoes()).map((f) => f.nome);
  }

  /** As linhas que passam pelos filtros de coluna. */
  readonly dispensasFiltradas = computed(() => {
    const semAcento = (t: string) =>
      t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const fm = semAcento(this.fMilitar().trim());
    const fp = semAcento(this.fPeriodo().trim());
    const fmo = semAcento(this.fMotivo().trim());
    const fs = semAcento(this.fServico().trim());
    return this.dispensas().filter((d) => {
      const militar = `${d.militar?.posto?.abreviacao ?? ''} ${d.militar?.nomeGuerra ?? ''} ${d.militar?.companhia ?? ''}`;
      const periodo = `${dataBr(d.dataInicio)} ${dataBr(d.dataFim)} ${d.dataInicio} ${d.dataFim}`;
      const servicos = this.servicosDoMilitar(d.militar).join(' ');
      return (
        (!fm || semAcento(militar).includes(fm)) &&
        (!fp || semAcento(periodo).includes(fp)) &&
        (!fmo || semAcento(d.motivo ?? '').includes(fmo)) &&
        (!fs || semAcento(servicos).includes(fs))
      );
    });
  });

  limparFiltros() {
    this.fMilitar.set('');
    this.fPeriodo.set('');
    this.fMotivo.set('');
    this.fServico.set('');
  }

  /** Esta retirada é de militar que o usuário pode alterar? */
  podeMexer(d: Dispensa): boolean {
    return this.auth.podeGerenciarMilitar(d.militar?.companhia, d.militar?.posto?.soGerenteEdita);
  }

  readonly temFiltro = computed(
    () => !!(this.fMilitar() || this.fPeriodo() || this.fMotivo() || this.fServico()),
  );

  /** Efetivo no formato do seletor com busca, para o cadastro da dispensa. */
  readonly opcoesMilitares = computed<OpcaoBusca[]>(() => [
    { valor: null, rotulo: '— escolha —' },
    ...this.militares()
      .filter((m) => m.ativo)
      .map((m) => ({
        valor: m.id,
        rotulo: `${m.posto?.abreviacao ?? ''} ${m.nomeGuerra}`.trim(),
        detalhe: m.companhia || undefined,
      })),
  ]);

  /** Companhias presentes no efetivo, para o atalho de selecionar tudo. */
  readonly companhias = computed(() => {
    const nomes = new Set<string>();
    for (const m of this.militares()) if (m.companhia?.trim()) nomes.add(m.companhia.trim());
    return [...nomes].sort((a, b) => a.localeCompare(b));
  });

  /** Efetivo filtrado pela busca do seletor múltiplo. */
  readonly militaresFiltrados = computed(() => {
    const termo = this.busca().trim().toLowerCase();
    const lista = this.militares().filter((m) => m.ativo);
    if (!termo) return lista;
    return lista.filter(
      (m) =>
        m.nomeGuerra.toLowerCase().includes(termo) ||
        (m.companhia ?? '').toLowerCase().includes(termo) ||
        (m.posto?.abreviacao ?? '').toLowerCase().includes(termo),
    );
  });

  readonly totalSelecionado = computed(() => {
    const r = this.editando();
    if (!r) return 0;
    return Object.values(r.selecionados).filter(Boolean).length;
  });

  /** A Visualização geral manda ?editar=<id> para abrir a retirada direto. */
  private readonly paraEditar = inject(ActivatedRoute).snapshot.queryParamMap.get('editar');

  constructor() {
    void this.carregar().then(async () => {
      const id = Number(this.paraEditar);
      if (!id) return;
      let alvo = this.dispensas().find((d) => d.id === id);
      if (!alvo) {
        // A retirada pode já ter terminado, e a lista começa só com as vigentes.
        this.soVigentes.set(false);
        await this.carregar();
        alvo = this.dispensas().find((d) => d.id === id);
      }
      if (alvo) this.editar(alvo);
      else this.avisos.atencao('Esta retirada não existe mais.');
    });
  }

  async carregar() {
    this.carregando.set(true);
    try {
      const [dispensas, militares, funcoes] = await Promise.all([
        this.api.dispensas(this.soVigentes()),
        this.api.militares(),
        this.api.funcoes(),
      ]);
      this.dispensas.set(dispensas);
      // Só quem esta pessoa pode retirar da escala entra nas listas: o
      // sargenteante responde pelos soldados da companhia dele, e de cabo para
      // cima quem altera é o gerente. O servidor recusa de todo jeito — a tela
      // não oferece para o pedido não nascer errado.
      this.militares.set(
        militares.filter((m) => this.auth.podeGerenciarMilitar(m.companhia, m.posto?.soGerenteEdita)),
      );
      this.funcoes.set(funcoes);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  async alternarVigentes(valor: boolean) {
    this.soVigentes.set(valor);
    await this.carregar();
  }

  nova() {
    this.busca.set('');
    this.editando.set({
      militarId: null,
      dataInicio: hojeYmd(),
      modo: 'DIAS',
      dias: 1,
      dataFim: hojeYmd(),
      motivo: '',
      aguardaApresentacao: false,
      dispensaDiaAnterior: false,
      varios: false,
      selecionados: {},
    });
  }

  editar(d: Dispensa) {
    this.busca.set('');
    this.editando.set({
      id: d.id,
      militarId: d.militarId,
      dataInicio: d.dataInicio,
      modo: 'DATA',
      dias: 1,
      dataFim: d.dataFim,
      motivo: d.motivo ?? '',
      aguardaApresentacao: !!d.aguardaApresentacao,
      dispensaDiaAnterior: !!d.dispensaDiaAnterior,
      // Edição é sempre de uma dispensa só.
      varios: false,
      selecionados: {},
    });
  }

  alternarMilitar(id: number, marcado: boolean) {
    const r = this.editando();
    if (!r) return;
    this.editando.set({ ...r, selecionados: { ...r.selecionados, [id]: marcado } });
  }

  /** Marca ou desmarca todos os militares de uma companhia de uma vez. */
  marcarCompanhia(companhia: string, marcado: boolean) {
    const r = this.editando();
    if (!r) return;
    const alvo = { ...r.selecionados };
    for (const m of this.militares()) {
      if (m.ativo && (m.companhia ?? '').trim() === companhia) alvo[m.id] = marcado;
    }
    this.editando.set({ ...r, selecionados: alvo });
  }

  /** Quantos militares da companhia já estão marcados. */
  marcadosDaCompanhia(companhia: string): number {
    const r = this.editando();
    if (!r) return 0;
    return this.militares().filter(
      (m) => m.ativo && (m.companhia ?? '').trim() === companhia && r.selecionados[m.id],
    ).length;
  }

  totalDaCompanhia(companhia: string): number {
    return this.militares().filter((m) => m.ativo && (m.companhia ?? '').trim() === companhia).length;
  }

  marcarFiltrados(marcado: boolean) {
    const r = this.editando();
    if (!r) return;
    const alvo = { ...r.selecionados };
    for (const m of this.militaresFiltrados()) alvo[m.id] = marcado;
    this.editando.set({ ...r, selecionados: alvo });
  }

  mudar<K extends keyof Rascunho>(campo: K, valor: Rascunho[K]) {
    const atual = this.editando();
    if (atual) this.editando.set({ ...atual, [campo]: valor });
  }

  /** Requisito 14: ou o número de dias, ou a data final — nunca os dois. */
  async salvar() {
    const r = this.editando();
    if (!r) return;

    // Campo numérico vazio chega como `null` e viraria 0 — o servidor recusaria
    // com mensagem técnica. Melhor dizer aqui o que falta.
    if (r.modo === 'DIAS' && !(Number(r.dias) > 0)) {
      this.avisos.atencao('Informe quantos dias ele fica fora da escala.');
      return;
    }
    if (r.modo !== 'DIAS' && !r.dataFim) {
      this.avisos.atencao('Informe até que dia ele fica fora da escala.');
      return;
    }

    // Período, comum aos dois modos.
    const periodo = {
      dataInicio: r.dataInicio,
      motivo: r.motivo,
      aguardaApresentacao: r.aguardaApresentacao,
      dispensaDiaAnterior: r.dispensaDiaAnterior,
      ...(r.modo === 'DIAS' ? { dias: Number(r.dias) } : { dataFim: r.dataFim }),
    };

    try {
      if (r.varios) {
        const ids = Object.entries(r.selecionados)
          .filter(([, marcado]) => marcado)
          .map(([id]) => Number(id));
        if (!ids.length) {
          this.avisos.atencao('Selecione ao menos um militar.');
          return;
        }
        const resultado = await this.api.criarDispensaLote({ militarIds: ids, ...periodo });
        this.avisos.ok(
          `${resultado.criadas} militar(es) retirado(s) da escala até ${dataBr(resultado.dataFim)}.` +
            this.textoLiberados(resultado),
        );
      } else {
        if (!r.militarId) {
          this.avisos.atencao('Escolha o militar.');
          return;
        }
        const corpo = { militarId: Number(r.militarId), ...periodo };
        const resultado = r.id
          ? await this.api.salvarDispensa(r.id, corpo)
          : await this.api.criarDispensa(corpo);
        this.avisos.ok('Retirada salva.' + this.textoLiberados(resultado));
        if (resultado?.avisoFolga) this.avisos.atencao(resultado.avisoFolga);
      }
      this.editando.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  /**
   * O que a retirada fez com os serviços que ele já tinha.
   *
   * Vale dizer em voz alta: o brigada acabou de lançar uma dispensa e a escala
   * do dia mudou sozinha. Sem isso, ele iria procurar o botão de gerar — ou
   * desconfiar que nada aconteceu.
   */
  private textoLiberados(r: { liberados?: number; dias?: string[] } | null | undefined): string {
    const quantos = r?.liberados ?? 0;
    if (!quantos) return ' Ele não tinha serviço marcado no período.';
    const dias = (r?.dias ?? []).map(dataBr).join(', ');
    return ` ${quantos} serviço(s) liberado(s)${dias ? ` (${dias})` : ''} e a vaga foi repreenchida.`;
  }

  async remover(d: Dispensa) {
    if (!confirm('Remover esta dispensa?')) return;
    try {
      await this.api.removerDispensa(d.id);
      this.avisos.ok('Retirada removida.');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  vigente(d: Dispensa): boolean {
    const hoje = hojeYmd();
    return d.dataInicio <= hoje && hoje <= d.dataFim;
  }

  duracao(d: Dispensa): number {
    const ms = new Date(d.dataFim + 'T00:00:00Z').getTime() - new Date(d.dataInicio + 'T00:00:00Z').getTime();
    return Math.round(ms / 86400000) + 1;
  }
}
