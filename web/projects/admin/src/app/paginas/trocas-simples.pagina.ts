import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  Candidato,
  DiaDaEscala,
  Escalado,
  SeletorBusca,
  Troca,
  TrocaEmVigor,
  dataBr,
  dataHoraBr,
  frasesDeFolga,
  hojeYmd,
  somarDias,
  type OpcaoBusca,
} from '@escala/shared';
import { Api } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

/**
 * Troca simples: um militar assume o serviço de outro.
 *
 * Um serviço e dois militares — quem aparece na escala passa a ser quem vai
 * tirar, e a **folga continua contando para o titular**. É o caso mais comum:
 * alguém não pode no dia e outro cobre.
 *
 * Tem página própria porque o que se preenche é outra coisa: na troca direta
 * são dois serviços de dias diferentes; aqui é um serviço e um militar.
 */
@Component({
  selector: 'trocas-simples-pagina',
  imports: [FormsModule, RouterLink, SeletorBusca],
  templateUrl: './trocas-simples.pagina.html',
  styleUrl: './trocas.pagina.scss',
})
export class TrocasSimplesPagina {
  private readonly api = inject(Api);
  private readonly avisos = inject(Avisos);
  readonly auth = inject(Auth);

  readonly trocas = signal<Troca[]>([]);
  readonly emVigor = signal<TrocaEmVigor[]>([]);
  readonly carregando = signal(true);
  /** Parâmetro aberto para o acerto do começo de uso; a tela avisa. */
  readonly trocaRetroativa = signal(false);
  readonly propondo = signal(false);
  readonly salvando = signal(false);

  /** O dia escolhido e o que há nele. */
  readonly data = signal(somarDias(hojeYmd(), 1));
  readonly dia = signal<DiaDaEscala | null>(null);
  readonly carregandoDia = signal(false);
  readonly escalacaoId = signal<number | null>(null);
  readonly militarEntraId = signal<number | null>(null);
  readonly justificativa = signal('');
  readonly respondendo = signal<{ id: number; aceitar: boolean; resposta: string } | null>(null);

  readonly dataBr = dataBr;
  readonly dataHoraBr = dataHoraBr;

  readonly minhas = computed(() => this.trocas().filter((t) => t.tipo === 'SIMPLES'));
  readonly pendentes = computed(() =>
    this.minhas().filter((t) => t.status === 'PENDENTE' || t.status === 'AGUARDANDO_GERENTE'),
  );
  readonly aguardandoVoce = computed(() => this.minhas().filter((t) => t.aguardandoVoce));
  readonly resolvidas = computed(() =>
    this.minhas().filter((t) => t.status !== 'PENDENTE' && t.status !== 'AGUARDANDO_GERENTE'),
  );

  constructor() {
    void this.carregar();
  }

