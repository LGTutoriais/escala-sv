import { Component, computed, inject, signal } from '@angular/core';
import { LowerCasePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  Boletim,
  BoletimModal,
  Candidato,
  FolgaRendicao,
  DiaDaEscala,
  TipoEscala,
  dataBr,
  hojeYmd,
  nomeDoDia,
  frasesDeFolga,
  somarDias,
  textoFolga,
  SeletorBusca,
  type OpcaoBusca,
} from '@escala/shared';
import { Api, Lancamento } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

interface Linha {
  /** Nulo quando a vaga foi preenchida com texto livre. */
  militarId: number | null;
  /** Texto posto na vaga quando não há militar nomeado. */
  textoLivre: string | null;
  /**
   * Troca de serviço. Nulo = troca comum: a folga acompanha quem está escalado.
   * Preenchido = troca combinada entre os militares: quem aparece é o
   * substituto, mas a folga continua contando para o titular indicado aqui.
   */
  militarFolgaId: number | null;
  /**
   * Rendição: quem assumiu o serviço no meio do dia. Um militar passa mal, sai,
   * e outro entra — os dois serviram, e `folgaRendicao` diz de quem é a folga.
   */
  militarRendicaoId: number | null;
  folgaRendicao: FolgaRendicao | null;
  zeraFolga: boolean;
}

interface GrupoVaga {
  /** Identidade do grupo na tela e no envio. */
  chave: string;
  /** Postos que podem preencher esta vaga. A quantidade é da função. */
  postoIds: number[];
  /** "Sd EP / Sd EV" — como o cabeçalho do grupo aparece. */
  postoAbrev: string;
  /** Nome livre que o brigada deu à linha de vaga, quando houver. */
  rotulo: string;
  /** Companhia responsável pela vaga; vazio quando não há divisão. */
  companhia: string;
  previsto: number;
  /** Este usuário pode mexer nesta vaga? */
  podeEditar: boolean;
  /** Lançamento que não cabe em nenhuma vaga prevista hoje. */
  avulso: boolean;
  linhas: Linha[];
}

interface FuncaoEdicao {
  funcaoId: number;
  nome: string;
  tipoEscala: TipoEscala;
  podeEditar: boolean;
  exigeHabilitacao: boolean;
  intervaloMinimo: number | null;
  /** `false` = função fora do sistema de folga, preenchida só à mão. */
  contaFolga: boolean;
  /** Serviço eventual: só é escalado nos dias que o brigada marcou. */
  somenteDiasMarcados: boolean;
  ocorreHoje: boolean;
  grupos: GrupoVaga[];
}

@Component({
  selector: 'dia-pagina',
  imports: [FormsModule, SeletorBusca, LowerCasePipe, BoletimModal, RouterLink],
  templateUrl: './dia.pagina.html',
  styleUrl: './dia.pagina.scss',
})
export class DiaPagina {
  private readonly api = inject(Api);
  private readonly avisos = inject(Avisos);
  readonly auth = inject(Auth);

  /**
   * Abre no dia **seguinte**, não em hoje.
   *
   * A escala de hoje já está em vigor — o serviço entrou, o boletim saiu. O que
   * o brigada vem fazer nesta tela é acertar o dia que ainda vai acontecer, e
   * era esse clique a mais que ele dava toda vez.
   */
  readonly data = signal(somarDias(hojeYmd(), 1));
  readonly dia = signal<DiaDaEscala | null>(null);
  readonly funcoes = signal<FuncaoEdicao[]>([]);
  readonly carregando = signal(true);
  readonly salvando = signal(false);
  /** Chaves "funcaoId:companhia" alteradas e ainda não salvas. */
  readonly tocadas = signal<Set<string>>(new Set());
  readonly permitirTrocas = signal(true);

  // ------------------------------------------------- Boletim Interno
  readonly boletim = signal<Boletim | null>(null);
  readonly boletimAberto = signal(false);
  readonly boletimCarregando = signal(false);

  readonly dataBr = dataBr;
  readonly nomeDoDia = nomeDoDia;
  readonly textoFolga = textoFolga;

  readonly temMudanca = computed(() => this.tocadas().size > 0);

  /**
   * Funções que ocupam a tela: as que têm vaga hoje, as que já têm gente
   * lançada e as que são preenchidas só à mão (o Anotador), que precisam estar
   * à vista mesmo sem vaga configurada.
   */
  readonly funcoesAtivas = computed(() =>
    this.funcoes().filter(
      (f) => this.contarPrevistos(f) > 0 || this.contarLancados(f) > 0 || !f.contaFolga,
    ),
  );

