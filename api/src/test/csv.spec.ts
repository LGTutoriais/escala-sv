import { lerCsv, lerData, mapearColunas, normalizar } from '../crud/csv';

let falhas = 0;
let total = 0;
const ok = (c: boolean, m: string) => {
  total++;
  console.log(c ? `  ✓ ${m}` : `  ✗ FALHOU: ${m}`);
  if (!c) falhas++;
};

console.log('Leitura de CSV');
const csv =
  '﻿Posto/Graduação;Nome de Guerra;Companhia/Seção\r\n3º Sgt;SILVA;1ª Cia\r\n"Sd EP";"SOUZA, J.";"2ª Cia"\r\nCb;PEREIRA;Cmdo\r\n';
const linhas = lerCsv(csv);
ok(linhas.length === 4, `4 linhas lidas (cabeçalho + 3), obteve ${linhas.length}`);
ok(linhas[0][0] === 'Posto/Graduação', 'BOM removido do primeiro cabeçalho');
ok(linhas[2][1] === 'SOUZA, J.', 'campo entre aspas com vírgula dentro preservado');
ok(linhas[3][2] === 'Cmdo', 'última linha com CRLF final lida corretamente');

const mapa = mapearColunas(linhas[0]);
ok(!('erro' in mapa), 'cabeçalho em português reconhecido');
if (!('erro' in mapa)) {
  ok(
    mapa.posto === 0 && mapa.nomeGuerra === 1 && mapa.companhia === 2,
    'colunas mapeadas na ordem certa',
  );
}

const porVirgula = lerCsv('Posto,Nome de Guerra,Cia\nSd EV,LIMA,3ª Cia\n');
ok(porVirgula.length === 2 && porVirgula[1][1] === 'LIMA', 'separador vírgula detectado');

const faltando = mapearColunas(['Patente', 'Apelido']);
ok('erro' in faltando, 'cabeçalho inválido é rejeitado com mensagem');
if ('erro' in faltando) {
  ok(faltando.erro.includes('Nome de Guerra'), `a mensagem diz o que falta: ${faltando.erro.slice(0, 60)}...`);
}

ok(normalizar('Posto/Graduação') === 'postograduacao', 'normalizar remove acento e pontuação');
ok(normalizar('3º Sgt') === '3osgt', 'ordinal masculino vira letra');
ok(
  normalizar('3º Sgt') === normalizar('3o Sgt'),
  'planilha digitada sem o caractere ordinal casa com o posto cadastrado',
);
ok(normalizar('1ª Cia') === normalizar('1a Cia'), 'o mesmo vale para o ordinal feminino');
ok(normalizar('2ª Cia') !== normalizar('1ª Cia'), 'companhias diferentes continuam diferentes');
ok(normalizar(' SD ep ') === 'sdep', 'normalizar ignora espaços e caixa');

console.log('\nColunas opcionais de início de folga');
const comFolga = lerCsv(
  'Posto/Graduação;Nome de Guerra;Companhia/Seção;Última Escala Preta;Última Escala Vermelha\n' +
    '3º Sgt;SILVA;1ª Cia;31/12/2026;2026-11-05\n',
);
const mapaFolga = mapearColunas(comFolga[0]);
ok(!('erro' in mapaFolga), 'cabeçalho com colunas extras continua válido');
if (!('erro' in mapaFolga)) {
  ok(mapaFolga.ultimaPreta === 3 && mapaFolga.ultimaVermelha === 4, 'as colunas de folga foram localizadas');
  ok(mapaFolga.ultimaCorrida === -1, 'coluna de corrida ausente é marcada como inexistente');
}

const semFolga = mapearColunas(['Posto', 'Nome de Guerra', 'Cia']);
if (!('erro' in semFolga)) {
  ok(
    semFolga.ultimaPreta === -1 && semFolga.ultimaVermelha === -1,
    'arquivo sem as colunas extras continua sendo aceito',
  );
}

console.log('\nLeitura de datas');
ok(lerData('31/12/2026') === '2026-12-31', 'formato brasileiro, que é o que o Excel grava');
ok(lerData('5/1/2026') === '2026-01-05', 'dia e mês com um dígito');
ok(lerData('2026-11-05') === '2026-11-05', 'formato ISO');
ok(lerData('05.11.2026') === '2026-11-05', 'separador ponto');
ok(lerData('31/12/26') === '2026-12-31', 'ano com dois dígitos vira 20xx');
ok(lerData('') === null, 'célula vazia devolve nulo, não erro');
ok(lerData(undefined) === null, 'coluna ausente devolve nulo');
ok(lerData('  ') === null, 'só espaços conta como vazio');
ok(lerData('30/02/2026') === false, 'data inexistente é recusada');
ok(lerData('31/13/2026') === false, 'mês inválido é recusado');
ok(lerData('ontem') === false, 'texto qualquer é recusado');

console.log(`\n${total - falhas}/${total} verificações passaram`);
if (falhas > 0) process.exit(1);
