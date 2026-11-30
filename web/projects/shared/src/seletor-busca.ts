import { Component, ElementRef, computed, inject, input, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

export interface OpcaoBusca {
  /** Valor devolvido na seleção. `null` representa "nenhum". */
  valor: number | null;
  /** O que o operador lê e por onde a busca procura. */
  rotulo: string;
  /** Linha secundária, também pesquisável (folga, companhia, posto). */
  detalhe?: string;
  /** Impede a escolha sem esconder a opção da lista. */
  desabilitada?: boolean;
}

/**
 * Lista de escolha com campo de busca.
 *
 * Um `<select>` com sessenta 3º Sgt obriga a rolar procurando o nome, e nas
 * telas de lançamento isso acontece várias vezes por dia. Aqui o operador
 * digita parte do nome, do posto ou da companhia e a lista encurta.
 *
 * A busca ignora acentos e maiúsculas, e casa qualquer pedaço — digitar "BAR"
 * acha "J BARROS" e "D BARBOSA".
 */
@Component({
  selector: 'seletor-busca',
  imports: [FormsModule],
  template: `
    <div class="sb" [class.sb-aberto]="aberto()">
      <button
        type="button"
        class="sb-campo"
        [disabled]="desabilitado()"
        [attr.aria-expanded]="aberto()"
        [attr.aria-label]="rotuloAcessivel()"
        (click)="alternar()"
      >
        <span class="sb-valor" [class.sb-vazio]="!selecionada()">
          {{ selecionada()?.rotulo ?? textoVazio() }}
        </span>
        <span class="sb-seta" aria-hidden="true">▾</span>
      </button>

      @if (aberto()) {
        <div class="sb-painel">
          <input
            #campo
            class="sb-busca"
            type="text"
            [placeholder]="'Buscar…'"
            [ngModel]="termo()"
            (ngModelChange)="termo.set($event)"
            (keydown.escape)="fechar()"
            (keydown.enter)="escolherPrimeira()"
          />
          <ul class="sb-lista" role="listbox">
            @for (o of filtradas(); track o.valor) {
              <li
                role="option"
                [attr.aria-selected]="o.valor === valor()"
                [class.sb-marcada]="o.valor === valor()"
                [class.sb-desabilitada]="o.desabilitada"
                (click)="escolher(o)"
              >
                <span class="sb-rotulo">{{ o.rotulo }}</span>
                @if (o.detalhe) {
                  <span class="sb-detalhe">{{ o.detalhe }}</span>
                }
              </li>
            } @empty {
              <li class="sb-nada">Nada encontrado para “{{ termo() }}”.</li>
            }
          </ul>
        </div>
      }
    </div>
  `,
  styleUrl: './estilos/seletor-busca.scss',
})
export class SeletorBusca {
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);

  readonly opcoes = input.required<OpcaoBusca[]>();
  readonly valor = model<number | null>(null);
  readonly textoVazio = input('— escolher —');
  readonly desabilitado = input(false);
  readonly rotuloAcessivel = input('Escolher');

  readonly aberto = signal(false);
  readonly termo = signal('');

  readonly selecionada = computed(() => {
    const v = this.valor();
    return this.opcoes().find((o) => o.valor === v) ?? null;
  });

  readonly filtradas = computed(() => {
    const t = normalizar(this.termo());
    if (!t) return this.opcoes();
    const pedacos = t.split(' ').filter(Boolean);
    return this.opcoes().filter((o) => {
      const alvo = normalizar(`${o.rotulo} ${o.detalhe ?? ''}`);
      return pedacos.every((p) => alvo.includes(p));
    });
  });

  alternar() {
    if (this.desabilitado()) return;
    this.aberto.set(!this.aberto());
    if (this.aberto()) {
      this.termo.set('');
      // O foco vai para a busca para dar logo o que digitar.
      setTimeout(() => this.host.nativeElement.querySelector<HTMLInputElement>('.sb-busca')?.focus());
    }
  }

  fechar() {
    this.aberto.set(false);
  }

  escolher(o: OpcaoBusca) {
    if (o.desabilitada) return;
    this.valor.set(o.valor);
    this.fechar();
  }

  /** Enter escolhe a primeira da lista: o caminho de quem digitou o nome todo. */
  escolherPrimeira() {
    const primeira = this.filtradas().find((o) => !o.desabilitada);
    if (primeira) this.escolher(primeira);
  }
}

/** Sem acento, sem maiúscula: "José" e "JOSE" procuram a mesma coisa. */
function normalizar(t: string): string {
  return t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}
