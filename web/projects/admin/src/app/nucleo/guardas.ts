import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Permissao } from '@escala/shared';
import { Auth } from './auth';

export const exigeSessao: CanActivateFn = () => {
  const auth = inject(Auth);
  const router = inject(Router);
  if (auth.autenticado()) return true;
  return router.createUrlTree(['/entrar']);
};

/** Telas que só o brigada abre; o sargenteante é mandado para a dele. */
export const exigeAdmin: CanActivateFn = () => {
  const auth = inject(Auth);
  const router = inject(Router);
  if (!auth.autenticado()) return router.createUrlTree(['/entrar']);
  if (auth.ehAdmin()) return true;
  return router.createUrlTree([auth.primeiraTela()]);
};

/**
 * Telas que dependem de uma funcionalidade liberada. Quem não tem cai na
 * primeira tela que ele pode abrir, em vez de ver uma página vazia ou um 403.
 */
export const exigePermissao =
  (permissao: Permissao): CanActivateFn =>
  () => {
    const auth = inject(Auth);
    const router = inject(Router);
    if (!auth.autenticado()) return router.createUrlTree(['/entrar']);
    if (auth.pode(permissao)) return true;
    return router.createUrlTree([auth.primeiraTela()]);
  };
