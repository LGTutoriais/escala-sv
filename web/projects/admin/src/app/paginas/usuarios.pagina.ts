import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  CatalogoPermissoes,
  Companhia,
  Funcao,
  Militar,
  Papel,
  Permissao,
  Usuario,
  mesmaCompanhia,
} from '@escala/shared';
import { Api } from '../nucleo/api';
import { Auth } from '../nucleo/auth';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

interface Rascunho {
  id?: number;
  login: string;
  nome: string;
  senha: string;
  papel: Papel;
  secao: string;
  ativo: boolean;
  funcoes: Record<number, boolean>;
  /** Companhias cujas vagas ele pode editar. Vazio = sem recorte. */
  companhias: Record<string, boolean>;
  /** Funcionalidades marcadas. */
  permissoes: Record<string, boolean>;
}

@Component({
  selector: 'usuarios-pagina',
  imports: [FormsModule],
  templateUrl: './usuarios.pagina.html',
  styleUrl: './listas.scss',
})
export class UsuariosPagina {
  private readonly api = inject(Api);
  readonly auth = inject(Auth);
  private readonly avisos = inject(Avisos);

  readonly usuarios = signal<Usuario[]>([]);
  readonly funcoes = signal<Funcao[]>([]);
  readonly militares = signal<Militar[]>([]);
  readonly carregando = signal(true);

  /**
   * As companhias cadastradas, na ordem que o brigada definiu.
   *
   * Antes esta lista era deduzida dos militares já cadastrados, o que dava um
   * laço: a companhia só aparecia depois de alguém estar nela.
   */
  readonly companhiasCadastradas = signal<Companhia[]>([]);

  /**
   * Companhias que esta pessoa pode atribuir a outro usuário.
   *
   * O gerente dá qualquer uma. Um operador com "Usuários" liberado só dá as
   * dele: o recorte de quem cria é o teto do que ele pode conceder, senão ele
   * criava um usuário para outra companhia e entrava por ele. O servidor
   * recusa de todo jeito; aqui a lista nem oferece.
   */
  readonly companhias = computed(() => {
    const todas = this.companhiasCadastradas()
      .filter((c) => c.ativo)
      .map((c) => c.nome);
    if (this.auth.ehAdmin()) return todas;
    const suas = this.auth.usuario()?.companhias ?? [];
    if (!suas.length) return todas;
    return todas.filter((c) => suas.some((s) => mesmaCompanhia(s, c)));
  });
  readonly editando = signal<Rascunho | null>(null);
  readonly catalogo = signal<CatalogoPermissoes>({ permissoes: [], padraoOperador: [] });

  constructor() {
    void this.carregar();
  }

