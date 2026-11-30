import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Papel, Permissao, mesmaCompanhia } from '@escala/shared';

export interface UsuarioSessao {
  id: number;
  login: string;
  nome: string;
  papel: Papel;
  funcoesPermitidas: number[];
  /** Companhias pelas quais ele responde. Vazio = sem recorte. */
  companhias: string[];
  /** Já resolvidas pela API: o gerente vem com todas. */
  permissoes: Permissao[];
}

/**
 * O que um operador usa quando o gerente não marcou nada — o mesmo padrão da
 * API, repetido aqui só para a sessão guardada antes desta versão não aparecer
 * sem nenhum menu.
 */
const PADRAO_OPERADOR: Permissao[] = [
  'ESCALA_DIA',
  'ESCALA_MILITAR',
  'VISAO_GERAL',
  'BAIXAR_ESCALA',
  'TROCAS',
  'SOLICITACOES',
];

const TODAS: Permissao[] = [
  'ESCALA_DIA', 'VISAO_GERAL', 'BAIXAR_ESCALA', 'GERAR_PUBLICAR', 'EFETIVO',
  'POSTOS', 'COMPANHIAS', 'FUNCOES', 'RETIRAR_ESCALA', 'ESCALA_MILITAR', 'ALTERACOES',
  'CALENDARIO', 'TROCAS',
  'SOLICITACOES', 'USUARIOS', 'PARAMETROS', 'BACKUP',
];

const CHAVE_TOKEN = 'escala.token';
const CHAVE_USUARIO = 'escala.usuario';

@Injectable({ providedIn: 'root' })
export class Auth {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  readonly token = signal<string | null>(this.lerArmazenado(CHAVE_TOKEN));
  readonly usuario = signal<UsuarioSessao | null>(this.lerUsuario());

  readonly autenticado = computed(() => !!this.token() && !!this.usuario());
  readonly ehAdmin = computed(() => this.usuario()?.papel === 'ADMIN');

  /** Funcionalidades da sessão, com o padrão para sessões antigas sem a lista. */
  readonly permissoes = computed<Permissao[]>(() => {
    const u = this.usuario();
    if (!u) return [];
    if (u.papel === 'ADMIN') return TODAS;
    return u.permissoes?.length ? u.permissoes : PADRAO_OPERADOR;
  });

  /**
   * Esta pessoa pode mexer neste militar?
   *
   * Espelha `api/src/common/escopo.ts`: a graduação não é das que só o gerente
   * altera (de cabo para cima) **e** a companhia é dela. Serve para as telas
   * que alteram de verdade — troca, retirada da escala — não oferecerem quem o
   * servidor vai recusar. Na aba de **solicitações** não se filtra nada: pedir
   * é livre, quem decide é quem aceita.
   */
  podeGerenciarMilitar(
    companhia: string | null | undefined,
    soGerenteEdita?: boolean | null,
  ): boolean {
    if (this.ehAdmin()) return true;
    if (soGerenteEdita) return false;
    const suas = this.usuario()?.companhias ?? [];
    if (!suas.length) return true;
    return suas.some((c) => mesmaCompanhia(c, companhia));
  }

  /** O menu e as guardas de rota perguntam por aqui. */
  pode(permissao: Permissao): boolean {
    return this.permissoes().includes(permissao);
  }

  /**
   * Para onde mandar quem caiu numa tela que não pode abrir. O tutorial fecha a
   * lista porque não exige nada: sem ele, um usuário com pouca coisa liberada
   * entraria em laço de redirecionamento.
   */
  primeiraTela(): string {
    const ordem: [Permissao, string][] = [
      ['ESCALA_DIA', '/dia'],
      ['VISAO_GERAL', '/visao-geral'],
      ['BAIXAR_ESCALA', '/baixar'],
      ['ESCALA_MILITAR', '/escala-militar'],
      ['TROCAS', '/trocas'],
      ['SOLICITACOES', '/solicitacoes'],
    ];
    return ordem.find(([p]) => this.pode(p))?.[1] ?? '/tutorial';
  }

  private lerArmazenado(chave: string): string | null {
    try {
      return localStorage.getItem(chave);
    } catch {
      return null;
    }
  }

  private lerUsuario(): UsuarioSessao | null {
    try {
      const bruto = localStorage.getItem(CHAVE_USUARIO);
      return bruto ? (JSON.parse(bruto) as UsuarioSessao) : null;
    } catch {
      return null;
    }
  }

  async entrar(login: string, senha: string): Promise<void> {
    // A API devolve as funções permitidas como objetos; aqui guardamos só os ids.
    interface RespostaLogin {
      token: string;
      usuario: {
        id: number;
        login: string;
        nome: string;
        papel: Papel;
        funcoesPermitidas: { id: number; nome: string }[];
        companhias?: string[] | null;
        permissoes: Permissao[];
      };
    }
    const r = await firstValueFrom(
      this.http.post<RespostaLogin>('/api/auth/login', { login, senha }),
    );
    const usuario: UsuarioSessao = {
      id: r.usuario.id,
      login: r.usuario.login,
      nome: r.usuario.nome,
      papel: r.usuario.papel,
      funcoesPermitidas: (r.usuario.funcoesPermitidas ?? []).map((f) => f.id),
      companhias: r.usuario.companhias ?? [],
      permissoes: r.usuario.permissoes ?? [],
    };
    this.token.set(r.token);
    this.usuario.set(usuario);
    try {
      localStorage.setItem(CHAVE_TOKEN, r.token);
      localStorage.setItem(CHAVE_USUARIO, JSON.stringify(usuario));
    } catch {
      /* navegador sem armazenamento: a sessão vale só nesta aba */
    }
  }

  sair(): void {
    this.token.set(null);
    this.usuario.set(null);
    try {
      localStorage.removeItem(CHAVE_TOKEN);
      localStorage.removeItem(CHAVE_USUARIO);
    } catch {
      /* nada a limpar */
    }
    void this.router.navigate(['/entrar']);
  }

  trocarSenha(senhaAtual: string, novaSenha: string) {
    return firstValueFrom(this.http.post('/api/auth/senha', { senhaAtual, novaSenha }));
  }
}
