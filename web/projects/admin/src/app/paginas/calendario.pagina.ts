import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DiaCalendario, TipoEscala, dataBr, hojeYmd, nomeDoMes } from '@escala/shared';
import { Api } from '../nucleo/api';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

@Component({
  selector: 'calendario-pagina',
  imports: [FormsModule],
  templateUrl: './calendario.pagina.html',
  styleUrl: './calendario.pagina.scss',
})
export class CalendarioPagina {
  private readonly api = inject(Api);
  private readonly avisos = inject(Avisos);

  readonly mes = signal(hojeYmd().slice(0, 7));
  readonly dias = signal<DiaCalendario[]>([]);
  readonly carregando = signal(true);
  readonly editando = signal<{ dia: DiaCalendario; tipo: TipoEscala; descricao: string } | null>(null);

  readonly dataBr = dataBr;
  readonly hoje = hojeYmd();
  readonly nomeDoMes = nomeDoMes;
  readonly diasDaSemana = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

  /** Semanas de domingo a sábado, com buracos antes do dia 1. */
  readonly semanas = computed(() => {
    const lista = this.dias();
    if (!lista.length) return [];
    const celulas: (DiaCalendario | null)[] = [];
    for (let i = 0; i < lista[0].diaSemana; i++) celulas.push(null);
    celulas.push(...lista);
    while (celulas.length % 7 !== 0) celulas.push(null);
    const semanas: (DiaCalendario | null)[][] = [];
    for (let i = 0; i < celulas.length; i += 7) semanas.push(celulas.slice(i, i + 7));
    return semanas;
  });

  constructor() {
    void this.carregar();
  }

  async carregar() {
    this.carregando.set(true);
    try {
      const [ano, mes] = this.mes().split('-').map(Number);
      const inicio = `${this.mes()}-01`;
      const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
      const fim = `${this.mes()}-${String(ultimo).padStart(2, '0')}`;
      this.dias.set(await this.api.calendario(inicio, fim));
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  async mudarMes(valor: string) {
    if (!/^\d{4}-\d{2}$/.test(valor)) return;
    this.mes.set(valor);
    await this.carregar();
  }

  async navegar(delta: number) {
    const [ano, mes] = this.mes().split('-').map(Number);
    const d = new Date(Date.UTC(ano, mes - 1 + delta, 1));
    await this.mudarMes(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }

  abrir(dia: DiaCalendario) {
    this.editando.set({ dia, tipo: dia.tipo, descricao: dia.descricao });
  }

  mudarTipo(tipo: TipoEscala) {
    const atual = this.editando();
    if (atual) this.editando.set({ ...atual, tipo });
  }

  mudarDescricao(descricao: string) {
    const atual = this.editando();
    if (atual) this.editando.set({ ...atual, descricao });
  }

  /** Requisitos 4 e 15: virar um dia de preta para vermelha, ou o contrário. */
  async salvar() {
    const e = this.editando();
    if (!e) return;
    try {
      if (e.tipo === e.dia.padrao) {
        // Voltou ao padrão do calendário: a exceção deixa de existir.
        if (e.dia.excecao) await this.api.limparDia(e.dia.data);
      } else {
        await this.api.definirDia(e.dia.data, e.tipo, e.descricao);
      }
      this.avisos.ok('Calendário atualizado. Gere a escala de novo para valer.');
      this.editando.set(null);
      await this.carregar();
    } catch (err) {
      this.avisos.erro(mensagemDoErro(err));
    }
  }

  async restaurar(dia: DiaCalendario) {
    try {
      await this.api.limparDia(dia.data);
      this.avisos.ok('Dia restaurado ao padrão.');
      this.editando.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  numeroDoDia(d: DiaCalendario) {
    return Number(d.data.slice(8, 10));
  }
}