  async carregar() {
    this.carregando.set(true);
    try {
      this.trocaRetroativa.set((await this.api.config())['trocaRetroativa'] === 'true');
      const [pedidos, vigor] = await Promise.all([this.api.trocas(), this.api.trocasEmVigor()]);
      this.trocas.set(pedidos);
      this.emVigor.set(vigor);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  /**
   * Trocas simples **em vigor na escala**: alguém está tirando o serviço de
   * outro, e a folga ficou com o titular.
   *
   * São os lançamentos que **não** formam par — par é troca direta, dois dias
   * trocando entre si, e aparece na página de troca direta. Aqui ficam os que
   * não têm volta: um assumiu o serviço do outro.
   */
  readonly vigorSimples = computed(() => {
    const linhas = this.emVigor();
    return linhas.filter(
      (a) =>
        !linhas.some(
          (b) =>
            b.escalacaoId !== a.escalacaoId &&
            b.quemTiraId === a.titularId &&
            b.titularId === a.quemTiraId,
        ),
    );
  });

  /** Desfaz a troca: a folga volta para quem está escalado no dia. */
  async desfazerVigor(t: TrocaEmVigor) {
    if (!confirm(`Desfazer a troca de ${dataBr(t.data)}? A folga volta para ${t.quemTira}.`)) {
      return;
    }
    try {
      await this.api.desfazerTroca(t.escalacaoId);
      this.avisos.ok('Troca desfeita. A folga voltou para quem está escalado.');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  /** Em que degrau o pedido está, em uma frase. */
  rotuloDoStatus(t: Troca): string {
    if (t.status === 'PENDENTE') return 'esperando o outro lado';
    if (t.status === 'AGUARDANDO_GERENTE') return 'com os dois aceites, esperando o gerente';
    if (t.status === 'ACEITA') return 'aceita e aplicada';
    if (t.status === 'RECUSADA') return 'recusada';
    return 'cancelada';
  }

  // ------------------------------------------------------------- propor

  abrirProposta() {
    this.data.set(somarDias(hojeYmd(), 1));
    this.escalacaoId.set(null);
    this.militarEntraId.set(null);
    this.justificativa.set('');
    this.propondo.set(true);
    void this.carregarDia();
  }

  async mudarData(data: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return;
    this.data.set(data);
    this.escalacaoId.set(null);
    this.militarEntraId.set(null);
    await this.carregarDia();
  }

  private async carregarDia() {
    this.carregandoDia.set(true);
    try {
      this.dia.set(await this.api.dia(this.data()));
    } catch (e) {
      this.dia.set(null);
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregandoDia.set(false);
    }
  }

  /**
   * Serviços daquele dia que este usuário pode trocar.
   *
   * Vaga de outra companhia, ou de função que ele não edita, não aparece: o
   * caminho dela é a página de solicitações. É a mesma regra que o servidor
   * aplica — a tela não deve oferecer o que vai dar 403.
   */
  readonly servicos = computed(() => {
    const d = this.dia();
    if (!d) return [] as { escalado: Escalado; funcao: string; funcaoId: number }[];
    return d.funcoes.flatMap((f) =>
      f.escalados
        .filter((e) => e.militarId && e.podeEditar)
        .map((e) => ({ escalado: e, funcao: f.nome, funcaoId: f.funcaoId })),
    );
  });

  readonly servicoEscolhido = computed(() =>
    this.servicos().find((s) => s.escalado.id === this.escalacaoId()) ?? null,
  );

  /**
   * Quem pode assumir: militar **da companhia dele**, livre no dia, do mesmo
   * posto da vaga.
   *
   * O recorte de companhia é o ponto: nesta página a troca entra na escala na
   * hora, então ela só pode oferecer militar que o usuário gerencia. Para pedir
   * que um militar de outra companhia assuma, o caminho é a aba de
   * solicitações, onde a lista é livre e o pedido espera aceite.
   *
   * A lista traz a folga de cada um, porque é a informação que decide — quem
   * assume um serviço fora da vez vai zerar a folga do titular, não a dele, e
   * ainda assim fica ocupado no dia.
   */
  readonly opcoesQuemAssume = computed<OpcaoBusca[]>(() => {
    const d = this.dia();
    const s = this.servicoEscolhido();
    if (!d || !s) return [{ valor: null, rotulo: '— escolha o serviço primeiro —' }];
    // Os postos que a FUNÇÃO prevê, não o posto de quem está lá.
    //
    // Era "mesmo posto do escalado", e isso impedia o que o Adjunto faz todo
    // mês: 1º e 2º Sgt tiram o mesmo serviço, e um pode assumir o do outro. A
    // vaga é que diz quem serve — se ela aceita os dois, os dois aparecem.
    const daFuncao = d.funcoes.find((f) => f.funcaoId === s.funcaoId);
    const previstos = new Set((daFuncao?.vagas ?? []).flatMap((v) => v.postoIds));
    // Função cujas vagas não declaram posto não restringe nada: ela é
    // preenchida à mão, e aí a lista não pode esconder ninguém.
    const semRestricao = previstos.size === 0;
    // Quem já está lançado fora do previsto (por alteração excepcional) também
    // vale: a vaga o aceitou uma vez.
    previstos.add(s.escalado.postoId);
    const doPosto = d.candidatos.filter(
      (c) =>
        (semRestricao || previstos.has(c.postoId)) &&
        c.militarId !== s.escalado.militarId &&
        !c.jaEscaladoNoDia &&
        this.auth.podeGerenciarMilitar(c.companhia, c.soGerenteEdita),
    );
    return [
      { valor: null, rotulo: '— escolha quem assume —' },
      ...doPosto.map((c) => ({
        valor: c.militarId,
        rotulo: `${c.postoAbrev} ${c.nomeGuerra}`,
        detalhe: this.detalhe(c),
      })),
    ];
  });

  private detalhe(c: Candidato): string {
    const partes = [frasesDeFolga(c.folgas[this.dia()?.dia.tipo ?? 'PRETA'])];
    if (c.dispensado) partes.push('FORA DA ESCALA');
    if (c.companhia) partes.push(c.companhia);
    return partes.filter(Boolean).join(' · ');
  }

  rotuloServico(s: { escalado: Escalado; funcao: string }): string {
    const dono = s.escalado.militarFolgaId ? ' (folga de outro)' : '';
    return `${s.funcao} — ${s.escalado.postoAbrev} ${s.escalado.nomeGuerra}${dono}` +
      (s.escalado.companhia ? ` · ${s.escalado.companhia}` : '');
  }

  async enviar() {
    if (!this.escalacaoId()) {
      this.avisos.atencao('Escolha o serviço que vai ser assumido.');
      return;
    }
    if (!this.militarEntraId()) {
      this.avisos.atencao('Escolha quem vai assumir o serviço.');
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
        escalacaoAId: this.escalacaoId()!,
        militarEntraId: this.militarEntraId(),
        justificativa: this.justificativa().trim(),
      });
      this.avisos.ok(
        r.status === 'ACEITA'
          ? 'Troca lançada: a escala já mudou.'
          : r.status === 'AGUARDANDO_GERENTE'
            ? 'Pedido enviado com o seu aceite. Agora depende da confirmação do gerente.'
            : 'Pedido enviado. Assim que o responsável pelo outro lado aceitar, vai para o gerente confirmar.',
      );
      // A conferência não impede, avisa: quem confirma decide sabendo.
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

  podeCancelar(t: Troca): boolean {
    return (
      (t.status === 'PENDENTE' || t.status === 'AGUARDANDO_GERENTE') &&
      (this.auth.ehAdmin() || t.solicitanteId === this.auth.usuario()?.id)
    );
  }
}
