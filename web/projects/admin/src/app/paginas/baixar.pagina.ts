import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { dataBr, hojeYmd, somarDias } from '@escala/shared';
import { Api } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

/**
 * Baixar a escala em `.xlsx`.
 *
 * É para o brigada ter a escala no pendrive ou no computador: se a rede cair na
 * véspera do fim de semana, o arquivo responde quem está de serviço. Não
 * substitui o backup do sistema, que é o `.sql` da outra aba — este é legível
 * por quem precisa consultar, não por quem precisa restaurar.
 */
@Component({
  selector: 'baixar-pagina',
  imports: [FormsModule, RouterLink],
  templateUrl: './baixar.pagina.html',
  styleUrl: './listas.scss',
})
export class BaixarPagina {
  private readonly api = inject(Api);
  private readonly avisos = inject(Avisos);
  readonly auth = inject(Auth);

  readonly inicio = signal(hojeYmd());
  readonly fim = signal(somarDias(hojeYmd(), 30));
  readonly baixando = signal(false);

  readonly dataBr = dataBr;

  readonly dias = computed(() => {
    const a = new Date(this.inicio() + 'T00:00:00Z').getTime();
    const b = new Date(this.fim() + 'T00:00:00Z').getTime();
    if (Number.isNaN(a) || Number.isNaN(b)) return 0;
    return Math.round((b - a) / 86_400_000) + 1;
  });

  readonly periodoValido = computed(() => this.dias() > 0 && this.dias() <= 400);

  /** Atalhos para os períodos que o brigada pede na prática. */
  atalho(qual: 'MES' | 'PROXIMO' | 'SEMANA' | 'HORIZONTE') {
    const hoje = hojeYmd();
    if (qual === 'SEMANA') {
      this.inicio.set(hoje);
      this.fim.set(somarDias(hoje, 6));
      return;
    }
    if (qual === 'HORIZONTE') {
      this.inicio.set(hoje);
      this.fim.set(somarDias(hoje, 30));
      return;
    }
    const [ano, mes] = hoje.split('-').map(Number);
    const alvo = qual === 'MES' ? mes : mes + 1;
    const primeiro = new Date(Date.UTC(ano, alvo - 1, 1));
    const ultimo = new Date(Date.UTC(ano, alvo, 0));
    this.inicio.set(primeiro.toISOString().slice(0, 10));
    this.fim.set(ultimo.toISOString().slice(0, 10));
  }

  async baixar() {
    if (this.baixando() || !this.periodoValido()) return;
    this.baixando.set(true);
    try {
      const blob = await this.api.baixarEscalaXlsx(this.inicio(), this.fim());
      const nome = `escala-${this.inicio()}-a-${this.fim()}.xlsx`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = nome;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Revoga depois do clique: antes disso o download morre no meio.
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      this.avisos.ok(`${nome} baixado. Guarde fora do servidor.`);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.baixando.set(false);
    }
  }
}
