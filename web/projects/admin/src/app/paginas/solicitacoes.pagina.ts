import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  type Candidato,
  type DiaDaEscala,
  type Escalado,
  Funcao,
  type OpcaoBusca,
  SeletorBusca,
  Solicitacao,
  type TipoTroca,
  type Troca,
  dataBr,
  dataHoraBr,
  frasesDeFolga,
  hojeYmd,
  somarDias,
} from '@escala/shared';
import { Api } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

@Component({
  selector: 'solicitacoes-pagina',
  imports: [FormsModule, RouterLink, SeletorBusca],
  templateUrl: './solicitacoes.pagina.html',
  styleUrl: './listas.scss',
})
export class SolicitacoesPagina {
  private readonly api = inject(Api);
  private readonly avisos = inject(Avisos);
  readonly auth = inject(Auth);

  readonly solicitacoes = signal<Solicitacao[]>([]);
  readonly trocas = signal<Troca[]>([]);
  readonly funcoes = signal<Funcao[]>([]);

  /**
   * As três espécies de pedido.
   *
   * Troca simples e direta chegam aqui quando atravessam companhia: o serviço
   * não é de quem pediu, então precisa do aceite do outro lado antes de subir
   * ao gerente — e quando o gerente confirma, a escala muda sozinha. A
   * personalizada é o pedido escrito, para o que não é troca.
   */
  readonly aba = signal<'SIMPLES' | 'DIRETA' | 'LIVRE'>('SIMPLES');
  private abaEscolhidaPeloUsuario = false;

  /**
   * As abas de troca pedem a funcionalidade **Trocas de serviço**.
   *
   * O pedido de troca entra pelo mesmo canal das trocas (`POST /trocas`), que é
   * protegido por essa funcionalidade. Sem ela, oferecer as abas seria levar o
   * sargenteante a um formulário que o servidor recusa — resta a solicitação
   * escrita, que é dele por `SOLICITACOES`.
   */
  readonly podeTrocar = computed(() => this.auth.pode('TROCAS'));

  private trocasDoTipo(tipo: TipoTroca) {
    return this.trocas().filter(
      (t) => t.tipo === tipo && (t.status === 'PENDENTE' || t.status === 'AGUARDANDO_GERENTE'),
    );
  }

  readonly trocasSimples = computed(() => this.trocasDoTipo('SIMPLES'));
  readonly trocasDiretas = computed(() => this.trocasDoTipo('DIRETA'));
  readonly suasSimples = computed(() => this.trocasSimples().filter((t) => t.aguardandoVoce).length);
  readonly suasDiretas = computed(() => this.trocasDiretas().filter((t) => t.aguardandoVoce).length);
  readonly trocasDaAba = computed(() =>
    this.aba() === 'SIMPLES' ? this.trocasSimples() : this.trocasDiretas(),
  );

  escolherAba(aba: 'SIMPLES' | 'DIRETA' | 'LIVRE') {
    this.abaEscolhidaPeloUsuario = true;
    this.aba.set(aba);
  }

  /** De quem é a vez, em palavras — o status cru não diz isso a ninguém. */
  rotuloDoStatus(t: Troca): string {
    if (t.status === 'AGUARDANDO_GERENTE') return 'Com os dois aceites, esperando o gerente da escala';
    if (t.status === 'PENDENTE') return 'Esperando o aceite do responsável pelo outro lado';
    return '';
  }

  // ------------------------------------- pedir troca pela aba de solicitação

