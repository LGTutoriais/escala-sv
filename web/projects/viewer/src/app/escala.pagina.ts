import { Component, computed, inject, signal } from '@angular/core';
import { LowerCasePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  Boletim,
  BoletimModal,
  DiaPublico,
  EscalaPublica,
  MilitarPublico,
  Previsao,
  type PrevisaoSemanal,
  dataBr,
  creditoComAno,
  dataHoraBr,
  diaMes,
  nomeDoDia,
  nomeDoMes,
  somarDias,
  textoFolga,
} from '@escala/shared';
import { ApiPublica } from './api';

@Component({
  selector: 'escala-pagina',
  imports: [FormsModule, LowerCasePipe, BoletimModal],
  templateUrl: './escala.pagina.html',
  styleUrl: './escala.pagina.scss',
  host: {
    '[class.imprimindo]': 'semanaImpressa() !== null',
    '[class.imprimindo-doc]': 'docAberto()',
  },
})
export class EscalaPagina {
  private readonly api = inject(ApiPublica);

  readonly dados = signal<EscalaPublica | null>(null);
  readonly carregando = signal(true);
  readonly erro = signal<string | null>(null);
  readonly mes = signal<string | null>(null);

  /**
   * A tela abre na semana corrente, que é o que a tropa quer ver. Quem precisar
   * de outra semana ou do mês inteiro pede pelos controles.
   */
  readonly modo = signal<'SEMANA' | 'MES'>('SEMANA');
  readonly semanaFoco = signal<string | null>(null);

  // Painel de previsão
  readonly painelAberto = signal(false);
  readonly militares = signal<MilitarPublico[]>([]);
  readonly busca = signal('');
  readonly previsao = signal<Previsao | null>(null);
  readonly carregandoPrevisao = signal(false);

  readonly nomeDoDia = nomeDoDia;
  readonly diaMes = diaMes;
  readonly dataBr = dataBr;
  readonly nomeDoMes = nomeDoMes;
  readonly dataHoraBr = dataHoraBr;
  readonly textoFolga = textoFolga;
  readonly credito = creditoComAno();
  readonly somarDias = somarDias;

  /**
   * Semana escolhida para impressão. O navegador salva em PDF pelo próprio
   * diálogo de impressão, então não é preciso embarcar gerador de PDF nenhum —
   * e o resultado sai com a fonte e as cores da tela.
   */
  readonly semanaImpressa = signal<string | null>(null);

  // ------------------------------------- Previsão de Escala (para assinatura)
  readonly docPrevisao = signal<PrevisaoSemanal | null>(null);
  readonly docAberto = signal(false);
  readonly docCarregando = signal(false);
  readonly docInicio = signal<string>('');

  // ------------------------------------------------- Boletim Interno
  readonly boletim = signal<Boletim | null>(null);
  readonly boletimAberto = signal(false);
  readonly boletimCarregando = signal(false);

  readonly resultadosBusca = computed(() => {
    const termo = this.busca().trim().toLowerCase();
    const lista = this.militares();
    if (!termo) return lista.slice(0, 40);
    return lista
      .filter(
        (m) =>
          m.nomeGuerra.toLowerCase().includes(termo) ||
          m.postoAbrev.toLowerCase().includes(termo) ||
          m.companhia.toLowerCase().includes(termo),
      )
      .slice(0, 40);
  });

  constructor() {
    void this.carregar();
  }

  async carregar(mes?: string, focoDesejado?: 'PRIMEIRA' | 'ULTIMA' | string) {
    this.carregando.set(true);
    this.erro.set(null);
    try {
      const dados = await this.api.escala(mes);
      this.dados.set(dados);
      this.mes.set(dados.mes);

      const semanas = dados.semanas.filter((s) => s.dias.some((d) => d.visivel));
      if (focoDesejado === 'PRIMEIRA') this.semanaFoco.set(semanas[0]?.inicio ?? null);
      else if (focoDesejado === 'ULTIMA') this.semanaFoco.set(semanas[semanas.length - 1]?.inicio ?? null);
      else if (typeof focoDesejado === 'string') this.semanaFoco.set(focoDesejado);
      else {
        // Sem pedido explícito: a semana de hoje, ou a primeira do mês.
        const daSemana = semanas.find((s) => s.inicio === dados.semanaAtual);
        this.semanaFoco.set((daSemana ?? semanas[0])?.inicio ?? null);
      }
    } catch (e: unknown) {
      this.erro.set(
        'Não foi possível carregar a escala. Verifique se o servidor está no ar e tente novamente.',
      );
      console.error(e);
    } finally {
      this.carregando.set(false);
    }
  }

  /** Meses liberados pelo brigada, em ordem. */
  readonly mesesPermitidos = computed(() => this.dados()?.meses.permitidos ?? []);
  readonly indiceDoMes = computed(() => this.mesesPermitidos().indexOf(this.mes() ?? ''));
  podeVoltar = computed(() => this.indiceDoMes() > 0);
  podeAvancar = computed(
    () => this.indiceDoMes() >= 0 && this.indiceDoMes() < this.mesesPermitidos().length - 1,
  );

