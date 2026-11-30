import { EscaladoBI, FuncaoBI, montarBoletim, relacionarNomes } from '../escala/boletim';

let falhas = 0;
let total = 0;
const ok = (c: boolean, m: string) => {
  total++;
  console.log(c ? `  \x1b[32m✓\x1b[0m ${m}` : `  \x1b[31m✗ FALHOU:\x1b[0m ${m}`);
  if (!c) falhas++;
};
const secao = (t: string) => console.log(`\n\x1b[1m${t}\x1b[0m`);

// Postos, na hierarquia da OM.
const POSTO = {
  cap: { id: 1, ordem: 2, abrev: 'Cap' },
  ten1: { id: 2, ordem: 3, abrev: '1º Ten' },
  sgt2: { id: 3, ordem: 9, abrev: '2º Sgt' },
  sgt3: { id: 4, ordem: 10, abrev: '3º Sgt' },
  cb: { id: 5, ordem: 12, abrev: 'Cb' },
  sdEP: { id: 6, ordem: 14, abrev: 'Sd EP' },
  sdEV: { id: 7, ordem: 15, abrev: 'Sd EV' },
};

let seq = 0;
function esc(funcaoId: number, posto: { id: number; ordem: number; abrev: string }, nome: string): EscaladoBI {
  return {
    funcaoId,
    postoId: posto.id,
    postoAbrev: posto.abrev,
    postoOrdem: posto.ordem,
    nomeGuerra: nome,
    textoLivre: null,
    ordemAntiguidade: ++seq,
  };
}

function fn(
  id: number,
  rotuloBI: string,
  over: Partial<FuncaoBI> = {},
): FuncaoBI {
  return {
    id,
    nome: rotuloBI,
    rotuloBI,
    secaoBI: 'INTERNA',
    mostrarVazioBI: false,
    ordemBI: id,
    ordem: id,
    ...over,
  };
}

// ------------------------------------------------------- o modelo da OM
secao('Boletim no modelo do da OM');

const funcoes: FuncaoBI[] = [
  fn(1, 'Sup Dia Gu', { secaoBI: 'EXTERNA' }),
  fn(2, 'Mot Sup Dia Gu', { secaoBI: 'EXTERNA' }),
  fn(3, 'Of Dia da OM'),
  fn(4, 'Adj Of Dia da OM'),
  fn(5, 'Cmt Gd da OM'),
  fn(6, 'Cb Gd da OM'),
  fn(7, 'Mot Dia da OM'),
  fn(8, 'Bombeiro Dia da OM (Sobreaviso)', { mostrarVazioBI: true }),
  fn(9, 'Gd da OM'),
  fn(10, 'Sgt Dia ao Batalhão'),
  fn(11, 'Cb Dia ao Batalhão'),
  fn(12, 'Plantões 1ª Cia'),
  fn(13, 'Plantões da 2ª Subunidade'),
  fn(14, 'Graduado de dia ao Rancho (Sobreaviso)', { mostrarVazioBI: true }),
  fn(15, 'Guarnição de serviço ao Rancho', { mostrarVazioBI: true }),
  fn(16, 'Anotador', { secaoBI: 'OCULTA' }),
];

const escalados: EscaladoBI[] = [
  esc(1, POSTO.cap, 'SANTOS'),
  esc(2, POSTO.sdEP, 'BRITO'),
  esc(3, POSTO.ten1, 'SILVEIRA'),
  esc(4, POSTO.sgt2, 'DE SOUZA'),
  esc(5, POSTO.sgt3, 'QUEIROZ'),
  esc(6, POSTO.cb, 'NOGUEIRA'),
  esc(7, POSTO.sdEP, 'PEREIRA'),
  esc(9, POSTO.sdEP, 'ALVES'),
  esc(9, POSTO.sdEP, 'BARROS'),
  esc(9, POSTO.sdEV, 'CASTRO'),
  esc(9, POSTO.sdEV, 'JARDIM'),
  esc(9, POSTO.sdEV, 'FONSECA'),
  esc(9, POSTO.sdEV, 'IZIDORO'),
  esc(9, POSTO.sdEV, 'LEAL'),
  esc(9, POSTO.sdEV, 'MACEDO'),
  esc(9, POSTO.sdEV, 'PINTO'),
  esc(10, POSTO.sgt3, 'TAVARES'),
  esc(11, POSTO.cb, 'LIMA'),
  esc(12, POSTO.sdEV, 'GOMES'),
  esc(13, POSTO.sdEP, 'DUARTE'),
  esc(16, POSTO.sdEP, 'QUEM NAO SAI NO BI'),
];

