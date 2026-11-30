import { Routes } from '@angular/router';
import { exigeAdmin, exigePermissao, exigeSessao } from './nucleo/guardas';

export const routes: Routes = [
  {
    path: 'entrar',
    loadComponent: () => import('./paginas/login.pagina').then((m) => m.LoginPagina),
  },
  {
    path: '',
    loadComponent: () => import('./casca').then((m) => m.Casca),
    canActivate: [exigeSessao],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'painel' },
      {
        path: 'painel',
        canActivate: [exigeAdmin],
        loadComponent: () => import('./paginas/painel.pagina').then((m) => m.PainelPagina),
      },
      {
        path: 'dia',
        canActivate: [exigePermissao('ESCALA_DIA')],
        loadComponent: () => import('./paginas/dia.pagina').then((m) => m.DiaPagina),
      },
      {
        path: 'visao-geral',
        canActivate: [exigePermissao('VISAO_GERAL')],
        loadComponent: () =>
          import('./paginas/visao-geral.pagina').then((m) => m.VisaoGeralPagina),
      },
      {
        path: 'efetivo',
        canActivate: [exigePermissao('EFETIVO')],
        loadComponent: () => import('./paginas/efetivo.pagina').then((m) => m.EfetivoPagina),
      },
      {
        path: 'postos',
        canActivate: [exigePermissao('POSTOS')],
        loadComponent: () => import('./paginas/postos.pagina').then((m) => m.PostosPagina),
      },
      {
        path: 'companhias',
        canActivate: [exigePermissao('COMPANHIAS')],
        loadComponent: () => import('./paginas/companhias.pagina').then((m) => m.CompanhiasPagina),
      },
      {
        path: 'sentinelas',
        canActivate: [exigePermissao('FUNCOES')],
        loadComponent: () => import('./paginas/sentinelas.pagina').then((m) => m.SentinelasPagina),
      },
      {
        path: 'funcoes',
        canActivate: [exigePermissao('FUNCOES')],
        loadComponent: () => import('./paginas/funcoes.pagina').then((m) => m.FuncoesPagina),
      },
      {
        path: 'escala-militar',
        canActivate: [exigePermissao('ESCALA_MILITAR')],
        loadComponent: () =>
          import('./paginas/escala-militar.pagina').then((m) => m.EscalaMilitarPagina),
      },
      {
        path: 'dispensas',
        canActivate: [exigePermissao('RETIRAR_ESCALA')],
        loadComponent: () => import('./paginas/dispensas.pagina').then((m) => m.DispensasPagina),
      },
      {
        path: 'alteracoes',
        canActivate: [exigePermissao('ALTERACOES')],
        loadComponent: () => import('./paginas/alteracoes.pagina').then((m) => m.AlteracoesPagina),
      },
      {
        path: 'calendario',
        canActivate: [exigePermissao('CALENDARIO')],
        loadComponent: () => import('./paginas/calendario.pagina').then((m) => m.CalendarioPagina),
      },
      {
        path: 'usuarios',
        canActivate: [exigePermissao('USUARIOS')],
        loadComponent: () => import('./paginas/usuarios.pagina').then((m) => m.UsuariosPagina),
      },
      {
        path: 'trocas-simples',
        canActivate: [exigePermissao('TROCAS')],
        loadComponent: () =>
          import('./paginas/trocas-simples.pagina').then((m) => m.TrocasSimplesPagina),
      },
      {
        path: 'trocas',
        canActivate: [exigePermissao('TROCAS')],
        loadComponent: () => import('./paginas/trocas.pagina').then((m) => m.TrocasPagina),
      },
      {
        path: 'solicitacoes',
        canActivate: [exigePermissao('SOLICITACOES')],
        loadComponent: () => import('./paginas/solicitacoes.pagina').then((m) => m.SolicitacoesPagina),
      },
      {
        path: 'tutorial',
        loadComponent: () => import('./paginas/tutorial.pagina').then((m) => m.TutorialPagina),
      },
      {
        path: 'baixar',
        canActivate: [exigePermissao('BAIXAR_ESCALA')],
        loadComponent: () => import('./paginas/baixar.pagina').then((m) => m.BaixarPagina),
      },
      {
        path: 'backup',
        canActivate: [exigePermissao('BACKUP')],
        loadComponent: () => import('./paginas/backup.pagina').then((m) => m.BackupPagina),
      },
      {
        path: 'parametros',
        canActivate: [exigePermissao('PARAMETROS')],
        loadComponent: () => import('./paginas/parametros.pagina').then((m) => m.ParametrosPagina),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
