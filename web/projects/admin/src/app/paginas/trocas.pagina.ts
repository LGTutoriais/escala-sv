import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  DiaDaEscala,
  Escalado,
  Troca,
  TrocaEmVigor,
  dataBr,
  dataHoraBr,
  hojeYmd,
  somarDias,
} from '@escala/shared';
import { Api } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

interface LadoEscolhido {
  data: string;
  dia: DiaDaEscala | null;
  escalacaoId: number | null;
  carregando: boolean;
}

@Component({
  selector: 'trocas-pagina',
  imports: [FormsModule, RouterLink],
  templateUrl: './trocas.pagina.html',
  styleUrl: './trocas.pagina.scss',
})
export class TrocasPagina {
  private readonly api = inject(Api);
  private readonly avisos = inject(Avisos);
  readonly auth = inject(Auth);

  readonly trocas = signal<Troca[]>([]);
  /**
   * Trocas que estão valendo na escala. A lista de pedidos acima só mostra o
   * que passou pelo fluxo de solicitação; uma troca lançada direto na edição
   * do dia não cria pedido e, antes disto, não aparecia em lugar nenhum.
   */
  readonly emVigor = signal<TrocaEmVigor[]>([]);
  readonly filtroVigor = signal('');
  readonly carregando = signal(true);
  /** Parâmetro aberto para o acerto do começo de uso; a tela avisa. */
  readonly trocaRetroativa = signal(false);
  readonly propondo = signal(false);
  readonly salvando = signal(false);

  readonly ladoA = signal<LadoEscolhido>({ data: hojeYmd(), dia: null, escalacaoId: null, carregando: false });
  readonly ladoB = signal<LadoEscolhido>({ data: hojeYmd(), dia: null, escalacaoId: null, carregando: false });
  readonly justificativa = signal('');
  readonly respondendo = signal<{ id: number; aceitar: boolean; resposta: string } | null>(null);

  readonly dataBr = dataBr;
  readonly dataHoraBr = dataHoraBr;

  /**
   * Esta página é só das trocas **diretas** — dois militares de dias diferentes
   * trocando de lugar. A simples (um assume o serviço do outro) tem página
   * própria, porque o que se preenche é outra coisa: lá é um serviço e um
   * militar, aqui são dois serviços.
   */
  readonly minhas = computed(() => this.trocas().filter((t) => t.tipo === 'DIRETA'));
  readonly pendentes = computed(() =>
    this.minhas().filter((t) => t.status === 'PENDENTE' || t.status === 'AGUARDANDO_GERENTE'),
  );
  readonly aguardandoVoce = computed(() => this.minhas().filter((t) => t.aguardandoVoce));

  /** Em que degrau o pedido está, em uma frase. */
  rotuloDoStatus(t: Troca): string {
    if (t.status === 'PENDENTE') return 'esperando o outro lado';
    if (t.status === 'AGUARDANDO_GERENTE') return 'com os dois aceites, esperando o gerente';
    if (t.status === 'ACEITA') return 'aceita e aplicada';
    if (t.status === 'RECUSADA') return 'recusada';
    return 'cancelada';
  }

  constructor() {
    void this.carregar();
  }