  /** As demais ficam recolhidas no fim, para não empurrar o conteúdo útil. */
  readonly funcoesSemVaga = computed(() =>
    this.funcoes().filter(
      (f) => f.contaFolga && this.contarPrevistos(f) === 0 && this.contarLancados(f) === 0,
    ),
  );

  constructor() {
    // A Visualização geral aponta um dia específico por ?data=; sem isso, amanhã.
    const pedida = inject(ActivatedRoute).snapshot.queryParamMap.get('data');
    if (pedida && /^\d{4}-\d{2}-\d{2}$/.test(pedida)) this.data.set(pedida);
    void this.carregar();
    void this.lerConfig();
  }

  private async lerConfig() {
    try {
      const c = await this.api.config();
      this.permitirTrocas.set(c['permitirTrocas'] !== 'false');
    } catch {
      /* operador sem acesso a /config: mantém o padrão */
    }
  }

  /** Monta o boletim do dia que está aberto, para copiar no BI. */
  async abrirBoletim() {
    this.boletimAberto.set(true);
    this.boletimCarregando.set(true);
    this.boletim.set(null);
    try {
      this.boletim.set(await this.api.boletim(this.data()));
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
      this.boletimAberto.set(false);
    } finally {
      this.boletimCarregando.set(false);
    }
  }