  voltarMes() {
    if (!this.podeVoltar()) return;
    void this.carregar(this.mesesPermitidos()[this.indiceDoMes() - 1], 'PRIMEIRA');
  }

  avancarMes() {
    if (!this.podeAvancar()) return;
    void this.carregar(this.mesesPermitidos()[this.indiceDoMes() + 1], 'PRIMEIRA');
  }

  // ------------------------------------------------------------- semanas
  /** Semanas do mês que têm pelo menos um dia liberado. */
  readonly semanas = computed(
    () => this.dados()?.semanas.filter((s) => s.dias.some((d) => d.visivel)) ?? [],
  );

  readonly indiceDaSemana = computed(() =>
    this.semanas().findIndex((s) => s.inicio === this.semanaFoco()),
  );

  /** O que vai para a tela: uma semana só, ou todas as do mês. */
  readonly semanasVisiveis = computed(() => {
    if (this.modo() === 'MES') return this.semanas();
    const i = this.indiceDaSemana();
    return i >= 0 ? [this.semanas()[i]] : this.semanas().slice(0, 1);
  });

  readonly ehSemanaCorrente = computed(() => this.semanaFoco() === this.dados()?.semanaAtual);

  podeSemanaAnterior = computed(() => this.indiceDaSemana() > 0 || this.podeVoltar());
  podeSemanaSeguinte = computed(
    () =>
      (this.indiceDaSemana() >= 0 && this.indiceDaSemana() < this.semanas().length - 1) ||
      this.podeAvancar(),
  );

  semanaAnterior() {
    const i = this.indiceDaSemana();
    if (i > 0) this.semanaFoco.set(this.semanas()[i - 1].inicio);
    else if (this.podeVoltar()) {
      void this.carregar(this.mesesPermitidos()[this.indiceDoMes() - 1], 'ULTIMA');
    }
  }

  semanaSeguinte() {
    const i = this.indiceDaSemana();
    if (i >= 0 && i < this.semanas().length - 1) this.semanaFoco.set(this.semanas()[i + 1].inicio);
    else if (this.podeAvancar()) {
      void this.carregar(this.mesesPermitidos()[this.indiceDoMes() + 1], 'PRIMEIRA');
    }
  }

  /** Volta para a semana de hoje, que é por onde a tela começa. */
  voltarParaHoje() {
    const d = this.dados();
    if (!d) return;
    this.modo.set('SEMANA');
    if (this.semanas().some((s) => s.inicio === d.semanaAtual)) {
      this.semanaFoco.set(d.semanaAtual);
    } else {
      void this.carregar(d.meses.atual, d.semanaAtual);
    }
  }

  /** Militares de uma função num dia. */
  militaresDe(dia: DiaPublico, funcaoId: number) {
    return dia.funcoes.find((f) => f.funcaoId === funcaoId)?.militares ?? [];
  }

  /** Esconde a semana que não encosta no mês exibido. */
  semanaRelevante(dias: DiaPublico[]) {
    return dias.some((d) => d.doMes);
  }

  /** Data e hora de agora, para carimbar a folha impressa. */
  agora(): string {
    return dataHoraBr(new Date().toISOString());
  }

  /** Isola a semana pedida e abre o diálogo de impressão do navegador. */
  gerarPdf(inicioDaSemana: string) {
    this.semanaImpressa.set(inicioDaSemana);
    const limpar = () => {
      this.semanaImpressa.set(null);
      window.removeEventListener('afterprint', limpar);
    };
    window.addEventListener('afterprint', limpar);
    // Espera o Angular aplicar a classe antes de o navegador montar a folha.
    setTimeout(() => {
      window.print();
      // Navegadores que não disparam afterprint não deixam a tela presa.
      setTimeout(limpar, 1000);
    });
  }

  /**
   * Abre a Previsão de Escala da semana, no formato do documento assinado.
   * Sem data, a API devolve a semana corrente — que começa na quinta, não no
   * domingo da grade da tela.
   */
  async abrirDocumento(inicio?: string) {
    this.docAberto.set(true);
    this.docCarregando.set(true);
    try {
      const p = await this.api.previsaoSemanal(inicio);
      this.docPrevisao.set(p);
      this.docInicio.set(p.inicio);
    } catch (e) {
      console.error(e);
      this.erro.set('Não foi possível montar a previsão desta semana.');
      this.docAberto.set(false);
    } finally {
      this.docCarregando.set(false);
    }
  }

  async mudarSemanaDoc(delta: number) {
    const atual = this.docInicio();
    if (!atual) return;
    await this.abrirDocumento(somarDias(atual, delta * 7));
  }

  async irParaSemanaDoc(data: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return;
    await this.abrirDocumento(data);
  }

  fecharDocumento() {
    this.docAberto.set(false);
  }

