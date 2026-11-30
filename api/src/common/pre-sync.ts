import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';

/**
 * Consertos no esquema que precisam acontecer ANTES do `synchronize`.
 *
 * O `synchronize` do TypeORM compara entidade com banco e emite o ALTER, mas
 * não sabe desfazer dependência entre objetos do MySQL. O caso concreto: a
 * `funcao_vaga` tinha a unique (funcaoId, postoId, companhia) e, como `funcaoId`
 * é a primeira coluna dela, o InnoDB usou esse mesmo índice para sustentar a
 * chave estrangeira da função — sem criar índice próprio. Quando a vaga deixou
 * de ser de um posto só, o `synchronize` tentou derrubar a unique e levou
 * ER_DROP_INDEX_FK (1553): "needed in a foreign key constraint". A subida
 * falhava, a API saía, o Docker reiniciava, e o ciclo não terminava nunca.
 *
 * A saída é tirar as chaves estrangeiras da tabela antes: sem elas o índice sai,
 * e logo em seguida o próprio `synchronize` recria as que as entidades pedem.
 *
 * Tudo aqui é idempotente — depois do primeiro acerto, não encontra mais nada
 * para fazer e sai calado.
 */

/** Índices de versões antigas que hoje atrapalham o `synchronize`. */
const INDICES_ABANDONADOS: { tabela: string; indice: string; motivo: string }[] = [
  {
    tabela: 'funcao_vaga',
    indice: 'uq_funcao_posto_companhia',
    motivo: 'a vaga deixou de ser de um posto só e passou a aceitar vários',
  },
];

async function existeTabela(ds: DataSource, banco: string, tabela: string): Promise<boolean> {
  const r: { n: number }[] = await ds.query(
    `SELECT COUNT(*) AS n FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?`,
    [banco, tabela],
  );
  return Number(r[0]?.n ?? 0) > 0;
}

async function existeIndice(
  ds: DataSource,
  banco: string,
  tabela: string,
  indice: string,
): Promise<boolean> {
  const r: { n: number }[] = await ds.query(
    `SELECT COUNT(*) AS n FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [banco, tabela, indice],
  );
  return Number(r[0]?.n ?? 0) > 0;
}

async function chavesEstrangeiras(
  ds: DataSource,
  banco: string,
  tabela: string,
): Promise<string[]> {
  const r: { nome: string }[] = await ds.query(
    `SELECT CONSTRAINT_NAME AS nome FROM information_schema.TABLE_CONSTRAINTS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND CONSTRAINT_TYPE = 'FOREIGN KEY'`,
    [banco, tabela],
  );
  return r.map((x) => x.nome);
}

/**
 * Tabelas de versões antigas que não têm mais uso. Só saem se estiverem
 * vazias: apagar dado por arrumação não é tarefa de quem sobe a aplicação.
 */
const TABELAS_ABANDONADAS: { tabela: string; motivo: string }[] = [
  {
    tabela: 'autorizacao_especial',
    motivo: 'virou alteracao_excepcional, que vale também por posto inteiro',
  },
];

async function contarLinhas(ds: DataSource, tabela: string): Promise<number> {
  const r: { n: number }[] = await ds.query(`SELECT COUNT(*) AS n FROM \`${tabela}\``);
  return Number(r[0]?.n ?? 0);
}

export async function prepararEsquema(ds: DataSource, log: Logger): Promise<void> {
  const banco = String(ds.options.database ?? '');
  if (!banco) return;

  for (const { tabela, motivo } of TABELAS_ABANDONADAS) {
    if (!(await existeTabela(ds, banco, tabela))) continue;
    const linhas = await contarLinhas(ds, tabela);
    if (linhas > 0) {
      log.warn(
        `Tabela "${tabela}" não é mais usada (${motivo}), mas tem ${linhas} linha(s) — ` +
          'mantida. Confira o conteúdo e apague à mão quando quiser.',
      );
      continue;
    }
    await ds.query(`DROP TABLE \`${tabela}\``);
    log.log(`Tabela "${tabela}" removida: ${motivo}.`);
  }

  for (const { tabela, indice, motivo } of INDICES_ABANDONADOS) {
    if (!(await existeTabela(ds, banco, tabela))) continue;
    if (!(await existeIndice(ds, banco, tabela, indice))) continue;

    log.warn(`Esquema antigo em "${tabela}": ${motivo}. Preparando a migração.`);
    // As FKs saem para liberar o índice; o synchronize recria as que as
    // entidades declaram, logo em seguida.
    for (const fk of await chavesEstrangeiras(ds, banco, tabela)) {
      await ds.query(`ALTER TABLE \`${tabela}\` DROP FOREIGN KEY \`${fk}\``);
    }
    await ds.query(`DROP INDEX \`${indice}\` ON \`${tabela}\``);
    log.warn(`Índice "${indice}" removido. O esquema novo será montado agora.`);
  }
}
