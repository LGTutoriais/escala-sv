import { Injectable, signal } from '@angular/core';

export interface Aviso {
  id: number;
  texto: string;
  tipo: 'ok' | 'erro' | 'atencao';
}

/** Mensagens de retorno no canto da tela. */
@Injectable({ providedIn: 'root' })
export class Avisos {
  readonly lista = signal<Aviso[]>([]);
  private proximoId = 1;

  ok(texto: string) { this.mostrar(texto, 'ok'); }
  erro(texto: string) { this.mostrar(texto, 'erro'); }
  atencao(texto: string) { this.mostrar(texto, 'atencao'); }

  private mostrar(texto: string, tipo: Aviso['tipo']) {
    const id = this.proximoId++;
    this.lista.update((l) => [...l, { id, texto, tipo }]);
    setTimeout(() => this.fechar(id), tipo === 'erro' ? 9000 : 4500);
  }

  fechar(id: number) {
    this.lista.update((l) => l.filter((a) => a.id !== id));
  }
}