  /**
   * O pedido de troca feito aqui é **livre**: qualquer serviço, qualquer
   * militar, de qualquer companhia.
   *
   * É a diferença entre esta aba e as páginas de troca do menu. Lá a alteração
   * entra na escala na hora, então a escolha é limitada ao que o usuário
   * gerencia. Aqui nada é aplicado: o pedido espera o aceite de quem tem os
   * militares e a confirmação do gerente. Limitar a escolha seria impedir o
   * sargenteante de **pedir** — que é justamente o que esta aba existe para
   * fazer.
   */
  readonly pedido = signal<{
    tipo: 'SIMPLES' | 'DIRETA';
    dataA: string;
    dataB: string;
    escalacaoAId: number | null;
    escalacaoBId: number | null;
    militarEntraId: number | null;
    justificativa: string;
  } | null>(null);
  readonly diaA = signal<DiaDaEscala | null>(null);
  readonly diaB = signal<DiaDaEscala | null>(null);
  readonly carregandoDia = signal(false);
  readonly salvando = signal(false);

  abrirPedido() {
    const amanha = somarDias(hojeYmd(), 1);
    this.pedido.set({
      tipo: this.aba() === 'DIRETA' ? 'DIRETA' : 'SIMPLES',
      dataA: amanha,
      dataB: amanha,
      escalacaoAId: null,
      escalacaoBId: null,
      militarEntraId: null,
      justificativa: '',
    });
    void this.carregarDia('A');
    if (this.aba() === 'DIRETA') void this.carregarDia('B');
  }

  mudarPedido(campo: 'escalacaoAId' | 'escalacaoBId' | 'militarEntraId' | 'justificativa', valor: unknown) {
    const atual = this.pedido();
    if (atual) this.pedido.set({ ...atual, [campo]: valor });
  }

