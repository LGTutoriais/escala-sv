import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Posto } from '@escala/shared';
import { Api } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

@Component({
  selector: 'postos-pagina',
  imports: [FormsModule, DragDropModule],
  templateUrl: './postos.pagina.html',
  styleUrl: './listas.scss',
})
export class PostosPagina {
  private readonly api = inject(Api);
  readonly auth = inject(Auth);
  private readonly avisos = inject(Avisos);

  readonly postos = signal<Posto[]>([]);
  readonly carregando = signal(true);
  readonly editando = signal<Partial<Posto> | null>(null);

  constructor() {
    void this.carregar();
  }

  async carregar() {
    this.carregando.set(true);
    try {
      this.postos.set(await this.api.postos());
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  novo() {
    // Graduação nova nasce restrita ao gerente: é o lado seguro de errar.
    this.editando.set({ nome: '', abreviacao: '', ativo: true, soGerenteEdita: true });
  }

  editar(p: Posto) {
    this.editando.set({ ...p });
  }

  async salvar() {
    const p = this.editando();
    if (!p?.nome?.trim() || !p.abreviacao?.trim()) {
      this.avisos.atencao('Informe o nome e a abreviação do posto.');
      return;
    }
    const corpo = {
      nome: p.nome.trim(),
      abreviacao: p.abreviacao.trim(),
      ativo: p.ativo ?? true,
      soGerenteEdita: p.soGerenteEdita ?? true,
    };
    try {
      if (p.id) await this.api.salvarPosto(p.id, corpo);
      else await this.api.criarPosto(corpo);
      this.avisos.ok('Posto salvo.');
      this.editando.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async remover(p: Posto) {
    if (!confirm(`Remover o posto "${p.nome}"?`)) return;
    try {
      await this.api.removerPosto(p.id);
      this.avisos.ok('Posto removido.');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  /** Requisito 20: hierarquia por arrasto — o topo é o posto mais alto. */
  async aoSoltar(evento: CdkDragDrop<Posto[]>) {
    const lista = [...this.postos()];
    moveItemInArray(lista, evento.previousIndex, evento.currentIndex);
    this.postos.set(lista);
    try {
      await this.api.ordenarPostos(lista.map((p) => p.id));
      this.avisos.ok('Hierarquia atualizada.');
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
      await this.carregar();
    }
  }
}
