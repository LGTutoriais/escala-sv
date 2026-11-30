import { separarComandos } from '../crud/sql-dump';

let falhas = 0;
let total = 0;
const ok = (c: boolean, m: string) => {
  total++;
  console.log(c ? `  \x1b[32m✓\x1b[0m ${m}` : `  \x1b[31m✗ FALHOU:\x1b[0m ${m}`);
  if (!c) falhas++;
};
const secao = (t: string) => console.log(`\n\x1b[1m${t}\x1b[0m`);

secao('Separar os comandos de um backup');
{
  const c = separarComandos('SELECT 1; SELECT 2;');
  ok(c.length === 2, 'dois comandos simples viram dois');
  ok(c[0] === 'SELECT 1' && c[1] === 'SELECT 2', 'sem o ponto e vírgula no fim');

  ok(separarComandos('SELECT 1').length === 1, 'o último comando não precisa de ponto e vírgula');
  ok(separarComandos('   \n\n  ').length === 0, 'arquivo em branco não gera comando');
  ok(separarComandos(';;;').length === 0, 'ponto e vírgula solto não gera comando vazio');
}

secao('Ponto e vírgula dentro de texto não parte o comando');
{
  // O caso real: observação de militar com ponto e vírgula no meio.
  const sql = "INSERT INTO `militar` VALUES (1, 'Dispensado; volta dia 10');";
  const c = separarComandos(sql);
  ok(c.length === 1, 'ponto e vírgula dentro de aspas simples não separa');
  ok(c[0].includes('Dispensado; volta dia 10'), 'e o texto chega inteiro');

  ok(separarComandos('INSERT INTO t VALUES ("a; b"); SELECT 1;').length === 2,
    'aspas duplas também protegem');
  ok(separarComandos('SELECT `coluna; esquisita` FROM t; SELECT 1;').length === 2,
    'crase também protege');
}

secao('Aspas escapadas');
{
  const c = separarComandos("INSERT INTO t VALUES ('O\\'Brien; filho'); SELECT 1;");
  ok(c.length === 2, "barra invertida escapa a aspa sem encerrar o texto");
  ok(c[0].includes("O\\'Brien; filho"), 'e o conteúdo escapado é preservado');

  const dobrada = separarComandos("INSERT INTO t VALUES ('aspas '' no meio; aqui'); SELECT 1;");
  ok(dobrada.length === 2, "'' dentro do texto é aspa literal, não fim do texto");

  // Barra invertida no fim do texto: a aspa seguinte fecha mesmo.
  const barra = separarComandos("INSERT INTO t VALUES ('c:\\\\'); SELECT 1;");
  ok(barra.length === 2, 'barra invertida dobrada não engole o fechamento');
}

secao('Comentários são ignorados');
{
  const sql = [
    '-- Backup da Escala; gerado hoje',
    'SELECT 1;',
    '# outro comentário; com ponto e vírgula',
    '/* bloco;',
    '   de várias linhas */',
    'SELECT 2;',
  ].join('\n');
  const c = separarComandos(sql);
  ok(c.length === 2, 'comentário de linha, de # e de bloco não viram comandos');
  ok(c[0] === 'SELECT 1' && c[1].trim() === 'SELECT 2', 'e os comandos saem limpos');

  // "--" só é comentário quando vem seguido de espaço: 5--3 é uma conta.
  ok(separarComandos('SELECT 5--3;').length === 1, 'dois hifens colados não abrem comentário');

  ok(separarComandos("SELECT '-- não é comentário; é texto';").length === 1,
    'comentário dentro de aspas é só texto');
}

secao('Um backup de verdade, em miniatura');
{
  const sql = `-- Backup da Escala de Serviço
-- Gerado em: 2026-11-18 17:00:00

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ---------- tabela militar ----------
DROP TABLE IF EXISTS \`militar\`;
CREATE TABLE \`militar\` (
  \`id\` int NOT NULL AUTO_INCREMENT,
  \`nomeGuerra\` varchar(60) NOT NULL,
  \`observacao\` text,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT INTO \`militar\` (\`id\`, \`nomeGuerra\`, \`observacao\`) VALUES
(1, 'TOLEDO', 'Motorista; habilitado desde 2024'),
(2, 'ALVES', NULL);

SET FOREIGN_KEY_CHECKS = 1;
-- fim do backup
`;
  const c = separarComandos(sql);
  ok(c.length === 6, `o backup rende 6 comandos (saíram ${c.length})`);
  ok(c[0] === 'SET NAMES utf8mb4', 'o primeiro é o SET NAMES');
  ok(c[2].startsWith('DROP TABLE IF EXISTS'), 'o DROP vem antes do CREATE');
  ok(c[3].startsWith('CREATE TABLE') && c[3].includes('PRIMARY KEY'),
    'o CREATE sai inteiro, com as quebras de linha');
  ok(c[4].startsWith('INSERT INTO') && c[4].includes('Motorista; habilitado desde 2024'),
    'o INSERT sai inteiro, com o ponto e vírgula do texto');
  ok(c[5] === 'SET FOREIGN_KEY_CHECKS = 1', 'e o último religa a checagem de chave estrangeira');
}

console.log(`\n\x1b[1m${total - falhas}/${total} verificações passaram\x1b[0m`);
if (falhas) {
  console.log(`\x1b[31m${falhas} falha(s)\x1b[0m`);
  process.exit(1);
}
