import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { Auth } from './auth';

/** Anexa o token e derruba a sessão quando o servidor diz que ela não vale mais. */
export const autenticacaoInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(Auth);
  const token = auth.token();
  const requisicao = token
    ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
    : req;

  return next(requisicao).pipe(
    catchError((erro: HttpErrorResponse) => {
      if (erro.status === 401 && !req.url.includes('/auth/login')) auth.sair();
      return throwError(() => erro);
    }),
  );
};

/** Texto de erro apresentável, vindo da mensagem do próprio servidor. */
export function mensagemDoErro(erro: unknown): string {
  if (erro instanceof HttpErrorResponse) {
    const corpo = erro.error as { message?: string | string[] } | undefined;
    const msg = corpo?.message;
    if (Array.isArray(msg)) return msg.join('. ');
    if (typeof msg === 'string') return msg;
    if (erro.status === 0) return 'Sem conexão com o servidor.';
    return `Erro ${erro.status} ao falar com o servidor.`;
  }
  return 'Ocorreu um erro inesperado.';
}
