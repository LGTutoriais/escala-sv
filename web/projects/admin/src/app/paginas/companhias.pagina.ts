import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Companhia } from '@escala/shared';
import { Api } from '../nucleo/api';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

@Component({
  selector: 'companhias-pagina',
  imports: [FormsModule, DragDropModule],
  templateUrl: './companhias.pagina.html',
  styleUrl: './listas.scss',
})
export class CompanhiasPagina {
  private readonly api = inject(Api);
  private readonly avisos = inject(Avisos);

  readonly companhias = signal<Companhia[]>([]);
  readonly carregando = signal(true);
  readonly editando = signal<Partial<Companhia> | null>(null);

  constructor() {
    void this.carregar();
  }

  async carregar() {
    this.carregando.set(true);
    try {
      this.companhias.set(await this.api.companhias());
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  nova() {
    this.editando.set({ nome: '', ativo: true });
  }

  editar(c: Companhia) {
    this.editando.set({ ...c });
  }

  async salvar() {
    const c = this.editando();
    if (!c?.nome?.trim()) {
      this.avisos.atencao('Informe o nome da companhia.');
      return;
    }
    const corpo = { nome: c.nome.trim(), ativo: c.ativo ?? true };
    try {
      if (c.id) await this.api.salvarCompanhia(c.id, corpo);
      else await this.api.criarCompanhia(corpo);
      // Renomear arrasta o nome para o efetivo, as vagas e os usuários, então
      // vale dizer o que aconteceu além de "salvo".
      this.avisos.ok(c.id ? 'Companhia salva — o efetivo e as vagas acompanharam.' : 'Companhia criada.');
      this.editando.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async remover(c: Companhia) {
    if (!confirm(`Remover a companhia "${c.nome}"?`)) return;
    try {
      await this.api.removerCompanhia(c.id);
      this.avisos.ok('Companhia removida.');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async aoSoltar(evento: CdkDragDrop<Companhia[]>) {
    const lista = [...this.companhias()];
    moveItemInArray(lista, evento.previousIndex, evento.currentIndex);
    this.companhias.set(lista);
    try {
      await this.api.ordenarCompanhias(lista.map((c) => c.id));
      this.avisos.ok('Ordem atualizada.');
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
      await this.carregar();
    }
  }
}