  async carregar() {
    this.carregando.set(true);
    this.tocadas.set(new Set<string>());
    try {
      const dia = await this.api.dia(this.data());
      this.dia.set(dia);
      this.funcoes.set(this.montarEdicao(dia));
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  /**
   * Transforma a resposta da API no rascunho editável da tela. Cada linha de
   * vaga configurada é um grupo: a quantidade é da função e os postos marcados
   * dizem quem pode preenchê-la, então "9 sentinelas" é um grupo só, mesmo
   * quando Sd EV e Sd EP concorrem juntos.
   */
  private montarEdicao(dia: DiaDaEscala): FuncaoEdicao[] {
    return dia.funcoes.map((f) => {
      const grupos: GrupoVaga[] = f.vagas.map((v) => ({
        chave: `v${v.id}`,
        postoIds: [...v.postoIds],
        postoAbrev: v.postoAbrev || '—',
        rotulo: v.rotulo ?? '',
        companhia: v.companhia,
        previsto: v.previsto,
        podeEditar: v.podeEditar,
        avulso: false,
        linhas: [],
      }));

      // Como a escalação guarda o posto do militar (e não a vaga), cada
      // lançamento vai para a primeira vaga da sua companhia que aceita aquele
      // posto e ainda tem espaço. O mesmo critério que o planejador usa.
      for (const e of f.escalados) {
        const cabe = (g: GrupoVaga, comEspaco: boolean) =>
          !g.avulso &&
          g.companhia === e.companhia &&
          g.postoIds.includes(e.postoId) &&
          (!comEspaco || g.linhas.length < g.previsto);
        let grupo =
          grupos.find((g) => cabe(g, true)) ?? grupos.find((g) => cabe(g, false));
        if (!grupo) {
          // Lançamento num posto ou companhia que a função não prevê mais:
          // continua visível para o brigada poder desfazer.
          const chave = `avulso:${e.postoId}:${e.companhia}`;
          grupo = grupos.find((g) => g.chave === chave);
          if (!grupo) {
            grupo = {
              chave,
              postoIds: [e.postoId],
              postoAbrev: e.postoAbrev || '—',
              rotulo: 'fora das vagas previstas',
              companhia: e.companhia,
              previsto: 0,
              podeEditar: e.podeEditar,
              avulso: true,
              linhas: [],
            };
            grupos.push(grupo);
          }
        }
        grupo.linhas.push({
          militarId: e.militarId,
          textoLivre: e.textoLivre,
          militarFolgaId: e.militarFolgaId,
          militarRendicaoId: e.militarRendicaoId,
          folgaRendicao: e.folgaRendicao,
          zeraFolga: e.zeraFolga,
        });
      }
      // Completa com linhas vazias até o previsto, para o brigada só escolher.
      for (const grupo of grupos) {
        while (grupo.linhas.length < grupo.previsto) {
          grupo.linhas.push({
            militarId: null,
            textoLivre: null,
            militarFolgaId: null,
            militarRendicaoId: null,
            folgaRendicao: null,
            zeraFolga: true,
          });
        }
      }
      return {
        funcaoId: f.funcaoId,
        nome: f.nome,
        tipoEscala: f.tipoEscala,
        podeEditar: f.podeEditar,
        exigeHabilitacao: f.exigeHabilitacao,
        intervaloMinimo: f.intervaloMinimo,
        contaFolga: f.contaFolga,
        somenteDiasMarcados: f.somenteDiasMarcados,
        ocorreHoje: f.ocorreHoje,
        grupos,
      };
    });
  }

  // ----------------------------------------------------------- navegação
  async mudarData(valor: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return;
    if (this.temMudanca() && !confirm('Há alterações não salvas. Trocar de dia mesmo assim?')) return;
    this.data.set(valor);
    await this.carregar();
  }

  async navegar(delta: number) {
    await this.mudarData(somarDias(this.data(), delta));
  }

  // -------------------------------------------------------------- edição
  /** Identidade do grupo na tela e no envio: a própria linha de vaga. */
  chaveDoGrupo(g: GrupoVaga): string {
    return g.chave;
  }

  /** O que é tocado (e portanto enviado) é o par função + companhia. */
  marcarTocada(funcaoId: number, companhia = '') {
    this.tocadas.update((s) => new Set(s).add(`${funcaoId}:${companhia}`));
  }

  mudarLinha(funcaoId: number, chaveGrupo: string, indice: number, mudanca: Partial<Linha>) {
    this.funcoes.update((lista) =>
      lista.map((f) =>
        f.funcaoId !== funcaoId
          ? f
          : {
              ...f,
              grupos: f.grupos.map((g) =>
                this.chaveDoGrupo(g) !== chaveGrupo
                  ? g
                  : { ...g, linhas: g.linhas.map((l, i) => (i === indice ? { ...l, ...mudanca } : l)) },
              ),
            },
      ),
    );
    this.marcarTocada(funcaoId);
  }


  /**
   * Quantas linhas de texto cabem. O resto das vagas é preenchido pela geração
   * ou pela Visualização geral — esta tela não escala militar.
   */
  podeUsarTexto(g: GrupoVaga): boolean {
    return g.linhas.filter((l) => l.textoLivre !== null).length < 20;
  }

  adicionarLinha(funcaoId: number, chaveGrupo: string) {
    this.funcoes.update((lista) =>
      lista.map((f) =>
        f.funcaoId !== funcaoId
          ? f
          : {
              ...f,
              grupos: f.grupos.map((g) =>
                this.chaveDoGrupo(g) !== chaveGrupo
                  ? g
                  : {
                      ...g,
                      linhas: [
                        ...g.linhas,
                        {
                          militarId: null,
                          // Linha nova é de TEXTO: quem escala militar é a
                          // Visualização geral ou a geração, não esta tela.
                          textoLivre: '',
                          militarFolgaId: null,
                          militarRendicaoId: null,
                          folgaRendicao: null,
                          zeraFolga: false,
                        },
                      ],
                    },
              ),
            },
      ),
    );
    this.marcarTocada(funcaoId, this.companhiaDoGrupo(funcaoId, chaveGrupo));
  }

  removerLinha(funcaoId: number, chaveGrupo: string, indice: number) {
    this.funcoes.update((lista) =>
      lista.map((f) =>
        f.funcaoId !== funcaoId
          ? f
          : {
              ...f,
              grupos: f.grupos.map((g) =>
                this.chaveDoGrupo(g) !== chaveGrupo
                  ? g
                  : { ...g, linhas: g.linhas.filter((_, i) => i !== indice) },
              ),
            },
      ),
    );
    this.marcarTocada(funcaoId, this.companhiaDoGrupo(funcaoId, chaveGrupo));
  }

  private companhiaDoGrupo(funcaoId: number, chaveGrupo: string): string {
    const f = this.funcoes().find((x) => x.funcaoId === funcaoId);
    return f?.grupos.find((g) => this.chaveDoGrupo(g) === chaveGrupo)?.companhia ?? '';
  }

  /**
   * Candidatos que podem preencher a vaga — qualquer um dos postos marcados
   * nela —, ordenados por folga da escala do dia: o topo da lista é a sugestão
   * do sistema. Mantém quem já está lançado na própria linha.
   */
  candidatosPara(funcao: FuncaoEdicao, grupo: GrupoVaga, selecionado: number | null): Candidato[] {
    const dia = this.dia();
    if (!dia) return [];
    const usados = new Set<number>();
    for (const f of this.funcoes()) {
      for (const g of f.grupos) {
        for (const l of g.linhas) {
          if (l.militarId && l.militarId !== selecionado) usados.add(l.militarId);
        }
      }
    }
    return dia.candidatos
      // Posto previsto na vaga, já escolhido na linha, ou autorizado por prazo
      // a cobrir esta função — é assim que o Sd que substitui o Cabo de Dia
      // aparece sem que a vaga deixe de ser de cabo.
      .filter(
        (c) =>
          grupo.postoIds.includes(c.postoId) ||
          c.militarId === selecionado ||
          (c.funcoesAutorizadas ?? []).includes(funcao.funcaoId),
      )
      .filter((c) => c.militarId === selecionado || !usados.has(c.militarId))
      .filter((c) => c.militarId === selecionado || !c.funcoesBloqueadas.includes(funcao.funcaoId))
      .filter((c) => c.militarId === selecionado || !funcao.exigeHabilitacao || c.habilitadoMotorista)
      .sort((a, b) => {
        const fa = a.folgas[funcao.tipoEscala];
        const fb = b.folgas[funcao.tipoEscala];
        if (fa === null && fb === null) return a.ordemAntiguidade - b.ordemAntiguidade;
        if (fa === null) return -1;
        if (fb === null) return 1;
        return fb - fa;
      });
  }

  /**
   * Candidatos no formato do seletor com busca. Com sessenta 3º Sgt na lista,
   * procurar o nome rolando era o gargalo da tela; aqui dá para digitar.
   */
  opcoesCandidatos(funcao: FuncaoEdicao, grupo: GrupoVaga, selecionado: number | null): OpcaoBusca[] {
    const lista = this.candidatosPara(funcao, grupo, selecionado);
    return [
      { valor: null, rotulo: '— vago —' },
      ...lista.map((c) => ({
        valor: c.militarId,
        rotulo: `${c.postoAbrev} ${c.nomeGuerra}`,
        detalhe:
          (c.funcoesAutorizadas ?? []).includes(funcao.funcaoId) &&
          !grupo.postoIds.includes(c.postoId)
            ? `autorizado · ${this.detalheCandidato(c, funcao.tipoEscala)}`
            : this.detalheCandidato(c, funcao.tipoEscala),
      })),
    ];
  }


  // ------------------------------------------------------------ rendição

  /** Qual linha está com o painel de rendição aberto. */
  readonly rendicaoAberta = signal<string | null>(null);

  private chaveDaLinha(funcaoId: number, grupo: string, indice: number): string {
    return `${funcaoId}:${grupo}:${indice}`;
  }

  rendicaoEstaAberta(funcaoId: number, grupo: string, indice: number): boolean {
    return this.rendicaoAberta() === this.chaveDaLinha(funcaoId, grupo, indice);
  }

  alternarRendicao(funcaoId: number, grupo: string, indice: number) {
    const chave = this.chaveDaLinha(funcaoId, grupo, indice);
    this.rendicaoAberta.set(this.rendicaoAberta() === chave ? null : chave);
  }

  /**
   * Quem pode render: qualquer militar que não esteja de serviço no dia e não
   * seja o próprio titular. A lista é a mesma dos candidatos, porque render é
   * tirar serviço — conta folga e ocupa o dia igual.
   */
  opcoesRendicao(f: FuncaoEdicao, g: GrupoVaga, titular: number | null): OpcaoBusca[] {
    return [
      { valor: null, rotulo: '— sem rendição —' },
      ...this.opcoesCandidatos(f, g, null)
        .filter((o) => o.valor !== null && o.valor !== titular)
        .map((o) => ({ ...o })),
    ];
  }

  definirRendicao(
    funcaoId: number,
    grupo: string,
    indice: number,
    militarRendicaoId: number | null,
  ) {
    this.mudarLinha(funcaoId, grupo, indice, {
      militarRendicaoId,
      // Sem rendição não há política de folga; com ela, o padrão é a folga
      // ficar com quem a vaga era.
      folgaRendicao: militarRendicaoId ? 'TITULAR' : null,
    });
  }

  definirFolgaDaRendicao(funcaoId: number, grupo: string, indice: number, valor: FolgaRendicao) {
    this.mudarLinha(funcaoId, grupo, indice, { folgaRendicao: valor });
  }

  /** Frase do que vai acontecer com a folga, para ninguém decidir no escuro. */
  textoFolgaRendicao(l: Lancamento): string {
    const titular = this.nomeDe(l.militarFolgaId ?? l.militarId ?? null);
    const quemRendeu = this.nomeDe(l.militarRendicaoId ?? null);
    if (l.folgaRendicao === 'RENDICAO') return `A folga conta só para ${quemRendeu}.`;
    if (l.folgaRendicao === 'AMBOS') {
      return `A folga conta para ${titular} e para ${quemRendeu} — os dois zeram a escala do dia.`;
    }
    return `A folga conta só para ${titular}.`;
  }

  /** Segunda linha da opção: folga, dispensa e companhia, tudo pesquisável. */
  private detalheCandidato(c: Candidato, tipo: TipoEscala): string {
    const partes = [frasesDeFolga(c.folgas[tipo])];
    if (c.dispensado) partes.push('DISPENSADO');
    if (c.diasDesdeUltimoServico !== null && c.diasDesdeUltimoServico < 3) {
      partes.push(`serviu há ${c.diasDesdeUltimoServico}d`);
    }
    if (c.companhia) partes.push(c.companhia);
    return partes.join(' · ');
  }

  rotuloCandidato(c: Candidato, tipo: TipoEscala): string {
    const partes = [`${c.nomeGuerra} — ${frasesDeFolga(c.folgas[tipo])}`];
    if (c.dispensado) partes.push('DISPENSADO');
    if (c.diasDesdeUltimoServico !== null && c.diasDesdeUltimoServico < 3) {
      partes.push(`serviu há ${c.diasDesdeUltimoServico}d`);
    }
    if (c.companhia) partes.push(c.companhia);
    return partes.join(' · ');
  }

  candidato(id: number | null): Candidato | undefined {
    if (!id) return undefined;
    return this.dia()?.candidatos.find((c) => c.militarId === id);
  }

  // -------------------------------------------------------------- gravar
  async salvar() {
    if (this.salvando()) return;
    const tocadas = this.tocadas();
    if (!tocadas.size) return;
    this.salvando.set(true);
    try {
      // Um envio por função + companhia: assim o sargenteante de uma Cia salva
      // o lado dele sem apagar o lançamento da outra.
      const payload: { funcaoId: number; companhia: string; lancamentos: Lancamento[] }[] = [];
      for (const f of this.funcoes()) {
        const companhias = new Set(f.grupos.map((g) => g.companhia));
        for (const companhia of companhias) {
          if (!tocadas.has(`${f.funcaoId}:${companhia}`)) continue;
          const grupos = f.grupos.filter((g) => g.companhia === companhia && g.podeEditar);
          if (!grupos.length) continue;
          payload.push({
            funcaoId: f.funcaoId,
            companhia,
            lancamentos: grupos.flatMap((g) =>
              g.linhas
                // Linha em branco é descartada: só vai o que tem militar ou texto.
                .filter((l) => l.militarId !== null || !!l.textoLivre?.trim())
                .map<Lancamento>((l) =>
                  l.militarId !== null
                    ? {
                        militarId: l.militarId,
                        militarFolgaId: l.militarFolgaId ?? null,
                        // Com vários postos na mesma vaga, o posto gravado é o
                        // de quem tira o serviço, não o da vaga.
                        postoId: this.candidato(l.militarId)?.postoId ?? g.postoIds[0],
                        zeraFolga: l.zeraFolga,
                      }
                    : { textoLivre: l.textoLivre!.trim(), postoId: g.postoIds[0] },
                ),
            ),
          });
        }
      }
      const atualizado = await this.api.salvarDia(this.data(), payload);
      this.dia.set(atualizado);
      this.funcoes.set(this.montarEdicao(atualizado));
      this.tocadas.set(new Set<string>());
      this.avisos.ok('Dia salvo. Clique em "Aplicar atualização" no painel para a tropa ver.');
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.salvando.set(false);
    }
  }

  async destravar() {
    if (!confirm('Destravar este dia? A próxima geração automática pode refazê-lo.')) return;
    try {
      const atualizado = await this.api.destravarDia(this.data());
      this.dia.set(atualizado);
      this.funcoes.set(this.montarEdicao(atualizado));
      this.tocadas.set(new Set<string>());
      this.avisos.ok('Dia destravado.');
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async descartar() {
    await this.carregar();
    this.avisos.atencao('Alterações descartadas.');
  }

  contarLancados(f: FuncaoEdicao): number {
    return f.grupos.reduce(
      (n, g) => n + g.linhas.filter((l) => l.militarId || l.textoLivre?.trim()).length,
      0,
    );
  }

  /** Nome do militar para rotular a opção de troca. */
  nomeDe(id: number | null): string {
    if (!id) return '';
    return this.dia()?.candidatos.find((c) => c.militarId === id)?.nomeGuerra ?? '';
  }

  contarPrevistos(f: FuncaoEdicao): number {
    return f.grupos.reduce((n, g) => n + g.previsto, 0);
  }
}
