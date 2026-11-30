import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  Boletim,
  EscalaPublica,
  MilitarPublico,
  Previsao,
  PrevisaoSemanal,
} from '@escala/shared';

/**
 * Acesso às rotas abertas da API. O nginx da porta 80 só encaminha /api/publico,
 * então esta tela não tem como tocar em nada da gestão nem por engano.
 */
@Injectable({ providedIn: 'root' })
export class ApiPublica {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/publico';

  escala(mes?: string): Promise<EscalaPublica> {
    const q = mes ? `?mes=${mes}` : '';
    return firstValueFrom(this.http.get<EscalaPublica>(`${this.base}/escala${q}`));
  }

  militares(): Promise<MilitarPublico[]> {
    return firstValueFrom(this.http.get<MilitarPublico[]>(`${this.base}/militares`));
  }

  boletim(data: string): Promise<Boletim> {
    return firstValueFrom(this.http.get<Boletim>(`${this.base}/bi/${data}`));
  }

  previsao(militarId: number): Promise<Previsao> {
    return firstValueFrom(this.http.get<Previsao>(`${this.base}/previsao/${militarId}`));
  }
  /** O documento semanal que o sargenteante assina. */
  previsaoSemanal(inicio?: string): Promise<PrevisaoSemanal> {
    const q = inicio ? `?inicio=${inicio}` : '';
    return firstValueFrom(
      this.http.get<PrevisaoSemanal>(`${this.base}/previsao-semanal${q}`),
    );
  }
}