  async carregar() {
    this.carregando.set(true);
    try {
      this.trocaRetroativa.set((await this.api.config())['trocaRetroativa'] === 'true');
      const [pedidos, vigor] = await Promise.all([
        this.api.trocas(),
        this.api.trocasEmVigor(),
      ]);
      this.trocas.set(pedidos);
      this.emVigor.set(vigor);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  /** Busca por militar, função ou data na lista de trocas em vigor. */
  readonly vigorFiltrado = computed(() => {
    const semAcento = (t: string) =>
      t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const termo = semAcento(this.filtroVigor().trim());
    if (!termo) return this.emVigor();
    return this.emVigor().filter((t) =>
      semAcento(`${t.quemTira} ${t.titular} ${t.funcao} ${t.companhia} ${dataBr(t.data)} ${t.data}`)
        .includes(termo),
    );
  });

  /**
   * As trocas em vigor **em par**: dois serviços que trocaram entre si.
   *
   * Cada lado é uma escalação, e o par se reconhece pela relação cruzada —
   * quem tira de um é o titular da folga do outro. Troca simples (um assume o
   * serviço de outro, sem devolver) não forma par e aparece na página de troca
   * simples, que é de onde ela sai.
   */
  readonly paresEmVigor = computed(() => {
    const linhas = this.vigorFiltrado();
    const usadas = new Set<number>();
    const pares: { a: TrocaEmVigor; b: TrocaEmVigor }[] = [];
    for (const a of linhas) {
      if (usadas.has(a.escalacaoId)) continue;
      const b = linhas.find(
        (x) =>
          !usadas.has(x.escalacaoId) &&
          x.escalacaoId !== a.escalacaoId &&
          x.quemTiraId === a.titularId &&
          x.titularId === a.quemTiraId,
      );
      if (!b) continue;
      usadas.add(a.escalacaoId);
      usadas.add(b.escalacaoId);
      // O par sai em ordem de data: "Dia 1" é o primeiro do calendário.
      pares.push(a.data <= b.data ? { a, b } : { a: b, b: a });
    }
    return pares;
  });

  /** O serviço do par: um nome quando é o mesmo dos dois lados. */
  servicoDoPar(p: { a: TrocaEmVigor; b: TrocaEmVigor }): string {
    return p.a.funcao === p.b.funcao ? p.a.funcao : `${p.a.funcao} / ${p.b.funcao}`;
  }

  /** Desfaz as duas pontas de uma troca direta. */
  async desfazerPar(p: { a: TrocaEmVigor; b: TrocaEmVigor }) {
    if (
      !confirm(
        `Desfazer a troca entre ${p.a.quemTira} (${dataBr(p.a.data)}) e ${p.b.quemTira} ` +
          `(${dataBr(p.b.data)})? A folga de cada dia volta para quem está escalado nele.`,
      )
    ) {
      return;
    }
    try {
      await this.api.desfazerTroca(p.a.escalacaoId);
      await this.api.desfazerTroca(p.b.escalacaoId);
      this.avisos.ok('Troca desfeita nos dois dias.');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  /** Desfaz a troca: a folga volta para quem está escalado. */
  async desfazer(t: TrocaEmVigor) {
    if (!confirm(`Desfazer a troca de ${dataBr(t.data)}? A folga volta para ${t.quemTira}.`)) return;
    try {
      await this.api.desfazerTroca(t.escalacaoId);
      this.avisos.ok('Troca desfeita. A folga voltou para quem está escalado.');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  // ----------------------------------------------------------- propor
  abrirProposta() {
    this.ladoA.set({ data: somarDias(hojeYmd(), 1), dia: null, escalacaoId: null, carregando: false });
    this.ladoB.set({ data: somarDias(hojeYmd(), 1), dia: null, escalacaoId: null, carregando: false });
    this.justificativa.set('');
    this.propondo.set(true);
    void this.carregarDia('A');
    void this.carregarDia('B');
  }

  private sinal(lado: 'A' | 'B') {
    return lado === 'A' ? this.ladoA : this.ladoB;
  }

  async mudarData(lado: 'A' | 'B', data: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return;
    this.sinal(lado).update((l) => ({ ...l, data, escalacaoId: null }));
    await this.carregarDia(lado);
  }

  private async carregarDia(lado: 'A' | 'B') {
    const alvo = this.sinal(lado);
    alvo.update((l) => ({ ...l, carregando: true }));
    try {
      const dia = await this.api.dia(alvo().data);
      alvo.update((l) => ({ ...l, dia, carregando: false }));
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
      alvo.update((l) => ({ ...l, dia: null, carregando: false }));
    }
  }

  /**
   * Serviços do dia que podem entrar na troca.
   *
   * Os **dois** lados são filtrados pelo que o usuário edita. Antes o lado B
   * era livre, e com isso esta página virava um atalho para mexer na escala de
   * outra companhia — aqui a troca entra na escala na hora. Troca com serviço
   * de outra companhia é **pedido**, e pedido se faz na aba de solicitações,
   * onde a lista é livre e o acerto passa pelo aceite dos dois lados.
   */
  servicosDe(lado: 'A' | 'B'): { escalado: Escalado; funcao: string }[] {
    const dia = this.sinal(lado)().dia;
    if (!dia) return [];
    const souAdmin = this.auth.ehAdmin();
    return dia.funcoes.flatMap((f) =>
      f.escalados
        .filter((e) => e.militarId !== null)
        .filter((e) => souAdmin || e.podeEditar)
        .map((e) => ({ escalado: e, funcao: f.nome })),
    );
  }

  rotuloServico(item: { escalado: Escalado; funcao: string }): string {
    const e = item.escalado;
    const cia = e.companhia ? ` · ${e.companhia}` : '';
    return `${e.postoAbrev} ${e.nomeGuerra} — ${item.funcao}${cia}`;
  }

  escolher(lado: 'A' | 'B', escalacaoId: number | null) {
    this.sinal(lado).update((l) => ({ ...l, escalacaoId }));
  }

  async enviar() {
    const a = this.ladoA();
    const b = this.ladoB();
    if (!a.escalacaoId || !b.escalacaoId) {
      this.avisos.atencao('Escolha os dois serviços da troca.');
      return;
    }
    // Motivo é do pedido: o gerente lança a troca e não pede nada a ninguém.
    if (!this.auth.ehAdmin() && this.justificativa().trim().length < 3) {
      this.avisos.atencao('Escreva o motivo da troca.');
      return;
    }
    this.salvando.set(true);
    try {
      const r = await this.api.pedirTroca({
        escalacaoAId: a.escalacaoId,
        escalacaoBId: b.escalacaoId,
        justificativa: this.justificativa().trim(),
      });
      this.avisos.ok(
        r.status === 'ACEITA'
          ? 'Troca lançada: a escala já mudou.'
          : r.status === 'AGUARDANDO_GERENTE'
            ? 'Pedido enviado com o seu aceite. Agora depende da confirmação do gerente.'
            : 'Pedido enviado. Assim que o responsável pelo outro lado aceitar, vai para o gerente confirmar.',
      );
      // A conferência não impede, avisa: o gerente decide sabendo.
      for (const aviso of r.avisos ?? []) this.avisos.atencao(aviso);
      this.propondo.set(false);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.salvando.set(false);
    }
  }

  // ---------------------------------------------------------- responder
  abrirResposta(t: Troca, aceitar: boolean) {
    this.respondendo.set({ id: t.id, aceitar, resposta: '' });
  }

  mudarResposta(texto: string) {
    const atual = this.respondendo();
    if (atual) this.respondendo.set({ ...atual, resposta: texto });
  }

  async responder() {
    const r = this.respondendo();
    if (!r) return;
    try {
      const resposta = await this.api.responderTroca(r.id, r.aceitar, r.resposta.trim() || undefined);
      this.avisos.ok(
        !r.aceitar
          ? 'Troca recusada.'
          : resposta.status === 'ACEITA'
            ? 'Troca confirmada e aplicada na escala.'
            : 'Aceite registrado. O pedido subiu para o gerente confirmar.',
      );
      for (const aviso of resposta.avisos ?? []) this.avisos.atencao(aviso);
      this.respondendo.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async cancelar(t: Troca) {
    if (!confirm('Cancelar este pedido de troca?')) return;
    try {
      await this.api.cancelarTroca(t.id);
      this.avisos.ok('Pedido cancelado.');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  nomeDoLado(
    lado?: { militar?: { nomeGuerra: string; posto?: { abreviacao: string } } | null } | null,
  ): string {
    if (!lado?.militar) return '—';
    return `${lado.militar.posto?.abreviacao ?? ''} ${lado.militar.nomeGuerra}`.trim();
  }

  podeCancelar(t: Troca): boolean {
    return (
      t.status === 'PENDENTE' &&
      (this.auth.ehAdmin() || t.solicitanteId === this.auth.usuario()?.id)
    );
  }
}
