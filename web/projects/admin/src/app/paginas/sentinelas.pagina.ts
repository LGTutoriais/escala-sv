import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  Companhia,
  ExcecaoVaga,
  Funcao,
  Posto,
  SistemaFuncao,
  Vaga,
  dataBr,
  hojeYmd,
  nomeDoDia,
  somarDias,
} from '@escala/shared';
import { Api } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

/** Um dia da semana que está na tela, com a data de verdade. */
interface DiaDaSemana {
  data: string;
  /** 0 = domingo. */
  diaSemana: number;
  fimDeSemana: boolean;
  hoje: boolean;
}

/** Uma linha da matriz: a companhia e a cota de cada dia da semana aberta. */
interface Linha {
  /** Vazio = qualquer companhia. */
  companhia: string;
  /** Cota por data (`YYYY-MM-DD`). */
  porData: Record<string, number>;
  postos: Record<number, boolean>;
}

@Component({
  selector: 'sentinelas-pagina',
  imports: [FormsModule, RouterLink],
  templateUrl: './sentinelas.pagina.html',
  styleUrls: ['./listas.scss', './sentinelas.pagina.scss'],
})
export class SentinelasPagina {
  private readonly api = inject(Api);
  readonly auth = inject(Auth);
  private readonly avisos = inject(Avisos);

  readonly dataBr = dataBr;
  readonly nomeDoDia = nomeDoDia;

  readonly funcoes = signal<Funcao[]>([]);
  readonly postos = signal<Posto[]>([]);
  readonly companhias = signal<Companhia[]>([]);
  readonly cotasDoPeriodo = signal<ExcecaoVaga[]>([]);
  readonly carregando = signal(true);
  readonly salvando = signal(false);

  /** Ids dos serviços que esta tela edita; vazio = todos. */
  readonly escolhidas = signal<number[]>([]);
  readonly escolhendo = signal(false);

  readonly funcaoId = signal<number | null>(null);
  readonly linhas = signal<Linha[]>([]);
  private original = '';

  /** Domingo da semana que está na tela. */
  readonly inicioSemana = signal(this.domingoDe(hojeYmd()));

  readonly funcao = computed(() => this.funcoes().find((f) => f.id === this.funcaoId()) ?? null);
  readonly temMudanca = computed(() => JSON.stringify(this.linhas()) !== this.original);

  /** Os sete dias na tela, com data, dia da semana e marcação de hoje. */
  readonly dias = computed<DiaDaSemana[]>(() => {
    const hoje = hojeYmd();
    return Array.from({ length: 7 }, (_, i) => {
      const data = somarDias(this.inicioSemana(), i);
      const diaSemana = (i + 0) % 7; // começa no domingo
      return { data, diaSemana, fimDeSemana: diaSemana === 0 || diaSemana === 6, hoje: data === hoje };
    });
  });

  readonly mesDaSemana = computed(() => {
    const d = this.dias();
    const um = d[0].data.slice(0, 7);
    const outro = d[6].data.slice(0, 7);
    return um === outro ? um : `${um} / ${outro}`;
  });

  readonly ehSemanaAtual = computed(() => this.inicioSemana() === this.domingoDe(hojeYmd()));

  /** Os serviços que a tela oferece, conforme a escolha do brigada. */
  readonly funcoesDaTela = computed(() => {
    const ativas = this.funcoes().filter((f) => f.ativo);
    const ids = this.escolhidas();
    const lista = ids.length ? ativas.filter((f) => ids.includes(f.id)) : ativas;
    return [...lista].sort((a, b) => {
      const ra = (a.vagas ?? []).some((v) => v.companhia) ? 0 : 1;
      const rb = (b.vagas ?? []).some((v) => v.companhia) ? 0 : 1;
      return ra - rb || a.ordem - b.ordem;
    });
  });

  /** Total por dia, para conferir contra o efetivo previsto. */
  readonly totais = computed(() => {
    const soma: Record<string, number> = {};
    for (const d of this.dias()) {
      soma[d.data] = this.linhas().reduce((t, l) => t + (Number(l.porData[d.data]) || 0), 0);
    }
    return soma;
  });

  constructor() {
    void this.carregar();
  }

  /** Domingo da semana que contém a data. */
  private domingoDe(data: string): string {
    const dia = new Date(data + 'T00:00:00Z').getUTCDay();
    return somarDias(data, -dia);
  }

