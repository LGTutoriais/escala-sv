import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  SistemaFuncao,  CatalogoPermissoes,
  Companhia,
  FolgaRendicao,
  ExcecaoVaga,
  MilitarParaEscala,
  Boletim,
  DiaCalendario,
  DiaDaEscala,
  Dispensa,
  Funcao,
  Militar,
  Posto,
  ResultadoAplicar,
  ResultadoRegerar,
  Solicitacao,
  Problemas,
  StatusEscala,
  TipoEscala,
  Troca,
  TrocaEmVigor,
  Alteracao,
  VisaoGeral,
  Usuario,
  Vaga,
  PeriodoFuncao,
} from '@escala/shared';

export interface LinhaImportada {
  linha: number;
  posto: string;
  nomeGuerra: string;
  companhia: string;
  situacao: 'NOVO' | 'ATUALIZA' | 'ERRO';
  erro?: string;
  dataZeroPreta?: string | null;
  dataZeroVermelha?: string | null;
  dataZeroCorrida?: string | null;
}

export interface RelatorioImportacao {
  previa: boolean;
  resumo: {
    novos: number;
    atualizados: number;
    recusados: number;
    comFolga: number;
    temColunasDeFolga: boolean;
  };
  linhas: LinhaImportada[];
}

/**
 * Um pedido de troca. Com `escalacaoBId` é **direta** (dois serviços trocam de
 * lugar); com `militarEntraId` é **simples** (um militar assume o serviço). Nos
 * dois, a folga fica com o titular — não há o que escolher.
 */
export interface PedidoDeTroca {
  escalacaoAId: number;
  escalacaoBId?: number | null;
  militarEntraId?: number | null;
  justificativa: string;
}

export interface ResumoBackup {
  banco: string;
  militares: number;
  escalacoes: number;
  publicadas: number;
  sugestaoDeNome: string;
}

export interface Lancamento {
  /** Nulo quando a vaga é preenchida com texto livre. */
  militarId?: number | null;
  /** Texto posto na vaga quando não há militar nomeado. */
  textoLivre?: string | null;
  militarFolgaId?: number | null;
  /** Rendição: quem assumiu o serviço no meio do dia. */
  militarRendicaoId?: number | null;
  /** Para quem a folga conta quando houve rendição. */
  folgaRendicao?: FolgaRendicao | null;
  postoId?: number;
  zeraFolga?: boolean;
}

export interface FolgasLote {
  militarIds: number[];
  aplicarPreta?: boolean;
  dataZeroPreta?: string | null;
  aplicarVermelha?: boolean;
  dataZeroVermelha?: string | null;
  aplicarCorrida?: boolean;
  dataZeroCorrida?: string | null;
}

/**
 * O que a retirada fez com os serviços que o militar já tinha marcados: eles
 * saem da escala e a vaga é repreenchida pela geração.
 */
export interface Liberacao {
  /** Quantos serviços dele foram liberados, de hoje para frente. */
  liberados?: number;
  /** Em que dias. */
  dias?: string[];
  /** Quando a data de folga inicial cadastrada cai num dia liberado. */
  avisoFolga?: string | null;
}

export interface DispensaLote {
  militarIds: number[];
  dataInicio: string;
  dias?: number;
  dataFim?: string;
  motivo?: string;
}

