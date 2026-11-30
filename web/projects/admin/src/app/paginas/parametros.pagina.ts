import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

@Component({
  selector: 'parametros-pagina',
  imports: [FormsModule],
  templateUrl: './parametros.pagina.html',
  styleUrl: './listas.scss',
})
export class ParametrosPagina {
  private readonly api = inject(Api);
  private readonly avisos = inject(Avisos);
  private readonly auth = inject(Auth);

  readonly config = signal<Record<string, string>>({});
  readonly carregando = signal(true);
  readonly senhaAtual = signal('');
  readonly novaSenha = signal('');
  readonly confirmaSenha = signal('');

  constructor() {
    void this.carregar();
  }


  async carregar() {
    this.carregando.set(true);
    try {
      this.config.set(await this.api.config());
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  mudar(chave: string, valor: unknown) {
    // `input type="number"` devolve `number` ou `null`; o parâmetro é texto.
    // Sem converter, limpar o campo gravava a palavra "null" — que o servidor
    // recusa por tamanho e o brigada lê como erro sem explicação.
    const texto = valor === null || valor === undefined ? '' : String(valor);
    this.config.update((c) => ({ ...c, [chave]: texto }));
  }

  /** Número de parâmetro: vazio ou inválido volta ao padrão informado. */
  private numero(valor: unknown, padrao: string): string {
    const texto = String(valor ?? '').trim();
    const n = Number(texto);
    return texto !== '' && Number.isFinite(n) && n >= 0 ? String(Math.trunc(n)) : padrao;
  }

  async salvar() {
    const c = this.config();
    try {
      await this.api.salvarConfig({
        titulo: c['titulo'],
        previsaoLinha1: c['previsaoLinha1'] ?? '',
        previsaoLinha2: c['previsaoLinha2'] ?? '',
        previsaoLinha3: c['previsaoLinha3'] ?? '',
        previsaoLinha4: c['previsaoLinha4'] ?? '',
        previsaoObs: c['previsaoObs'] ?? '',
        previsaoDiaInicial: String(c['previsaoDiaInicial'] ?? '4'),
        previsaoNumero: String(c['previsaoNumero'] ?? '').trim(),
        previsaoNumeroSemana: String(c['previsaoNumeroSemana'] ?? ''),
        brigadaNome: c['brigadaNome'] ?? '',
        brigadaFuncao: c['brigadaFuncao'] ?? '',
        intervaloMinimo: this.numero(c['intervaloMinimo'], '2'),
        horizonteDias: this.numero(c['horizonteDias'], '30'),
        permitirTrocas: String(c['permitirTrocas']),
        trocaRetroativa: String(c['trocaRetroativa'] ?? 'false'),
        feriadosNacionais: String(c['feriadosNacionais']),
        visibilidadePublica: String(c['visibilidadePublica']),
        visibilidadeInicio: String(c['visibilidadeInicio'] ?? ''),
        visibilidadeFim: String(c['visibilidadeFim'] ?? ''),
      });
      this.avisos.ok('Parâmetros salvos. Gere a escala de novo para valerem.');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  async trocarSenha() {
    if (this.novaSenha().length < 6) {
      this.avisos.atencao('A nova senha precisa de ao menos 6 caracteres.');
      return;
    }
    if (this.novaSenha() !== this.confirmaSenha()) {
      this.avisos.atencao('A confirmação não confere com a nova senha.');
      return;
    }
    try {
      await this.auth.trocarSenha(this.senhaAtual(), this.novaSenha());
      this.avisos.ok('Senha alterada.');
      this.senhaAtual.set('');
      this.novaSenha.set('');
      this.confirmaSenha.set('');
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }
}