const ESPERADO = `PARA O DIA 19 DE NOVEMBRO DE 2026 (quinta-feira)

EXTERNA:
- Sup Dia Gu: Cap SANTOS
- Mot Sup Dia Gu: Sd EP BRITO

INTERNA:
- Of Dia da OM: 1º Ten SILVEIRA
- Adj Of Dia da OM: 2º Sgt DE SOUZA
- Cmt Gd da OM: 3º Sgt QUEIROZ
- Cb Gd da OM: Cb NOGUEIRA
- Mot Dia da OM: Sd EP PEREIRA
- Bombeiro Dia da OM (Sobreaviso):
- Gd da OM: Sd EP ALVES, BARROS, Sd EV CASTRO, JARDIM, FONSECA, IZIDORO, LEAL, MACEDO e PINTO
- Sgt Dia ao Batalhão: 3º Sgt TAVARES
- Cb Dia ao Batalhão: Cb LIMA
- Plantões 1ª Cia: Sd EV GOMES
- Plantões da 2ª Subunidade: Sd EP DUARTE
- Graduado de dia ao Rancho (Sobreaviso):
- Guarnição de serviço ao Rancho:`;

const b = montarBoletim('2026-11-19', funcoes, escalados);

if (b.texto === ESPERADO) {
  ok(true, 'o texto saiu exatamente igual ao modelo da OM');
} else {
  ok(false, 'o texto difere do modelo — comparação linha a linha abaixo');
  const saiu = b.texto.split('\n');
  const quer = ESPERADO.split('\n');
  for (let i = 0; i < Math.max(saiu.length, quer.length); i++) {
    if (saiu[i] !== quer[i]) {
      console.log(`      linha ${i + 1}`);
      console.log(`        esperado: ${JSON.stringify(quer[i])}`);
      console.log(`        obtido:   ${JSON.stringify(saiu[i])}`);
    }
  }
}

ok(b.cabecalho === 'PARA O DIA 19 DE NOVEMBRO DE 2026 (quinta-feira)', 'cabeçalho com data por extenso e dia da semana');
ok(b.secoes.length === 2, 'saíram as duas seções');
ok(b.secoes[0].titulo === 'EXTERNA', 'a externa vem primeiro');
ok(!b.texto.includes('QUEM NAO SAI NO BI'), 'função marcada como oculta não é publicada');

secao('Negrito: só o posto e o nome ficam sem');
ok(b.html.includes('<b>PARA O DIA 19 DE NOVEMBRO DE 2026 (quinta-feira)</b>'), 'cabeçalho em negrito');
ok(b.html.includes('<b>EXTERNA:</b>'), 'título da seção em negrito');
ok(
  b.html.includes('<b>- Of Dia da OM:</b> 1º Ten SILVEIRA'),
  'o rótulo vai em negrito e o militar fora dele',
);
ok(
  !/<b>[^<]*SILVEIRA/.test(b.html),
  'nenhum nome de militar aparece dentro de negrito',
);
ok(b.html.includes('<b>- Bombeiro Dia da OM (Sobreaviso):</b></div>'), 'linha de sobreaviso vazia mantém o rótulo em negrito');

secao('Seção externa só aparece quando há o que publicar');
{
  const semExterna = montarBoletim('2026-11-19', funcoes.filter((f) => f.secaoBI !== 'EXTERNA'), escalados);
  ok(!semExterna.texto.includes('EXTERNA:'), 'sem funções externas, a seção some');
  ok(semExterna.texto.includes('INTERNA:'), 'a interna continua');
}

secao('Relação de nomes');
{
  ok(relacionarNomes([esc(1, POSTO.cb, 'LIMA')]) === 'Cb LIMA', 'um só militar: sem vírgula e sem "e"');
  ok(
    relacionarNomes([esc(1, POSTO.sdEP, 'A'), esc(1, POSTO.sdEP, 'B')]) === 'Sd EP A e B',
    'dois do mesmo posto: a sigla não repete e entra o "e"',
  );
  ok(
    relacionarNomes([esc(1, POSTO.sdEP, 'A'), esc(1, POSTO.sdEP, 'B'), esc(1, POSTO.sdEV, 'C')]) ===
      'Sd EP A, B e Sd EV C',
    'a sigla reaparece quando muda o posto',
  );
  ok(relacionarNomes([]) === '', 'sem ninguém, conteúdo vazio');

  const comTexto: EscaladoBI = {
    funcaoId: 1, postoId: 0, postoAbrev: '', postoOrdem: 99,
    nomeGuerra: '', textoLivre: 'A Cargo da 3ª Cia', ordemAntiguidade: 1,
  };
  ok(
    relacionarNomes([esc(1, POSTO.sdEP, 'A'), comTexto]) === 'Sd EP A e A Cargo da 3ª Cia',
    'vaga com texto livre entra na relação como está',
  );
}

secao('Ordem própria do boletim');
{
  const trocado = funcoes.map((f) => (f.id === 10 ? { ...f, ordemBI: 5.5 } : f));
  const r = montarBoletim('2026-11-19', trocado, escalados);
  const linhas = r.secoes.find((s) => s.titulo === 'INTERNA')!.linhas.map((l) => l.rotulo);
  ok(
    linhas.indexOf('Sgt Dia ao Batalhão') < linhas.indexOf('Cb Gd da OM'),
    'a ordem no boletim é independente da ordem de preenchimento da escala',
  );
}

console.log(`\n\x1b[1m${total - falhas}/${total} verificações passaram\x1b[0m`);
if (falhas > 0) process.exit(1);