@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);
  private readonly base = '/api';

  private get<T>(rota: string) { return firstValueFrom(this.http.get<T>(this.base + rota)); }
  private post<T>(rota: string, corpo?: unknown) { return firstValueFrom(this.http.post<T>(this.base + rota, corpo ?? {})); }
  private put<T>(rota: string, corpo: unknown) { return firstValueFrom(this.http.put<T>(this.base + rota, corpo)); }
  private del<T>(rota: string) { return firstValueFrom(this.http.delete<T>(this.base + rota)); }

  // ---------------------------------------------------------------- postos
  postos() { return this.get<Posto[]>('/postos'); }
  criarPosto(p: Partial<Posto>) { return this.post<Posto>('/postos', p); }
  salvarPosto(id: number, p: Partial<Posto>) { return this.put<Posto>(`/postos/${id}`, p); }
  removerPosto(id: number) { return this.del(`/postos/${id}`); }
  ordenarPostos(ids: number[]) { return this.put<Posto[]>('/postos/ordem', { ids }); }

  // -------------------------------------------------------------- militares
  militares() { return this.get<Militar[]>('/militares'); }
  militaresComFolga() { return this.get<Militar[]>('/militares/folgas'); }
  criarMilitar(m: unknown) { return this.post<Militar>('/militares', m); }
  salvarMilitar(id: number, m: unknown) { return this.put<Militar>(`/militares/${id}`, m); }
  removerMilitar(id: number) { return this.del(`/militares/${id}`); }
  definirSaida(id: number, d: { dataSaida: string; limparFuturos?: boolean; motivo?: string }) {
    return this.put<{ nomeGuerra: string; dataSaida: string; servicosFuturosApagados: number;
      trocasDesvinculadas: number }>(`/militares/${id}/saida`, d);
  }
  cancelarSaida(id: number) { return this.del(`/militares/${id}/saida`); }
  /** Promoção: nova graduação a partir de um dia. */
  promoverMilitar(
    id: number,
    d: { postoId: number; data: string; resetarFolga?: boolean; observacao?: string },
  ) {
    return this.post<{
      nomeGuerra: string;
      de: string;
      para: string;
      data: string;
      efetivo: string;
      servicosFuturosApagados: number;
      trocasDesvinculadas: number;
      folgaResetada: boolean;
    }>(`/militares/${id}/promover`, d);
  }
  /** Traz de volta à escala a partir de um dia. */
  retornarMilitar(id: number, d: { data: string; motivo?: string }) {
    return this.post<{
      nomeGuerra: string;
      volta: string;
      ponte: { de: string; ate: string } | null;
    }>(`/militares/${id}/retornar`, d);
  }
  ordenarMilitares(postoId: number, ids: number[]) { return this.put<Militar[]>('/militares/ordem', { postoId, ids }); }
  definirFolgasLote(d: FolgasLote) {
    return this.put<{ atualizados: number; campos: number }>('/militares/folgas-lote', d);
  }
  importarCsv(conteudo: string, confirmar: boolean) {
    return this.post<RelatorioImportacao>('/militares/importar-csv', { conteudo, confirmar });
  }

  // --------------------------------------------------------------- funções
  funcoes() { return this.get<Funcao[]>('/funcoes'); }
  criarFuncao(f: unknown) { return this.post<Funcao>('/funcoes', f); }
  salvarFuncao(id: number, f: unknown) { return this.put<Funcao>(`/funcoes/${id}`, f); }
  removerFuncao(id: number) { return this.del(`/funcoes/${id}`); }
  ordenarFuncoes(ids: number[]) { return this.put<Funcao[]>('/funcoes/ordem', { ids }); }
  salvarVagas(id: number, vagas: Vaga[]) { return this.put<Funcao>(`/funcoes/${id}/vagas`, { vagas }); }
  excecoesDaFuncao(id: number, inicio?: string, fim?: string) {
    const q = inicio && fim ? `?inicio=${inicio}&fim=${fim}` : '';
    return this.get<ExcecaoVaga[]>(`/funcoes/${id}/excecoes${q}`);
  }
  salvarExcecaoDeVaga(id: number, e: { companhia: string; data: string; qtd: number; motivo?: string }) {
    return this.put<ExcecaoVaga>(`/funcoes/${id}/excecoes`, e);
  }
  removerExcecaoDeVaga(excecaoId: number) { return this.del(`/funcoes/excecoes/${excecaoId}`); }
  salvarCotasDoPeriodo(
    id: number,
    excecoes: { companhia: string; data: string; qtd: number; motivo?: string }[],
  ) {
    return this.put<{ gravadas: number; apagadas: number }>(`/funcoes/${id}/excecoes/lote`, {
      excecoes,
    });
  }
  salvarDiasDaFuncao(id: number, somenteDiasMarcados: boolean, dias: string[]) {
    return this.put<Funcao>(`/funcoes/${id}/dias`, { somenteDiasMarcados, dias });
  }
  /** Períodos em que o serviço fica suspenso, ou em que só ele ocorre. */
  salvarPeriodosDaFuncao(id: number, periodos: PeriodoFuncao[]) {
    return this.put<Funcao>(`/funcoes/${id}/periodos`, { periodos });
  }
  salvarConcorrentes(id: number, concorrem: number[], naoConcorrem: number[]) {
    return this.put<{ concorrem: number; naoConcorrem: number }>(
      `/funcoes/${id}/concorrentes`,
      { concorrem, naoConcorrem },
    );
  }

  // ------------------------------------------------------------- dispensas
  dispensas(vigentes = false) { return this.get<Dispensa[]>(`/dispensas${vigentes ? '?vigentes=true' : ''}`); }
  criarDispensa(d: unknown) { return this.post<Dispensa & Liberacao>('/dispensas', d); }
  criarDispensaLote(d: DispensaLote) {
    return this.post<{ criadas: number; dataInicio: string; dataFim: string } & Liberacao>(
      '/dispensas/lote',
      d,
    );
  }
  salvarDispensa(id: number, d: unknown) {
    return this.put<Dispensa & Liberacao>(`/dispensas/${id}`, d);
  }
  removerDispensa(id: number) { return this.del(`/dispensas/${id}`); }

  // ------------------------------------------------------------ calendário
  calendario(inicio: string, fim: string) {
    return this.get<DiaCalendario[]>(`/dias?inicio=${inicio}&fim=${fim}`);
  }
  definirDia(data: string, tipo: TipoEscala, descricao: string) {
    return this.put(`/dias/${data}`, { tipo, descricao });
  }
  limparDia(data: string) { return this.del(`/dias/${data}`); }

  // ---------------------------------------------------------------- escala
  status() { return this.get<StatusEscala>('/escala/status'); }
  problemas() { return this.get<Problemas>('/escala/problemas'); }
  aplicar() { return this.post<ResultadoAplicar>('/escala/aplicar'); }
  /** Refaz um serviço a partir de um dia, com as folgas de agora. */
  regerarFuncao(p: {
    funcaoId: number;
    inicio: string;
    fim?: string;
    incluirManuais?: boolean;
  }) {
    return this.post<ResultadoRegerar>('/escala/regerar-funcao', p);
  }
  dia(data: string) { return this.get<DiaDaEscala>(`/escala/dia/${data}`); }
  boletim(data: string) { return this.get<Boletim>(`/escala/bi/${data}`); }
  // ----------------------------------------------------------- trocas
  trocas() { return this.get<Troca[]>('/trocas'); }
  pedirTroca(p: PedidoDeTroca) { return this.post<Troca>('/trocas', p); }
  responderTroca(id: number, aceitar: boolean, resposta?: string) {
    return this.put<Troca>(`/trocas/${id}/responder`, { aceitar, resposta });
  }
  cancelarTroca(id: number) { return this.del(`/trocas/${id}`); }

  salvarDia(
    data: string,
    funcoes: { funcaoId: number; companhia?: string; lancamentos: Lancamento[] }[],
  ) {
    return this.put<DiaDaEscala>(`/escala/dia/${data}`, { funcoes });
  }
  destravarDia(data: string) { return this.post<DiaDaEscala>(`/escala/dia/${data}/destravar`); }

  // ------------------------------------------- escala de cada militar
  militaresParaEscala() { return this.get<MilitarParaEscala[]>('/militares/escala'); }
  definirEscalaDoMilitar(id: number, sistemaEscala: SistemaFuncao | null) {
    return this.put<MilitarParaEscala>(`/militares/${id}/escala`, { sistemaEscala });
  }

  // ----------------------------------------------------- companhias
  companhias() { return this.get<Companhia[]>('/companhias'); }
  criarCompanhia(c: unknown) { return this.post<Companhia>('/companhias', c); }
  salvarCompanhia(id: number, c: unknown) { return this.put<Companhia>(`/companhias/${id}`, c); }
  removerCompanhia(id: number) { return this.del(`/companhias/${id}`); }
  ordenarCompanhias(ids: number[]) { return this.put<Companhia[]>('/companhias/ordem', { ids }); }

  // -------------------------------------------------------------- usuários
  usuarios() { return this.get<Usuario[]>('/usuarios'); }
  catalogoPermissoes() { return this.get<CatalogoPermissoes>('/usuarios/permissoes'); }
  criarUsuario(u: unknown) { return this.post<Usuario>('/usuarios', u); }
  salvarUsuario(id: number, u: unknown) { return this.put<Usuario>(`/usuarios/${id}`, u); }
  removerUsuario(id: number) { return this.del(`/usuarios/${id}`); }

  // ----------------------------------------------------- visão geral
  visaoGeral(mes?: string) {
    return this.get<VisaoGeral>(`/visao-geral${mes ? `?mes=${mes}` : ''}`);
  }
  /** Liga ou desliga o "X" de uma célula, sem mexer no resto do dia. */
  alternarCelula(corpo: { data: string; funcaoId: number; militarId: number; escalado: boolean }) {
    return this.put<{ ok: true; escalado: boolean }>('/visao-geral/celula', corpo);
  }
  /** Define a folga pela planilha; o servidor converte em data. */
  salvarColunaDoDia(dto: {
    data: string;
    funcaoId: number;
    linhas: { militarId: number; folga?: number | null; escalar?: boolean }[];
    /** Apagar o serviço que impede o número de folga pedido. */
    limparNoCaminho?: boolean;
  }) {
    return this.put<{
      folgasGravadas: number;
      escalados: number;
      retirados: number;
      /** Quantas folgas não chegaram ao número pedido. */
      naoAplicadas: number;
      servicosApagados: number;
      /** O que aconteceu em cada linha de folga, para a tela mostrar. */
      resultados: {
        militarId: number;
        nomeGuerra: string;
        pedido: number;
        aplicado: number;
        apagados: number;
        conflito: {
          data: string;
          funcaoId: number;
          funcao: string;
          compartilhado: boolean;
        } | null;
      }[];
      avisos: string[];
    }>('/visao-geral/dia', dto);
  }

  definirFolgaNaVisao(corpo: {
    militarId: number;
    data: string;
    tipoEscala: TipoEscala;
    dias: number;
  }) {
    return this.put<{ ok: true; dataZero: string; aviso: string | null }>(
      '/visao-geral/folga',
      corpo,
    );
  }

  /** A escala do período em .xlsx, para consultar sem rede. */
  baixarEscalaXlsx(inicio: string, fim: string) {
    return firstValueFrom(
      this.http.get(`${this.base}/escala/baixar?inicio=${inicio}&fim=${fim}`, {
        responseType: 'blob',
      }),
    );
  }

  // -------------------------------------------------------------- trocas
  /** Trocas valendo na escala, inclusive as lançadas direto na edição do dia. */
  trocasEmVigor() { return this.get<TrocaEmVigor[]>('/trocas/em-vigor'); }
  /** Devolve a folga a quem está escalado, sem mexer em quem tira o serviço. */
  desfazerTroca(escalacaoId: number) { return this.del(`/trocas/em-vigor/${escalacaoId}`); }

  // ------------------------------------------------- alterações excepcionais
  alteracoes(tudo = false) {
    return this.get<Alteracao[]>(`/alteracoes${tudo ? '?tudo=1' : ''}`);
  }
  criarAlteracao(a: unknown) { return this.post<Alteracao>('/alteracoes', a); }
  /** A mesma alteração para vários militares de uma vez. */
  criarAlteracoesEmLote(a: unknown) {
    return this.post<{ criadas: number }>('/alteracoes/lote', a);
  }
  salvarAlteracao(id: number, a: unknown) { return this.put<Alteracao>(`/alteracoes/${id}`, a); }
  removerAlteracao(id: number) { return this.del(`/alteracoes/${id}`); }

  // ---------------------------------------------------------- solicitações
  solicitacoes() { return this.get<Solicitacao[]>('/solicitacoes'); }
  /** Contagem do que espera resposta, para o aviso no menu. */
  pendencias() { return this.get<{ solicitacoes: number }>('/solicitacoes/pendencias'); }
  criarSolicitacao(s: unknown) { return this.post<Solicitacao>('/solicitacoes', s); }
  marcarSolicitacaoLida(id: number, lida: boolean) {
    return this.put<Solicitacao>(`/solicitacoes/${id}/lida`, { lida });
  }
  responderSolicitacao(id: number, status: string, resposta: string) {
    return this.put<Solicitacao>(`/solicitacoes/${id}/responder`, { status, resposta });
  }
  removerSolicitacao(id: number) { return this.del(`/solicitacoes/${id}`); }

  // ------------------------------------------------------------ parâmetros
  config() { return this.get<Record<string, string>>('/config'); }
  salvarConfig(c: Record<string, string>) { return this.put<Record<string, string>>('/config', c); }

  // ------------------------------------------------------------ manutenção
  resumoBackup() { return this.get<ResumoBackup>('/manutencao/resumo'); }

  /** Baixa o .sql como arquivo; o interceptor põe o token no cabeçalho. */
  baixarBackup() {
    return firstValueFrom(
      this.http.get(this.base + '/manutencao/backup', { responseType: 'blob' }),
    );
  }

  restaurarBackup(conteudo: string) {
    return this.post<ResumoBackup & { ok: true }>('/manutencao/restaurar', {
      conteudo,
      confirmar: true,
    });
  }
}
