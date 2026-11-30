import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MilitarParaEscala, SistemaFuncao } from '@escala/shared';
import { Api } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

@Component({
  selector: 'escala-militar-pagina',
  imports: [FormsModule],
  templateUrl: './escala-militar.pagina.html',
  styleUrl: './listas.scss',
})
export class EscalaMilitarPagina {
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  private readonly avisos = inject(Avisos);

  readonly militares = signal<MilitarParaEscala[]>([]);
  readonly carregando = signal(true);
  readonly filtro = signal('');
  readonly ehAdmin = this.auth.ehAdmin;
  /** Em qual militar a gravação está em curso, para travar só a linha dele. */
  readonly salvando = signal<number | null>(null);

  readonly companhias = computed(() => {
    const nomes = new Set(this.militares().map((m) => m.companhia).filter(Boolean));
    return [...nomes].sort((a, b) => a.localeCompare(b));
  });

  readonly visiveis = computed(() => {
    const termo = this.filtro().trim().toLowerCase();
    if (!termo) return this.militares();
    return this.militares().filter((m) =>
      `${m.postoAbrev} ${m.nomeGuerra} ${m.companhia}`.toLowerCase().includes(termo),
    );
  });

  /** Quantos de cada escala, para o sargenteante ver o retrato da companhia. */
  readonly resumo = computed(() => {
    const todos = this.militares();
    return {
      corrida: todos.filter((m) => m.sistemaEscala === 'CORRIDA').length,
      pretaVermelha: todos.filter((m) => m.sistemaEscala === 'PRETA_VERMELHA').length,
      doServico: todos.filter((m) => !m.sistemaEscala).length,
    };
  });

  constructor() {
    void this.carregar();
  }

  async carregar() {
    this.carregando.set(true);
    try {
      this.militares.set(await this.api.militaresParaEscala());
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  async definir(m: MilitarParaEscala, valor: string) {
    const sistema = (valor || null) as SistemaFuncao | null;
    if (sistema === m.sistemaEscala) return;
    this.salvando.set(m.id);
    try {
      await this.api.definirEscalaDoMilitar(m.id, sistema);
      this.militares.update((lista) =>
        lista.map((x) => (x.id === m.id ? { ...x, sistemaEscala: sistema } : x)),
      );
      this.avisos.ok(`${m.nomeGuerra}: ${this.rotulo(sistema).toLowerCase()}.`);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
      // A lista volta ao que o servidor tem: o select já mudou na tela.
      await this.carregar();
    } finally {
      this.salvando.set(null);
    }
  }

  rotulo(sistema: SistemaFuncao | null): string {
    if (sistema === 'CORRIDA') return 'Escala corrida';
    if (sistema === 'PRETA_VERMELHA') return 'Preta e vermelha';
    return 'Segue o serviço';
  }
}
