import { escape, escapeId } from 'mysql2';
import type { QueryRunner } from 'typeorm';

/**
 * Backup e restauração em SQL puro, feitos pela própria conexão da aplicação.
 *
 * Não chamamos o mysqldump: o cliente que vem no Alpine é o do MariaDB e ele
 * não fala o caching_sha2_password do MySQL 8, e trocar o plugin de senha do
 * banco só para poder dar backup seria piorar a autenticação por comodidade.
 * Gerando aqui, o backup funciona com o mesmo usuário e a mesma senha que a
 * aplicação já usa, e a imagem não precisa de nenhum pacote extra.
 */

/** Quantas linhas cabem em cada INSERT. Arquivo menor, restauração mais rápida. */
const LINHAS_POR_INSERT = 200;

function valorSql(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'bigint') return v.toString();
  if (Buffer.isBuffer(v)) return v.length ? `0x${v.toString('hex')}` : "''";
  if (v instanceof Date) {
    // Grava no fuso do servidor, do mesmo jeito que o driver leu.
    const p = (n: number) => String(n).padStart(2, '0');
    const d = `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
    const h = `${p(v.getHours())}:${p(v.getMinutes())}:${p(v.getSeconds())}`;
    return escape(`${d} ${h}`);
  }
  if (typeof v === 'object') return escape(JSON.stringify(v));
  return escape(String(v));
}

/** Nomes das tabelas do banco, em ordem alfabética. */
async function tabelas(qr: QueryRunner, banco: string): Promise<string[]> {
  const linhas: { nome: string }[] = await qr.query(
    `SELECT TABLE_NAME AS nome FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'
      ORDER BY TABLE_NAME`,
    [banco],
  );
  return linhas.map((l) => l.nome);
}

/**
 * Monta o arquivo .sql inteiro. Devolve pedaços para o chamador ir escrevendo
 * na resposta, sem montar tudo na memória de uma vez.
 */
export async function* gerarDump(
  qr: QueryRunner,
  banco: string,
): AsyncGenerator<string> {
  const agora = new Date().toISOString().replace('T', ' ').slice(0, 19);
  yield [
    '-- Backup da Escala de Serviço',
    `-- Banco: ${banco}`,
    `-- Gerado em: ${agora}`,
    '--',
    '-- Para restaurar, use o botão "Restaurar" na aba Parâmetros do painel do',
    '-- brigada, ou: mysql -u USUARIO -p NOME_DO_BANCO < este-arquivo.sql',
    '',
    'SET NAMES utf8mb4;',
    'SET FOREIGN_KEY_CHECKS = 0;',
    // Sem SET SQL_MODE aqui de propósito. O mysqldump emite
    // NO_AUTO_VALUE_ON_ZERO, mas sob esse modo um INSERT com DEFAULT na coluna
    // AUTO_INCREMENT grava id 0 em vez de gerar o próximo — e o modo fica na
    // sessão. Como todo id vai explícito no arquivo, o modo não acrescenta nada
    // e só teria como efeito quebrar as inserções seguintes.
    '',
  ].join('\n');

  for (const tabela of await tabelas(qr, banco)) {
    const id = escapeId(tabela);
    const criacao: Record<string, string>[] = await qr.query(`SHOW CREATE TABLE ${id}`);
    const ddl = criacao[0]?.['Create Table'] ?? criacao[0]?.['Create View'];
    if (!ddl) continue;

    yield `\n-- ---------- tabela ${tabela} ----------\nDROP TABLE IF EXISTS ${id};\n${ddl};\n`;

    const colunas: { nome: string }[] = await qr.query(
      `SELECT COLUMN_NAME AS nome FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
      [banco, tabela],
    );
    const nomes = colunas.map((c) => c.nome);
    if (!nomes.length) continue;
    const listaColunas = nomes.map((n) => escapeId(n)).join(', ');

    // Lê em páginas para uma tabela grande não estourar a memória.
    const porPagina = 1000;
    let deslocamento = 0;
    let pendentes: string[] = [];

    const despejar = () => {
      if (!pendentes.length) return '';
      const sql = `INSERT INTO ${id} (${listaColunas}) VALUES\n${pendentes.join(',\n')};\n`;
      pendentes = [];
      return sql;
    };

    for (;;) {
      const linhas: Record<string, unknown>[] = await qr.query(
        `SELECT * FROM ${id} LIMIT ${porPagina} OFFSET ${deslocamento}`,
      );
      if (!linhas.length) break;
      for (const linha of linhas) {
        pendentes.push(`(${nomes.map((n) => valorSql(linha[n])).join(', ')})`);
        if (pendentes.length >= LINHAS_POR_INSERT) yield despejar();
      }
      if (linhas.length < porPagina) break;
      deslocamento += porPagina;
    }
    const resto = despejar();
    if (resto) yield resto;
  }

  yield '\nSET FOREIGN_KEY_CHECKS = 1;\n-- fim do backup\n';
}

/**
 * Separa o arquivo em comandos. Não dá para quebrar no ponto e vírgula seco:
 * ele aparece dentro de nome de militar, de observação e de comentário. Então
 * andamos caractere a caractere sabendo onde estamos.
 */
export function separarComandos(sql: string): string[] {
  const comandos: string[] = [];
  let atual = '';
  let aspas: string | null = null;
  let i = 0;

  while (i < sql.length) {
    const c = sql[i];
    const prox = sql[i + 1];

    if (aspas) {
      atual += c;
      if (c === '\\' && prox !== undefined) {
        // Barra invertida escapa o caractere seguinte, inclusive a própria aspa.
        atual += prox;
        i += 2;
        continue;
      }
      if (c === aspas) {
        // '' dentro de string é uma aspa literal, não o fim dela.
        if (prox === aspas) {
          atual += prox;
          i += 2;
          continue;
        }
        aspas = null;
      }
      i++;
      continue;
    }

    if (c === "'" || c === '"' || c === '`') {
      aspas = c;
      atual += c;
      i++;
      continue;
    }

    // Comentário de linha: -- até o fim, ou # até o fim.
    if ((c === '-' && prox === '-' && /[\s\0]/.test(sql[i + 2] ?? '\n')) || c === '#') {
      const fim = sql.indexOf('\n', i);
      i = fim === -1 ? sql.length : fim + 1;
      if (!atual.trim()) atual = '';
      continue;
    }

    // Comentário de bloco.
    if (c === '/' && prox === '*') {
      const fim = sql.indexOf('*/', i + 2);
      i = fim === -1 ? sql.length : fim + 2;
      continue;
    }

    if (c === ';') {
      if (atual.trim()) comandos.push(atual.trim());
      atual = '';
      i++;
      continue;
    }

    atual += c;
    i++;
  }

  if (atual.trim()) comandos.push(atual.trim());
  return comandos;
}
