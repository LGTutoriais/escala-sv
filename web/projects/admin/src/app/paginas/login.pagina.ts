import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { creditoComAno } from '@escala/shared';
import { Auth } from '../nucleo/auth';
import { mensagemDoErro } from '../nucleo/interceptor';

@Component({
  selector: 'login-pagina',
  imports: [FormsModule],
  template: `
    <div class="tela gee">
      <form class="cartao caixa" (ngSubmit)="entrar()">
        <div class="cabeca">
          <span class="emblema" aria-hidden="true">🪖</span>
          <h1>Escala de Serviço</h1>
          <p class="suave pequeno">Gerência da escala de serviço</p>
        </div>
        <div class="linha-sinal"></div>

        <div class="corpo">
          @if (erro()) {
            <div class="aviso aviso-erro">{{ erro() }}</div>
          }

          <div class="campo">
            <label for="login">Usuário</label>
            <input id="login" name="login" type="text" autocomplete="username" required
                   [ngModel]="login()" (ngModelChange)="login.set($event)" />
          </div>

          <div class="campo">
            <label for="senha">Senha</label>
            <input id="senha" name="senha" type="password" autocomplete="current-password" required
                   [ngModel]="senha()" (ngModelChange)="senha.set($event)" />
          </div>

          <button class="btn btn-primario btn-g largo" type="submit" [disabled]="ocupado()">
            {{ ocupado() ? 'Entrando…' : 'Entrar' }}
          </button>
        </div>
      </form>
      <p class="credito">{{ credito }}</p>
    </div>
  `,
  styles: [
    `
      .tela {
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 1.5rem;
      }
      .caixa {
        width: 100%;
        max-width: 392px;
        overflow: hidden;
        box-shadow: var(--sombra-forte);
        border-color: rgba(255, 255, 255, .22);
      }
      .cabeca { padding: 1.5rem 1.4rem 1rem; text-align: center; }
      .emblema { font-size: 2.1rem; display: block; line-height: 1; margin-bottom: .45rem; }
      .cabeca h1 { font-size: 1.32rem; letter-spacing: -.01em; }
      .corpo { padding: 1.2rem 1.4rem 1.6rem; }
      .largo { width: 100%; margin-top: .5rem; }
      .credito {
        position: absolute;
        bottom: 1.1rem;
        left: 0;
        right: 0;
        text-align: center;
        font-size: .78rem;
        color: rgba(214, 245, 233, .72);
        margin: 0;
      }
      .tela { position: relative; }
    `,
  ],
})
export class LoginPagina {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);

  readonly credito = creditoComAno();
  readonly login = signal('');
  readonly senha = signal('');
  readonly erro = signal<string | null>(null);
  readonly ocupado = signal(false);

  async entrar() {
    if (this.ocupado()) return;
    this.erro.set(null);
    this.ocupado.set(true);
    try {
      await this.auth.entrar(this.login().trim(), this.senha());
      await this.router.navigate([this.auth.ehAdmin() ? '/painel' : '/dia']);
    } catch (e) {
      this.erro.set(mensagemDoErro(e));
    } finally {
      this.ocupado.set(false);
    }
  }
}