  async carregar() {
    this.carregando.set(true);
    try {
      const [usuarios, funcoes, militares, catalogo, companhias] = await Promise.all([
        this.api.usuarios(),
        this.api.funcoes(),
        this.api.militares(),
        this.api.catalogoPermissoes(),
        this.api.companhias(),
      ]);
      this.usuarios.set(usuarios);
      this.funcoes.set(funcoes);
      this.militares.set(militares);
      this.catalogo.set(catalogo);
      this.companhiasCadastradas.set(companhias);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  novo() {
    this.editando.set({
      login: '',
      nome: '',
      senha: '',
      papel: 'OPERADOR',
      secao: '',
      ativo: true,
      funcoes: {},
      companhias: {},
      // Usuário novo já vem com o básico marcado; o brigada acrescenta ou tira.
      permissoes: Object.fromEntries(this.catalogo().padraoOperador.map((p) => [p, true])),
    });
  }

  editar(u: Usuario) {
    this.editando.set({
      id: u.id,
      login: u.login,
      nome: u.nome,
      senha: '',
      papel: u.papel,
      secao: u.secao ?? '',
      ativo: u.ativo,
      funcoes: Object.fromEntries((u.funcoes ?? []).map((f) => [f.id, true])),
      companhias: Object.fromEntries((u.companhias ?? []).map((c) => [c, true])),
      // Lista vazia no banco significa o padrão, então é o padrão que aparece
      // marcado — o que o usuário realmente consegue usar hoje.
      permissoes: Object.fromEntries(
        (u.permissoes?.length ? u.permissoes : this.catalogo().padraoOperador).map((p) => [p, true]),
      ),
    });
  }

  mudar<K extends keyof Rascunho>(campo: K, valor: Rascunho[K]) {
    const atual = this.editando();
    if (atual) this.editando.set({ ...atual, [campo]: valor });
  }

  alternarFuncao(id: number, marcado: boolean) {
    const atual = this.editando();
    if (!atual) return;
    this.editando.set({ ...atual, funcoes: { ...atual.funcoes, [id]: marcado } });
  }

  alternarPermissao(chave: Permissao, marcado: boolean) {
    const atual = this.editando();
    if (!atual) return;
    this.editando.set({ ...atual, permissoes: { ...atual.permissoes, [chave]: marcado } });
  }

  /** Atalhos para não precisar marcar uma por uma. */
  marcarTodasPermissoes(marcado: boolean) {
    const atual = this.editando();
    if (!atual) return;
    const todas = Object.fromEntries(this.catalogo().permissoes.map((p) => [p.chave, marcado]));
    this.editando.set({ ...atual, permissoes: todas });
  }

  alternarCompanhia(nome: string, marcado: boolean) {
    const atual = this.editando();
    if (!atual) return;
    this.editando.set({ ...atual, companhias: { ...atual.companhias, [nome]: marcado } });
  }

  async salvar() {
    const r = this.editando();
    if (!r?.login.trim() || !r.nome.trim()) {
      this.avisos.atencao('Informe o login e o nome.');
      return;
    }
    if (!r.id && r.senha.length < 6) {
      this.avisos.atencao('A senha inicial precisa de ao menos 6 caracteres.');
      return;
    }
    const corpo: Record<string, unknown> = {
      login: r.login.trim(),
      nome: r.nome.trim(),
      papel: r.papel,
      secao: r.secao.trim(),
      ativo: r.ativo,
      funcaoIds: r.papel === 'ADMIN'
        ? []
        : this.funcoes().filter((f) => r.funcoes[f.id]).map((f) => f.id),
      companhias: r.papel === 'ADMIN' ? [] : this.companhias().filter((c) => r.companhias[c]),
      // O gerente usa tudo de qualquer forma: não guardamos lista para ele.
      permissoes:
        r.papel === 'ADMIN'
          ? null
          : this.catalogo().permissoes.filter((p) => r.permissoes[p.chave]).map((p) => p.chave),
    };
    if (r.senha) corpo['senha'] = r.senha;
    try {
      if (r.id) await this.api.salvarUsuario(r.id, corpo);
      else await this.api.criarUsuario(corpo);
      this.avisos.ok('Usuário salvo.');
      this.editando.set(null);
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  nomesDasFuncoes(u: Usuario): string {
    return (u.funcoes ?? []).map((f) => f.nome).join(', ');
  }

  /** Resumo na listagem: quantas funcionalidades e se é o padrão. */
  resumoDasPermissoes(u: Usuario): string {
    if (u.papel === 'ADMIN') return 'Todas';
    if (!u.permissoes?.length) return `Padrão (${this.catalogo().padraoOperador.length})`;
    const rotulos = this.catalogo()
      .permissoes.filter((p) => u.permissoes!.includes(p.chave))
      .map((p) => p.rotulo);
    return rotulos.join(', ');
  }

  nomesDasCompanhias(u: Usuario): string {
    return (u.companhias ?? []).join(', ');
  }

  async remover(u: Usuario) {
    if (!confirm(`Remover o usuário "${u.login}"?`)) return;
    try {
      await this.api.removerUsuario(u.id);
      this.avisos.ok('Usuário removido.');
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }
}
