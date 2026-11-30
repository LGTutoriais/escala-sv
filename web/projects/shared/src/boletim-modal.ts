import { Component, input, output, signal } from '@angular/core';
import { Boletim } from './tipos';
import { copiarComFormatacao, copiarTexto } from './copiar';

/**
 * Janela com o Boletim Interno do dia, pronto para copiar. É a mesma nas duas
 * interfaces: o brigada copia pelo painel, a tropa copia pela tela da escala.
 */
@Component({
  selector: 'boletim-modal',
  template: `
    <div class="cortina" (click)="fechar.emit()">
      <div class="modal largo" (click)="$event.stopPropagation()">
        <div class="modal-cabeca">
          <h2>Boletim Interno</h2>
          <button class="btn btn-sutil" (click)="fechar.emit()" aria-label="Fechar">✕</button>
        </div>

        <div class="modal-corpo">
          @if (carregando()) {
            <p class="carregando">Montando o boletim…</p>
          } @else if (boletim(); as b) {
            <p class="pequeno suave">
              Confira e copie. O negrito já vai junto: só o posto e o nome dos militares
              ficam sem, como no modelo da OM.
            </p>
            <div class="previa" [innerHTML]="b.html"></div>
          } @else {
            <p class="vazio">Não foi possível montar o boletim deste dia.</p>
          }

          @if (recado(); as r) {
            <div class="aviso" [class.aviso-ok]="!falhou()" [class.aviso-erro]="falhou()">{{ r }}</div>
          }
        </div>

        <div class="modal-pe">
          <button class="btn" (click)="fechar.emit()">Fechar</button>
          <button class="btn" (click)="copiarSimples()" [disabled]="!boletim()">
            Copiar sem formatação
          </button>
          <button class="btn btn-primario" (click)="copiar()" [disabled]="!boletim()">
            🗒️ Copiar para BI
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      .previa {
        border: 1px solid var(--borda);
        border-radius: var(--raio-p);
        padding: 1rem 1.1rem;
        background: var(--superficie-2);
        font-size: .94rem;
        line-height: 1.6;
        max-height: 55vh;
        overflow-y: auto;
        white-space: pre-wrap;
      }
      .modal-pe { flex-wrap: wrap; }
    `,
  ],
})
export class BoletimModal {
  readonly boletim = input<Boletim | null>(null);
  readonly carregando = input(false);
  readonly fechar = output<void>();

  readonly recado = signal<string | null>(null);
  readonly falhou = signal(false);

  async copiar() {
    const b = this.boletim();
    if (!b) return;
    const r = await copiarComFormatacao(b.html, b.texto);
    this.falhou.set(r === 'falhou');
    this.recado.set(
      r === 'formatado'
        ? 'Copiado com a formatação. Cole no boletim.'
        : r === 'simples'
          ? 'Copiado sem formatação: este navegador não deixou levar o negrito.'
          : 'Não consegui copiar. Selecione o texto acima e use Ctrl+C.',
    );
  }

  async copiarSimples() {
    const b = this.boletim();
    if (!b) return;
    const deuCerto = await copiarTexto(b.texto);
    this.falhou.set(!deuCerto);
    this.recado.set(
      deuCerto
        ? 'Copiado como texto simples.'
        : 'Não consegui copiar. Selecione o texto acima e use Ctrl+C.',
    );
  }
}
