import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, ResumoBackup } from '../nucleo/api';
import { Avisos } from '../nucleo/avisos';
import { mensagemDoErro } from '../nucleo/interceptor';

/**
 * Backup e restauração do banco.
 *
 * Tem menu próprio, e não uma seção dentro de Parâmetros: restaurar substitui a
 * escala inteira e não tem volta, então não é coisa para estar ao lado de
 * campos que se altera no dia a dia e se salva sem pensar duas vezes.
 */
@Component({
  selector: 'backup-pagina',
  imports: [FormsModule],
  templateUrl: './backup.pagina.html',
  styleUrl: './listas.scss',
})
export class BackupPagina {
  private readonly api = inject(Api);
  private readonly avisos = inject(Avisos);

  readonly resumo = signal<ResumoBackup | null>(null);
  readonly carregando = signal(true);
  readonly gerandoBackup = signal(false);
  readonly restaurando = signal(false);
  readonly arquivoRestauracao = signal<{ nome: string; conteudo: string } | null>(null);

  constructor() {
    void this.carregar();
  }

  async carregar() {
    this.carregando.set(true);
    try {
      this.resumo.set(await this.api.resumoBackup());
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  /**
   * Gera o .sql no servidor e entrega ao navegador. É o retrato completo:
   * efetivo, funções, vagas, escala de trabalho e a escala publicada.
   */
  async gerarBackup() {
    if (this.gerandoBackup()) return;
    this.gerandoBackup.set(true);
    try {
      const blob = await this.api.baixarBackup();
      const nome = this.resumo()?.sugestaoDeNome ?? 'escala.sql';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = nome;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Revoga depois do clique, senão o download morre antes de começar.
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      this.avisos.ok(`Backup gerado: ${nome}. Guarde o arquivo fora do servidor.`);
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.gerandoBackup.set(false);
    }
  }

  /** Lê o .sql escolhido, sem enviar nada ainda. */
  async escolherArquivo(evento: Event) {
    const entrada = evento.target as HTMLInputElement;
    const arquivo = entrada.files?.[0];
    if (!arquivo) return;
    try {
      const conteudo = await arquivo.text();
      if (!/CREATE TABLE|INSERT INTO|DROP TABLE/i.test(conteudo)) {
        this.avisos.atencao('Este arquivo não parece um backup SQL da escala.');
        entrada.value = '';
        return;
      }
      this.arquivoRestauracao.set({ nome: arquivo.name, conteudo });
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    }
  }

  limparArquivo() {
    this.arquivoRestauracao.set(null);
  }

  /** Substitui o banco pelo arquivo. Pede confirmação por escrito. */
  async restaurar() {
    const arquivo = this.arquivoRestauracao();
    if (!arquivo || this.restaurando()) return;
    const aviso =
      `Restaurar "${arquivo.nome}" apaga a escala que está no ar e põe no lugar ` +
      'o conteúdo do arquivo. Não há como desfazer. Gere um backup do estado atual ' +
      'antes, se ainda não gerou.\n\nConfirmar a restauração?';
    if (!confirm(aviso)) return;
    this.restaurando.set(true);
    try {
      const r = await this.api.restaurarBackup(arquivo.conteudo);
      this.arquivoRestauracao.set(null);
      this.resumo.set(r);
      this.avisos.ok(
        `Banco restaurado: ${r.militares} militar(es) e ${r.escalacoes} escalação(ões). ` +
          'Confira a escala e publique de novo se precisar.',
      );
      await this.carregar();
    } catch (e) {
      this.avisos.erro(mensagemDoErro(e));
    } finally {
      this.restaurando.set(false);
    }
  }}
