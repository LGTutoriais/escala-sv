import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Permissao, creditoComAno } from '@escala/shared';
import { Api } from './nucleo/api';
import { Auth } from './nucleo/auth';

interface ItemMenu {
  rota: string;
  rotulo: string;
  icone: string;
  /** Funcionalidade que o item exige. Sem isto, todo mundo com sessão vê. */
  exige?: Permissao;
  /** Só o gerente — vale para o painel, que resume o estado da escala toda. */
  soAdmin?: boolean;
}

interface GrupoMenu {
  titulo: string;
  itens: ItemMenu[];
}

/**
 * O menu em grupos.
 *
 * Eram dezenove itens numa lista só, e achar o certo virou leitura de cima a
 * baixo. Agora separa o que se usa todo dia (a escala), o que muda a escala de
 * alguém, o que se cadastra uma vez e o que é administração do sistema.
 *
 * Grupo que fica sem nenhum item visível — o operador com pouca coisa liberada —
 * não aparece.
 */
const MENU: GrupoMenu[] = [
  {
    titulo: 'Escala',
    itens: [
      { rota: '/painel', rotulo: 'Painel', icone: '▣', soAdmin: true },
      { rota: '/dia', rotulo: 'Escala do dia', icone: '🗓', exige: 'ESCALA_DIA' },
      { rota: '/visao-geral', rotulo: 'Visualização geral', icone: '▦', exige: 'VISAO_GERAL' },
      { rota: '/baixar', rotulo: 'Baixar escala', icone: '⬇', exige: 'BAIXAR_ESCALA' },
    ],
  },
  {
    titulo: 'Movimentação',
    itens: [
      { rota: '/dispensas', rotulo: 'Retirar da escala', icone: '⊘', exige: 'RETIRAR_ESCALA' },
      { rota: '/alteracoes', rotulo: 'Alterações excepcionais', icone: '⇅', exige: 'ALTERACOES' },
      { rota: '/trocas-simples', rotulo: 'Troca simples', icone: '→', exige: 'TROCAS' },
      { rota: '/trocas', rotulo: 'Troca direta', icone: '⇄', exige: 'TROCAS' },
      { rota: '/solicitacoes', rotulo: 'Solicitações', icone: '✉', exige: 'SOLICITACOES' },
    ],
  },
  {
    titulo: 'Cadastros',
    itens: [
      { rota: '/efetivo', rotulo: 'Efetivo', icone: '👥', exige: 'EFETIVO' },
      { rota: '/companhias', rotulo: 'Companhias', icone: '🏛', exige: 'COMPANHIAS' },
      { rota: '/postos', rotulo: 'Postos e graduações', icone: '★', exige: 'POSTOS' },
      { rota: '/funcoes', rotulo: 'Funções de serviço', icone: '⚑', exige: 'FUNCOES' },
      { rota: '/sentinelas', rotulo: 'Sentinelas e Plantões', icone: '🛡', exige: 'FUNCOES' },
      { rota: '/escala-militar', rotulo: 'Tipo de escala', icone: '⚖', exige: 'ESCALA_MILITAR' },
      { rota: '/calendario', rotulo: 'Calendário', icone: '📅', exige: 'CALENDARIO' },
    ],
  },
  {
    titulo: 'Sistema',
    itens: [
      { rota: '/usuarios', rotulo: 'Usuários', icone: '🔑', exige: 'USUARIOS' },
      { rota: '/parametros', rotulo: 'Parâmetros', icone: '⚙', exige: 'PARAMETROS' },
      { rota: '/backup', rotulo: 'Backup e restauração', icone: '💾', exige: 'BACKUP' },
      { rota: '/tutorial', rotulo: 'Tutorial', icone: '📖' },
    ],
  },
];

@Component({
  selector: 'casca-admin',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './casca.html',
  styleUrl: './casca.scss',
})
export class Casca implements OnDestroy {
  readonly auth = inject(Auth);
  private readonly api = inject(Api);
  readonly menuAberto = signal(false);
  readonly credito = creditoComAno();

  /**
   * Quantas solicitações esperam resposta.
   *
   * Antes, uma solicitação só aparecia para quem abrisse a aba — e podia ficar
   * dias parada. O número vem marcado no menu e é relido de minuto em minuto,
   * que é o bastante para uma escala e não pesa no servidor.
   */
  readonly pendentes = signal(0);
  /**
   * Identidade da OM, para a marca do menu.
   *
   * Vem do parâmetro "título" — o mesmo que a tela da tropa mostra —, então
   * cada OM vê a sua sem nada no código.
   */
  readonly titulo = signal('');

  /**
   * A escala de trabalho mudou e a tropa ainda não viu.
   *
   * Fica à vista em toda tela, porque a alteração pode ser feita em qualquer
   * uma delas — a Escala do dia, a planilha do mês, uma retirada — e quem
   * esquece de aplicar só descobre quando alguém reclama que a escala está
   * velha. O aviso é relido junto com as pendências.
   */
  readonly pendentePublicacao = signal(false);
  readonly avisoFechado = signal(false);

  private readonly relogio = setInterval(() => void this.lerPendencias(), 60_000);

  constructor() {
    void this.lerPendencias();
  }

  /** Volta a mostrar o aviso quando houver mudança nova depois de fechado. */
  fecharAviso() {
    this.avisoFechado.set(true);
  }

  ngOnDestroy() {
    clearInterval(this.relogio);
  }

  private async lerPendencias() {
    try {
      const r = await this.api.pendencias();
      this.pendentes.set(r.solicitacoes);
    } catch {
      /* sem sessão ou servidor fora: o menu segue sem o aviso */
    }
    try {
      const s = await this.api.status();
      this.titulo.set(s.titulo ?? '');
      // Mudança nova reabre o aviso: fechar vale para aquela, não para sempre.
      if (s.pendentePublicacao && !this.pendentePublicacao()) this.avisoFechado.set(false);
      this.pendentePublicacao.set(s.pendentePublicacao);
    } catch {
      /* operador sem acesso ao status: segue sem o aviso */
    }
  }

  readonly grupos = computed(() =>
    MENU.map((g) => ({
      titulo: g.titulo,
      itens: g.itens.filter(
        (i) => (!i.soAdmin || this.auth.ehAdmin()) && (!i.exige || this.auth.pode(i.exige)),
      ),
    })).filter((g) => g.itens.length > 0),
  );

  /** O aviso só aparece no item que trata daquilo. */
  avisoDe(rota: string): number {
    return rota === '/solicitacoes' ? this.pendentes() : 0;
  }
}
