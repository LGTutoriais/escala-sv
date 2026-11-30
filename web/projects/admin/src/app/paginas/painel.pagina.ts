import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import {
  Alerta,
  Funcao,
  Problemas,
  ResultadoAplicar,
  ResultadoRegerar,
  StatusEscala,
  dataBr,
  dataHoraBr,
  hojeYmd,
  somarDias,
} from '@escala/shared';
import { Api } from '../nucleo/api';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

@Component({
  selector: 'painel-pagina',
  imports: [FormsModule, RouterLink],
  templateUrl: './painel.pagina.html',
  styleUrl: './painel.pagina.scss',
})
export class PainelPagina {
  private readonly api = inject(Api);
  private readonly avisos = inject(Avisos);

  readonly status = signal<StatusEscala | null>(null);
  readonly problemas = signal<Problemas | null>(null);
  readonly carregando = signal(true);
  readonly conferindo = signal(false);
  readonly aplicando = signal(false);
  readonly resultado = signal<ResultadoAplicar | null>(null);

  // ------------------------------------- refazer um serviço a partir de um dia
  /**
   * O ajuste fino da geração.
   *
   * "Aplicar atualização" refaz tudo de hoje até o fim do horizonte, e é o que
   * se usa no dia a dia. Isto aqui é para depois de corrigir folga à mão: o
   * brigada escolhe **um serviço** e **de que dia em diante**, e só aquilo é
   * redistribuído — o que já estava acertado antes da data, e os outros
   * serviços, ficam como estão.
   */
  readonly funcoes = signal<Funcao[]>([]);
  readonly regerar = signal({
    funcaoId: null as number | null,
    inicio: hojeYmd(),
    fim: '',
    incluirManuais: false,
  });
  readonly regerando = signal(false);
  /** Parâmetro aberto para o acerto do começo de uso; o Painel não deixa esquecer. */
  readonly trocaRetroativa = signal(false);
  readonly resultadoRegerar = signal<ResultadoRegerar | null>(null);

  mudarRegerar(campo: 'funcaoId' | 'inicio' | 'fim' | 'incluirManuais', valor: unknown) {
    this.regerar.update((r) => ({ ...r, [campo]: valor }));
  }

  async refazerFuncao() {
    const r = this.regerar();
    if (!r.funcaoId) {
      this.avisos.atencao('Escolha o serviço que vai ser refeito.');
      return;
    }
    const nome = this.funcoes().find((f) => f.id === r.funcaoId)?.nome ?? 'o serviço';
    if (
      r.incluirManuais &&
      !confirm(
        `Refazer ${nome} de ${dataBr(r.inicio)} em diante vai APAGAR também os lançamentos ` +
          'feitos à mão nesse período, inclusive trocas e rendições. Continuar?',
      )
    ) {
      return;
    }
    this.regerando.set(true);
    try {
      const res = await this.api.regerarFuncao({
        funcaoId: r.funcaoId,
        inicio: r.inicio,
        fim: r.fim || undefined,
        incluirManuais: r.incluirManuais,
      });
      this.resultadoRegerar.set(res);
      this.avisos.ok(
        `${res.funcao}: ${res.criadas} serviço(s) distribuído(s) de ${dataBr(res.inicio)} a ` +
          `${dataBr(res.fim)}. Aplique a atualização para a tropa ver.`,
      );
      if (res.vagasEmAberto.length) {
        this.avisos.atencao(`${res.vagasEmAberto.length} vaga(s) ficaram em aberto no período.`);
      }
      if (res.confiraAntiguidade) {
        this.avisos.atencao(
          'Este serviço tem par de antiguidade com outro: confira na conferência abaixo.',
        );
      }
      await this.conferir();
      this.status.set(await this.api.status());
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.regerando.set(false);
    }
  }

  readonly dataBr = dataBr;
  readonly dataHoraBr = dataHoraBr;
  readonly amanha = somarDias(hojeYmd(), 1);

  constructor() {
    void this.carregar();
  }

  async carregar() {
    this.carregando.set(true);
    try {
      const [status, funcoes, config] = await Promise.all([
        this.api.status(),
        this.api.funcoes(),
        this.api.config(),
      ]);
      this.status.set(status);
      this.trocaRetroativa.set(config['trocaRetroativa'] === 'true');
      this.funcoes.set(funcoes.filter((f) => f.ativo && f.contaFolga));
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
    void this.conferir();
  }

  /**
   * Confere a escala que está gravada, sem gerar nada. Pega o descompasso mais
   * comum: dispensa lançada ou militar desativado depois da última geração.
   */
  async conferir() {
    this.conferindo.set(true);
    try {
      this.problemas.set(await this.api.problemas());
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.conferindo.set(false);
    }
  }

  /** Requisito 23: gera até hoje + horizonte e publica para a tropa. */
  async aplicar() {
    if (this.aplicando()) return;
    this.aplicando.set(true);
    this.resultado.set(null);
    try {
      const r = await this.api.aplicar();
      this.resultado.set(r);
      this.avisos.ok(
        `Escala atualizada até ${dataBr(r.fim)} e publicada para a tropa (${r.criadas} serviços).`,
      );
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.aplicando.set(false);
    }
  }

  /** Agrupa os alertas por dia para a lista não ficar enorme. */
  resumirAlertas(lista: Alerta[]) {
    const porDia = new Map<string, Alerta[]>();
    for (const a of lista) {
      const atual = porDia.get(a.data);
      if (atual) atual.push(a);
      else porDia.set(a.data, [a]);
    }
    return [...porDia.entries()].map(([data, alertas]) => ({ data, alertas }));
  }
}
