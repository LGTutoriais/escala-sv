import { Routes } from '@angular/router';
import { EscalaPagina } from './escala.pagina';

export const routes: Routes = [
  { path: '', component: EscalaPagina },
  { path: '**', redirectTo: '' },
];