  async carregar() {
    this.carregando.set(true);
    try {
      const [funcoes, postos, companhias, config] = await Promise.all([
        this.api.funcoes(),
        this.api.postos(),
        this.api.companhias(),
        this.api.config(),
      ]);
      this.funcoes.set(funcoes);
      this.postos.set(postos);
      this.companhias.set(companhias);
      this.escolhidas.set(
        (config['funcoesSentinelas'] ?? '')
          .split(',')
          .map((x) => Number(x.trim()))
          .filter((n) => Number.isFinite(n) && n > 0),
      );
      const primeira = this.funcoesDaTela()[0];
      if (primeira) await this.escolher(primeira.id);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  // ------------------------------------------- quais serviços esta tela edita

  abrirEscolha() {
    this.escolhendo.set(true);
  }

  alternarEscolhida(id: number, marcada: boolean) {
    this.escolhidas.update((ids) =>
      marcada ? [...new Set([...ids, id])] : ids.filter((x) => x !== id),
    );
  }

  async salvarEscolha() {
    try {
      await this.api.salvarConfig({ funcoesSentinelas: this.escolhidas().join(',') });
      this.avisos.ok('Serviços desta tela atualizados.');
      this.escolhendo.set(false);
      const atual = this.funcaoId();
      const continua = this.funcoesDaTela().some((f) => f.id === atual);
      const primeira = this.funcoesDaTela()[0];
      if (!continua && primeira) await this.escolher(primeira.id);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  // ------------------------------------------------------------- navegação

  async irParaSemana(passo: number) {
    if (this.temMudanca() && !confirm('Há cotas não salvas. Trocar de semana mesmo assim?')) return;
    this.inicioSemana.update((d) => somarDias(d, passo * 7));
    const id = this.funcaoId();
    if (id) await this.escolher(id);
  }

  async voltarParaSemanaAtual() {
    if (this.temMudanca() && !confirm('Há cotas não salvas. Trocar de semana mesmo assim?')) return;
    this.inicioSemana.set(this.domingoDe(hojeYmd()));
    const id = this.funcaoId();
    if (id) await this.escolher(id);
  }

  // ------------------------------------------------------------ a matriz

  /**
   * Monta a matriz do serviço na semana que está na tela.
   *
   * Cada célula é a cota **daquele dia**: o que estiver gravado como cota do dia
   * vence; o que não estiver cai no padrão da vaga. Uma linha por companhia
   * cadastrada, mais a "qualquer companhia" — mesmo as sem vaga ainda, porque é
   * o que o brigada vem preencher.
   */
  async escolher(id: number) {
    const f = this.funcoes().find((x) => x.id === id);
    if (!f) return;
    this.funcaoId.set(id);

    let cotas: ExcecaoVaga[] = [];
    try {
      cotas = await this.api.excecoesDaFuncao(id, this.dias()[0].data, this.dias()[6].data);
    } catch {
      cotas = [];
    }
    this.cotasDoPeriodo.set(cotas);

    const vagas = f.vagas ?? [];
    const corrida = f.sistema === 'CORRIDA';
    const padraoDe = (companhia: string, dia: DiaDaSemana): number =>
      vagas
        .filter((v) => (v.companhia ?? '').toLowerCase() === companhia.toLowerCase())
        .reduce((t, v) => {
          if (v.diasSemana?.length) {
            return t + (v.diasSemana.includes(dia.diaSemana) ? (v.qtd ?? 0) : 0);
          }
          if (corrida) return t + v.qtdCorrida;
          return t + (dia.fimDeSemana ? v.qtdVermelha : v.qtdPreta);
        }, 0);

    const nomes = this.companhias().filter((c) => c.ativo).map((c) => c.nome);
    // Companhia que já tem vaga nesta função mas saiu do cadastro não pode
    // desaparecer da tela: desapareceria também da escala, sem aviso.
    for (const v of vagas) {
      const nome = v.companhia ?? '';
      if (nome && !nomes.some((n) => n.toLowerCase() === nome.toLowerCase())) nomes.push(nome);
    }

    const postosPadrao = (vagas[0]?.postoIds ?? []).slice();
    const monta = (companhia: string): Linha => {
      const minhas = vagas.filter(
        (v) => (v.companhia ?? '').toLowerCase() === companhia.toLowerCase(),
      );
      const porData: Record<string, number> = {};
      for (const d of this.dias()) {
        const cota = cotas.find(
          (c) => c.data === d.data && c.companhia.toLowerCase() === companhia.toLowerCase(),
        );
        porData[d.data] = cota ? cota.qtd : padraoDe(companhia, d);
      }
      const ids = minhas[0]?.postoIds ?? postosPadrao;
      return { companhia, porData, postos: Object.fromEntries(ids.map((p) => [p, true])) };
    };

    const linhas = [monta(''), ...nomes.map(monta)];
    this.linhas.set(linhas);
    this.original = JSON.stringify(linhas);
  }

  mudarCota(indice: number, data: string, valor: unknown) {
    const n = Math.max(0, Math.min(200, Number(valor) || 0));
    this.linhas.update((lista) =>
      lista.map((l, i) => (i === indice ? { ...l, porData: { ...l.porData, [data]: n } } : l)),
    );
  }

  alternarPosto(indice: number, postoId: number, marcado: boolean) {
    this.linhas.update((lista) =>
      lista.map((l, i) =>
        i === indice ? { ...l, postos: { ...l.postos, [postoId]: marcado } } : l,
      ),
    );
  }

  /** Copia o primeiro dia de expediente para os outros da semana. */
  repetirNaSemana(indice: number) {
    this.linhas.update((lista) =>
      lista.map((l, i) => {
        if (i !== indice) return l;
        const uteis = this.dias().filter((d) => !d.fimDeSemana);
        if (!uteis.length) return l;
        const base = Number(l.porData[uteis[0].data]) || 0;
        const porData = { ...l.porData };
        for (const d of uteis) porData[d.data] = base;
        return { ...l, porData };
      }),
    );
  }

  postosDaLinha(l: Linha): number[] {
    return this.postos().filter((p) => l.postos[p.id]).map((p) => p.id);
  }

  /** Linha com cota mas sem posto não escala ninguém: vale avisar. */
  readonly semPosto = computed(() =>
    this.linhas().filter(
      (l) => this.dias().some((d) => Number(l.porData[d.data]) > 0) && !this.postosDaLinha(l).length,
    ),
  );

  /** A célula tem cota própria gravada, diferente do padrão? */
  temCotaDoDia(l: Linha, data: string): boolean {
    return this.cotasDoPeriodo().some(
      (c) => c.data === data && c.companhia.toLowerCase() === l.companhia.toLowerCase(),
    );
  }

  async salvar() {
    const id = this.funcaoId();
    if (!id) return;
    if (this.semPosto().length) {
      this.avisos.atencao(
        'Há linha com cota mas sem posto marcado. Sem posto elegível, a vaga não escala ninguém.',
      );
      return;
    }

    this.salvando.set(true);
    try {
      // O padrão da função carrega os POSTOS de cada companhia, então ele é
      // gravado junto: sem uma linha de vaga para a companhia, a cota do dia
      // não teria quem pudesse preenchê-la.
      const vagas: Vaga[] = this.linhas()
        .map((l) => {
          const postoIds = this.postosDaLinha(l);
          const cotas = this.dias().map((d) => Number(l.porData[d.data]) || 0);
          const maior = Math.max(0, ...cotas);
          return { l, postoIds, maior };
        })
        .filter((x) => x.maior > 0 && x.postoIds.length)
        .map(({ l, postoIds, maior }) => ({
          postoIds,
          companhia: l.companhia,
          // O padrão é a maior cota da semana; o dia a dia vem das cotas de
          // data, gravadas em seguida.
          qtdPreta: maior,
          qtdVermelha: maior,
          qtdCorrida: maior,
          diasSemana: null,
          qtd: null,
        }));
      await this.api.salvarVagas(id, vagas);

      const excecoes = this.linhas().flatMap((l) =>
        this.dias().map((d) => ({
          companhia: l.companhia,
          data: d.data,
          qtd: Number(l.porData[d.data]) || 0,
        })),
      );
      const r = await this.api.salvarCotasDoPeriodo(id, excecoes);
      this.avisos.ok(
        `Cotas da semana salvas (${r.gravadas} do dia, ${r.apagadas} que voltaram ao padrão). ` +
          'Gere a escala de novo para valerem.',
      );
      this.funcoes.set(await this.api.funcoes());
      await this.escolher(id);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.salvando.set(false);
    }
  }

  nomeDaLinha(l: Linha): string {
    return l.companhia || 'Qualquer companhia';
  }

  rotuloSistema(s: SistemaFuncao | undefined): string {
    return s === 'CORRIDA' ? 'escala corrida' : 'preta e vermelha';
  }
}
