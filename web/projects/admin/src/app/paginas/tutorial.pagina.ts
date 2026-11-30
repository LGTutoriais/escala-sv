import {
  AfterViewInit,
  Component,
  OnDestroy,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Auth } from '../nucleo/auth';

interface Secao {
  id: string;
  titulo: string;
}

const SECOES: Secao[] = [
  { id: 'comecar', titulo: 'Por onde começar' },
  { id: 'postos', titulo: 'Postos e graduações' },
  { id: 'cadastro-companhias', titulo: 'Companhias' },
  { id: 'efetivo', titulo: 'Efetivo' },
  { id: 'funcoes', titulo: 'Funções de serviço' },
  { id: 'sentinelas', titulo: 'Sentinelas e Plantões' },
  { id: 'calendario', titulo: 'Calendário' },
  { id: 'escala-militar', titulo: 'Tipo de escala' },
  { id: 'dispensas', titulo: 'Retirar da escala' },
  { id: 'alteracoes', titulo: 'Alterações excepcionais' },
  { id: 'gerar', titulo: 'Gerar e publicar' },
  { id: 'dia', titulo: 'Editar a escala do dia' },
  { id: 'rendicao', titulo: 'Rendição' },
  { id: 'companhias', titulo: 'Vagas por companhia' },
  { id: 'trocas', titulo: 'Trocas de serviço' },
  { id: 'boletim', titulo: 'Copiar para o BI' },
  { id: 'previsao', titulo: 'Previsão para assinatura' },
  { id: 'visao-geral', titulo: 'Visualização geral' },
  { id: 'baixar', titulo: 'Baixar a escala' },
  { id: 'saida', titulo: 'Militar transferido' },
  { id: 'usuarios', titulo: 'Usuários e solicitações' },
  { id: 'parametros', titulo: 'Parâmetros' },
  { id: 'acesso', titulo: 'Endereços e acesso de fora' },
  { id: 'regras', titulo: 'Como o sistema decide' },
  { id: 'tropa', titulo: 'O que a tropa vê' },
  { id: 'problemas', titulo: 'Problemas comuns' },
  { id: 'backup', titulo: 'Cópia de segurança' },
];

@Component({
  selector: 'tutorial-pagina',
  imports: [RouterLink],
  templateUrl: './tutorial.pagina.html',
  styleUrl: './tutorial.pagina.scss',
})
export class TutorialPagina implements AfterViewInit, OnDestroy {
  readonly auth = inject(Auth);
  readonly secoes = SECOES;
  readonly ativa = signal<string>(SECOES[0].id);

  private observador: IntersectionObserver | null = null;
  /** Rolagem iniciada por clique: não deixa o observador brigar com ela. */
  private rolandoPara: string | null = null;
  private fimDaRolagem: ReturnType<typeof setTimeout> | null = null;

  /**
   * O índice acompanha a leitura.
   *
   * Antes ele só mudava no clique, então quem rolava a página com a roda do
   * mouse ficava com o primeiro tópico marcado até o fim — sem saber onde
   * estava. O IntersectionObserver marca a seção que está na faixa de leitura;
   * a margem de -45% no topo evita que a seção seguinte roube a marcação
   * assim que encosta na borda de baixo.
   */
  ngAfterViewInit() {
    this.observador = new IntersectionObserver(
      (entradas) => {
        if (this.rolandoPara) return;
        const visiveis = entradas
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const id = visiveis[0]?.target?.id;
        if (id) this.marcar(id);
      },
      { rootMargin: '-45% 0px -45% 0px', threshold: 0 },
    );
    for (const s of SECOES) {
      const el = document.getElementById(s.id);
      if (el) this.observador.observe(el);
    }
  }

  ngOnDestroy() {
    this.observador?.disconnect();
    if (this.fimDaRolagem) clearTimeout(this.fimDaRolagem);
  }

  /** Rolagem controlada: âncora comum recarregaria a rota da aplicação. */
  irPara(id: string) {
    this.marcar(id);
    // Trava o observador até a rolagem suave terminar, senão as seções que
    // passam pelo caminho mudam a marcação no meio do trajeto.
    this.rolandoPara = id;
    if (this.fimDaRolagem) clearTimeout(this.fimDaRolagem);
    this.fimDaRolagem = setTimeout(() => (this.rolandoPara = null), 800);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /** Marca no índice e rola o próprio índice para o item ficar à vista. */
  private marcar(id: string) {
    if (this.ativa() === id) return;
    this.ativa.set(id);
    requestAnimationFrame(() => {
      document
        .querySelector('.indice button.ativa')
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }
}