  async mudarDataPedido(lado: 'A' | 'B', data: string) {
    const atual = this.pedido();
    if (!atual || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return;
    this.pedido.set(
      lado === 'A'
        ? { ...atual, dataA: data, escalacaoAId: null, militarEntraId: null }
        : { ...atual, dataB: data, escalacaoBId: null },
    );
    await this.carregarDia(lado);
  }

  private async carregarDia(lado: 'A' | 'B') {
    const p = this.pedido();
    if (!p) return;
    this.carregandoDia.set(true);
    try {
      const dia = await this.api.dia(lado === 'A' ? p.dataA : p.dataB);
      (lado === 'A' ? this.diaA : this.diaB).set(dia);
    } catch (e) {
      (lado === 'A' ? this.diaA : this.diaB).set(null);
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregandoDia.set(false);
    }
  }

  /** Todos os serviços lançados no dia — sem filtro de companhia ou função. */
  private servicosDe(dia: DiaDaEscala | null): OpcaoBusca[] {
    if (!dia) return [{ valor: null, rotulo: '— escolha o dia primeiro —' }];
    const opcoes = dia.funcoes.flatMap((f) =>
      f.escalados
        .filter((e) => e.militarId !== null)
        .map((e) => ({
          valor: e.id,
          rotulo: `${f.nome} — ${e.postoAbrev} ${e.nomeGuerra}`,
          detalhe: this.detalheDoServico(e),
        })),
    );
    return [{ valor: null, rotulo: '— escolha o serviço —' }, ...opcoes];
  }

  private detalheDoServico(e: Escalado): string {
    const partes = [e.companhia];
    if (e.militarFolgaId) partes.push('folga de outro');
    if (!e.podeEditar) partes.push('fora do seu recorte: vai como pedido');
    return partes.filter(Boolean).join(' · ');
  }

  readonly opcoesServicoA = computed(() => this.servicosDe(this.diaA()));
  readonly opcoesServicoB = computed(() => this.servicosDe(this.diaB()));

  /** Qualquer militar do efetivo ativo, com o que o gerente precisa ver. */
  readonly opcoesQuemAssume = computed<OpcaoBusca[]>(() => {
    const d = this.diaA();
    if (!d) return [{ valor: null, rotulo: '— escolha o dia primeiro —' }];
    return [
      { valor: null, rotulo: '— escolha quem assume —' },
      ...d.candidatos.map((c) => ({
        valor: c.militarId,
        rotulo: `${c.postoAbrev} ${c.nomeGuerra}`,
        detalhe: this.detalheDoCandidato(c, d),
      })),
    ];
  });

  private detalheDoCandidato(c: Candidato, d: DiaDaEscala): string {
    const partes = [c.companhia, frasesDeFolga(c.folgas[d.dia.tipo])];
    if (c.jaEscaladoNoDia) partes.push('JÁ DE SERVIÇO NO DIA');
    if (c.dispensado) partes.push('FORA DA ESCALA');
    return partes.filter(Boolean).join(' · ');
  }

  async enviarPedido() {
    const p = this.pedido();
    if (!p) return;
    if (!p.escalacaoAId) {
      this.avisos.atencao('Escolha o serviço da troca.');
      return;
    }
    if (p.tipo === 'DIRETA' && !p.escalacaoBId) {
      this.avisos.atencao('Escolha o segundo serviço da troca.');
      return;
    }
    if (p.tipo === 'SIMPLES' && !p.militarEntraId) {
      this.avisos.atencao('Escolha quem vai assumir o serviço.');
      return;
    }
    if (p.justificativa.trim().length < 3) {
      this.avisos.atencao('Escreva o motivo do pedido.');
      return;
    }
    this.salvando.set(true);
    try {
      const r = await this.api.pedirTroca({
        escalacaoAId: p.escalacaoAId,
        escalacaoBId: p.tipo === 'DIRETA' ? p.escalacaoBId : null,
        militarEntraId: p.tipo === 'SIMPLES' ? p.militarEntraId : null,
        justificativa: p.justificativa.trim(),
      });
      this.avisos.ok(
        r.status === 'ACEITA'
          ? 'Os dois lados são seus: a troca já entrou na escala.'
          : r.status === 'AGUARDANDO_GERENTE'
            ? 'Pedido enviado com o seu aceite. Agora depende do gerente da escala.'
            : 'Pedido enviado. Assim que o responsável aceitar, vai para o gerente confirmar.',
      );
      // A conferência não impede, avisa: quem confirma decide sabendo.
      for (const aviso of r.avisos ?? []) this.avisos.atencao(aviso);
      this.pedido.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.salvando.set(false);
    }
  }

  readonly respondendoTroca = signal<{ id: number; aceitar: boolean; resposta: string } | null>(null);

  abrirRespostaTroca(t: Troca, aceitar: boolean) {
    this.respondendoTroca.set({ id: t.id, aceitar, resposta: '' });
  }

  mudarRespostaTroca(texto: string) {
    const atual = this.respondendoTroca();
    if (atual) this.respondendoTroca.set({ ...atual, resposta: texto });
  }

  async responderTroca() {
    const r = this.respondendoTroca();
    if (!r) return;
    try {
      const troca = await this.api.responderTroca(r.id, r.aceitar, r.resposta.trim() || undefined);
      this.avisos.ok(
        !r.aceitar
          ? 'Pedido recusado.'
          : troca.status === 'ACEITA'
            ? 'Confirmado: a escala já foi alterada.'
            : 'Aceite registrado. O pedido subiu para o gerente confirmar.',
      );
      for (const aviso of troca.avisos ?? []) this.avisos.atencao(aviso);
      this.respondendoTroca.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async cancelarTroca(t: Troca) {
    if (!confirm('Cancelar este pedido?')) return;
    try {
      await this.api.cancelarTroca(t.id);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  podeCancelarTroca(t: Troca): boolean {
    return this.auth.ehAdmin() || t.solicitanteId === this.auth.usuario()?.id;
  }

  /** Serviços no formato do seletor com busca. */
  readonly opcoesFuncoes = computed<OpcaoBusca[]>(() => [
    { valor: null, rotulo: '— não se aplica —' },
    ...this.funcoes().map((f) => ({ valor: f.id, rotulo: f.nome })),
  ]);
  readonly carregando = signal(true);

  readonly nova = signal<{ dataServico: string; funcaoId: number | null; descricao: string } | null>(null);
  readonly respondendo = signal<{ id: number; status: string; resposta: string } | null>(null);

  /**
   * As três caixas.
   *
   * O gerente abria a aba e via uma pilha só, misturando o que acabou de
   * chegar com o que ele já tinha visto e com o que já respondeu. Separar é o
   * que faz a caixa de pendentes querer dizer algo.
   */
  readonly caixa = signal<'PENDENTES' | 'LIDAS' | 'RESOLVIDAS'>('PENDENTES');

  private daCaixa(caixa: 'PENDENTES' | 'LIDAS' | 'RESOLVIDAS') {
    return this.solicitacoes().filter((s) => {
      if (s.status !== 'ABERTA') return caixa === 'RESOLVIDAS';
      return s.lidaEm ? caixa === 'LIDAS' : caixa === 'PENDENTES';
    });
  }

  readonly pendentes = computed(() => this.daCaixa('PENDENTES'));
  readonly lidas = computed(() => this.daCaixa('LIDAS'));
  readonly resolvidas = computed(() => this.daCaixa('RESOLVIDAS'));
  readonly visiveis = computed(() => this.daCaixa(this.caixa()));

  /** Marca como lida sem responder: "vi, vou resolver". */
  async alternarLida(s: Solicitacao) {
    try {
      await this.api.marcarSolicitacaoLida(s.id, !s.lidaEm);
      this.avisos.ok(s.lidaEm ? 'Devolvida para pendentes.' : 'Marcada como lida.');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  readonly dataBr = dataBr;
  readonly dataHoraBr = dataHoraBr;

  constructor() {
    void this.carregar();
  }

  async carregar() {
    this.carregando.set(true);
    try {
      const [solicitacoes, trocas, funcoes] = await Promise.all([
        this.api.solicitacoes(),
        this.api.trocas(),
        this.api.funcoes(),
      ]);
      this.solicitacoes.set(solicitacoes);
      this.trocas.set(trocas);
      this.funcoes.set(funcoes);
      // Abre na caixa que está devendo resposta: é para isso que se entra aqui.
      if (!this.podeTrocar()) this.aba.set('LIVRE');
      else if (!this.abaEscolhidaPeloUsuario) {
        if (this.suasSimples()) this.aba.set('SIMPLES');
        else if (this.suasDiretas()) this.aba.set('DIRETA');
        else if (this.pendentes().length) this.aba.set('LIVRE');
      }
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  abrirNova() {
    this.nova.set({ dataServico: hojeYmd(), funcaoId: null, descricao: '' });
  }

  mudarNova(campo: 'dataServico' | 'funcaoId' | 'descricao', valor: unknown) {
    const atual = this.nova();
    if (atual) this.nova.set({ ...atual, [campo]: valor });
  }

  async enviar() {
    const n = this.nova();
    if (!n?.descricao.trim() || n.descricao.trim().length < 3) {
      this.avisos.atencao('Descreva a alteração que você precisa.');
      return;
    }
    try {
      await this.api.criarSolicitacao({
        dataServico: n.dataServico || undefined,
        funcaoId: n.funcaoId ?? undefined,
        descricao: n.descricao.trim(),
      });
      this.avisos.ok('Solicitação enviada ao gerente da escala.');
      this.nova.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  abrirResposta(s: Solicitacao) {
    this.respondendo.set({ id: s.id, status: 'ACEITA', resposta: s.resposta ?? '' });
  }

  mudarResposta(campo: 'status' | 'resposta', valor: string) {
    const atual = this.respondendo();
    if (atual) this.respondendo.set({ ...atual, [campo]: valor });
  }

  async responder() {
    const r = this.respondendo();
    if (!r) return;
    try {
      await this.api.responderSolicitacao(r.id, r.status, r.resposta);
      this.avisos.ok('Solicitação respondida.');
      this.respondendo.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async remover(s: Solicitacao) {
    if (!confirm('Remover esta solicitação?')) return;
    try {
      await this.api.removerSolicitacao(s.id);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }
}