  /**
   * Manda a previsão para a impressora; o navegador salva em PDF.
   *
   * O @page não pode ser condicionado por classe, e o documento é paisagem
   * enquanto a grade comum é retrato — então a regra entra num <style>
   * temporário e sai assim que a impressão termina.
   */
  imprimirDocumento() {
    const ID = 'pagina-paisagem';
    if (!document.getElementById(ID)) {
      const estilo = document.createElement('style');
      estilo.id = ID;
      estilo.textContent = '@page { size: A4 landscape; margin: 8mm; }';
      document.head.appendChild(estilo);
    }
    const limpar = () => {
      document.getElementById(ID)?.remove();
      window.removeEventListener('afterprint', limpar);
    };
    window.addEventListener('afterprint', limpar);
    setTimeout(() => {
      window.print();
      // Navegador que não dispara afterprint não deixa a regra presa.
      setTimeout(limpar, 1000);
    });
  }

  /** "19 A 25 NOV 26" — como o período aparece no título do documento. */
  periodoPrevisao(p: PrevisaoSemanal): string {
    const MES = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
    const [ai, mi, di] = p.inicio.split('-').map(Number);
    const [af, mf, df] = p.fim.split('-').map(Number);
    const ano = String(af).slice(2);
    return mi === mf
      ? `${di} A ${df} ${MES[mf - 1]} ${ano}`
      : `${di} ${MES[mi - 1]} A ${df} ${MES[mf - 1]} ${ano}`;
  }

  /** "(5ª feira)", "(SÁBADO)", "(DOMINGO)" — o rótulo do documento. */
  diaDaPrevisao(diaSemana: number): string {
    if (diaSemana === 0) return '(DOMINGO)';
    if (diaSemana === 6) return '(SÁBADO)';
    return `(${diaSemana + 1}ª feira)`;
  }

  /** "19 NOV 26" */
  dataDaPrevisao(data: string): string {
    const MES = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
    const [a, m, d] = data.split('-').map(Number);
    return `${d} ${MES[m - 1]} ${String(a).slice(2)}`;
  }

  /** "19 de NOVEMBRO de 2026" — a data do rodapé. */
  dataPorExtenso(data: string): string {
    const MES = ['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO',
                 'AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];
    const [a, m, d] = data.split('-').map(Number);
    return `${d} de ${MES[m - 1]} de ${a}`;
  }

  hojeIso(): string {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  /** Boletim Interno do dia, montado a partir do que está publicado. */
  async abrirBoletim(data: string) {
    this.boletimAberto.set(true);
    this.boletimCarregando.set(true);
    this.boletim.set(null);
    try {
      this.boletim.set(await this.api.boletim(data));
    } catch (e) {
      console.error(e);
      this.boletimAberto.set(false);
    } finally {
      this.boletimCarregando.set(false);
    }
  }

  async abrirPrevisao() {
    this.painelAberto.set(true);
    if (!this.militares().length) {
      try {
        this.militares.set(await this.api.militares());
      } catch (e) {
        console.error(e);
      }
    }
  }

  fecharPainel() {
    this.painelAberto.set(false);
    this.previsao.set(null);
    this.busca.set('');
  }

  async escolherMilitar(m: MilitarPublico) {
    this.carregandoPrevisao.set(true);
    try {
      this.previsao.set(await this.api.previsao(m.id));
    } catch (e) {
      console.error(e);
    } finally {
      this.carregandoPrevisao.set(false);
    }
  }

  voltarParaBusca() {
    this.previsao.set(null);
  }

  // ------------------------------------------- ir do serviço para a semana

  /** Dia que a tela acabou de destacar, para o militar achar o próprio serviço. */
  readonly diaDestacado = signal<string | null>(null);

  /**
   * O mês do serviço está entre os que o brigada liberou?
   *
   * Sem isto o botão levaria a uma tela vazia: a consulta pode estar limitada
   * à semana corrente, e aí o serviço de dezembro aparece na lista mas não tem
   * para onde ir.
   */
  podeIrPara(data: string): boolean {
    return this.mesesPermitidos().includes(data.slice(0, 7));
  }

  /** Fecha a busca e abre a escala já na semana em que ele entra de serviço. */
  async irParaServico(data: string) {
    if (!this.podeIrPara(data)) return;
    this.fecharPainel();
    this.modo.set('SEMANA');
    if (this.mes() !== data.slice(0, 7)) await this.carregar(data.slice(0, 7));
    const semana = this.semanas().find((s) => s.inicio <= data && data <= s.fim);
    if (semana) this.semanaFoco.set(semana.inicio);
    this.diaDestacado.set(data);
    // A rolagem espera o Angular desenhar a semana nova.
    requestAnimationFrame(() => {
      document.querySelector('.semana')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  /**
   * Dica do nome na tabela: diz o que o ⇄ e o ⇌ querem dizer, porque o símbolo
   * sozinho não conta a história.
   */
  tituloDoMilitar(m: { trocaCom: string | null; rendidoPor: string | null }): string {
    const partes: string[] = [];
    if (m.trocaCom) partes.push(`No lugar de ${m.trocaCom}`);
    if (m.rendidoPor) partes.push(`Rendido no serviço por ${m.rendidoPor}`);
    return partes.join(' · ');
  }

  textoEmDias(n: number): string {
    if (n === 0) return 'hoje';
    if (n === 1) return 'amanhã';
    return `em ${n} dias`;
  }
}
