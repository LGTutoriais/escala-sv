import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Avisos } from './nucleo/avisos';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: `
    <router-outlet />
    <div class="pilha-avisos">
      @for (a of avisos.lista(); track a.id) {
        <div class="aviso-flutuante" [class.erro]="a.tipo === 'erro'" [class.ok]="a.tipo === 'ok'"
             [class.atencao]="a.tipo === 'atencao'" (click)="avisos.fechar(a.id)">
          {{ a.texto }}
        </div>
      }
    </div>
  `,
  styles: [
    `
      .pilha-avisos {
        position: fixed;
        right: 1rem;
        bottom: 1rem;
        display: flex;
        flex-direction: column;
        gap: .5rem;
        z-index: 100;
        max-width: min(420px, calc(100vw - 2rem));
      }
      .aviso-flutuante {
        padding: .7rem .9rem;
        border-radius: var(--raio-p);
        box-shadow: var(--sombra-forte);
        font-size: .9rem;
        cursor: pointer;
        border: 1px solid;
        background: var(--superficie);
      }
      .aviso-flutuante.ok { background: var(--ok-fundo); border-color: #bfe0cb; color: var(--ok); }
      .aviso-flutuante.erro { background: var(--perigo-fundo); border-color: var(--vermelha-borda); color: var(--vermelha-forte); }
      .aviso-flutuante.atencao { background: var(--aviso-fundo); border-color: #f0dcae; color: var(--aviso); }
    `,
  ],
})
export class App {
  readonly avisos = inject(Avisos);
}
