/**
 * Testes do planejador de escala. Rodam sem banco: `npm run build:dev && node dist/test/planejador.spec.js`
 * Cada bloco cita o requisito que verifica.
 */
import { diaDaSemana, diffDays } from '../common/date-utils';
import {
  EntradaGeracao,
  FuncaoInfo,
  MilitarInfo,
  fimDaIndisponibilidade,
  planejar,
  ServicoInfo,
  tipoDoDia,
} from '../escala/planejador';

let falhas = 0;
let total = 0;
function ok(cond: boolean, msg: string) {
  total++;
  if (cond) console.log(`  ✓ ${msg}`);
  else {
    falhas++;
    console.log(`  ✗ FALHOU: ${msg}`);
  }
}
function secao(t: string) {
  console.log(`\n${t}`);
}

const POSTOS = [
  { id: 1, ordem: 1, abreviacao: '3º Sgt' },
  { id: 2, ordem: 2, abreviacao: 'Cb' },
  { id: 3, ordem: 3, abreviacao: 'Sd EP' },
];

function sd(id: number, ordem: number, over: Partial<MilitarInfo> = {}): MilitarInfo {
  return {
    id,
    nomeGuerra: `SD${id}`,
    postoId: 3,
    ordemAntiguidade: ordem,
    dataZeroPreta: null,
    dataZeroVermelha: null,
    dataZeroCorrida: null,
    habilitadoMotorista: false,
    companhia: '',
    funcoesBloqueadas: [],
    ...over,
  };
}

function fn(id: number, nome: string, over: Partial<FuncaoInfo> = {}): FuncaoInfo {
  return {
    id,
    nome,
    sistema: 'PRETA_VERMELHA',
    ordem: id,
    exigeHabilitacao: false,
    preferenciaAntiguidade: 'INDIFERENTE',
    ...over,
  };
}

function base(over: Partial<EntradaGeracao> = {}): EntradaGeracao {
  return {
    inicio: '2026-01-04', // domingo
    fim: '2026-01-10',
    postos: POSTOS,
    militares: [],
    funcoes: [fn(10, 'Sentinela', { ordem: 1 })],
    vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
    dispensas: [],
    diasTipo: {},
    historico: [],
    preservadas: [],
    intervaloMinimo: 2,
    ...over,
  };
}

// ---------------------------------------------------------------- calendário
secao('Requisito 4/15/16 — tipo do dia');
ok(diaDaSemana('2026-01-04') === 0, '2026-01-04 é domingo (âncora dos testes)');
ok(tipoDoDia('2026-01-05', {}) === 'PRETA', 'segunda sem exceção é PRETA');
ok(tipoDoDia('2026-01-04', {}) === 'VERMELHA', 'domingo sem exceção é VERMELHA');
ok(
  tipoDoDia('2026-01-07', { '2026-01-07': 'VERMELHA' }) === 'VERMELHA',
  'quarta marcada como feriado vira VERMELHA',
);
ok(
  tipoDoDia('2026-01-10', { '2026-01-10': 'PRETA' }) === 'PRETA',
  'sábado marcado com expediente vira PRETA',
);

// ------------------------------------------------------- mais folgado entra
secao('Requisito 5 — entra quem tem mais dias de folga');
{
  const r = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      militares: [
        sd(1, 1, { dataZeroPreta: '2026-01-01' }), // 4 dias de folga
        sd(2, 2, { dataZeroPreta: '2025-12-20' }), // 16 dias de folga
        sd(3, 3, { dataZeroPreta: '2026-01-04' }), // 1 dia
      ],
    }),
  );
  ok(r.novas.length === 1, 'preencheu a única vaga do dia');
  ok(r.novas[0].militarId === 2, 'escalou o SD2, que estava com mais folga na preta');
}

// --------------------------------------------------- escalas independentes
secao('Requisito 19 — zerar a preta não zera a vermelha');
{
  const r = planejar(
    base({
      inicio: '2026-01-05', // segunda (preta)
      fim: '2026-01-05',
      militares: [
        // SD1 tirou vermelha ontem, mas a preta dele está velha: deve entrar.
        sd(1, 1, { dataZeroPreta: '2025-11-01', dataZeroVermelha: '2026-01-04' }),
        sd(2, 2, { dataZeroPreta: '2026-01-02', dataZeroVermelha: '2025-11-01' }),
      ],
      intervaloMinimo: 0, // isola a regra de folga do intervalo
    }),
  );
  ok(r.novas[0]?.militarId === 1, 'na preta, pesa só a folga da preta');

  const r2 = planejar(
    base({
      inicio: '2026-01-04', // domingo (vermelha)
      fim: '2026-01-04',
      militares: [
        sd(1, 1, { dataZeroPreta: '2025-11-01', dataZeroVermelha: '2026-01-03' }),
        sd(2, 2, { dataZeroPreta: '2026-01-02', dataZeroVermelha: '2025-11-01' }),
      ],
      intervaloMinimo: 0,
    }),
  );
  ok(r2.novas[0]?.militarId === 2, 'na vermelha, pesa só a folga da vermelha');
}

// ------------------------------------------------------- intervalo de 2 dias
secao('Requisito 7 — pelo menos 2 dias livres entre serviços');
{
  // 4 soldados e 1 vaga por dia: dá folga de sobra para honrar o intervalo.
  // As sementes vêm preenchidas porque é assim que o brigada cadastra o
  // efetivo (requisito 21); sem elas todos começam com folga infinita.
  const r = planejar(
    base({
      inicio: '2026-01-04',
      fim: '2026-01-24',
      militares: [
        sd(1, 1, { dataZeroPreta: '2025-12-28', dataZeroVermelha: '2025-12-20' }),
        sd(2, 2, { dataZeroPreta: '2025-12-29', dataZeroVermelha: '2025-12-21' }),
        sd(3, 3, { dataZeroPreta: '2025-12-30', dataZeroVermelha: '2025-12-22' }),
        sd(4, 4, { dataZeroPreta: '2025-12-31', dataZeroVermelha: '2025-12-23' }),
      ],
    }),
  );
  const porMilitar = new Map<number, string[]>();
  for (const n of r.novas) {
    const l = porMilitar.get(n.militarId) ?? [];
    l.push(n.data);
    porMilitar.set(n.militarId, l);
  }
  let menorGap = Infinity;
  for (const datas of porMilitar.values()) {
    datas.sort();
    for (let i = 1; i < datas.length; i++) {
      menorGap = Math.min(menorGap, diffDays(datas[i - 1], datas[i]));
    }
  }
  ok(menorGap >= 3, `menor intervalo observado foi ${menorGap} (>= 3 = 2 dias livres)`);
  ok(r.intervalosRelaxados.length === 0, 'não precisou relaxar o intervalo');

  // Domingo -> só pode voltar na quarta. O SD1 tirou domingo e é o mais folgado
  // da preta; mesmo assim segunda e terça têm de ir para outros.
  const r2 = planejar(
    base({
      inicio: '2026-01-05', // segunda
      fim: '2026-01-07', // quarta
      militares: [
        sd(1, 1, { dataZeroPreta: '2025-12-20', dataZeroVermelha: '2025-12-28' }),
        sd(2, 2, { dataZeroPreta: '2025-12-28', dataZeroVermelha: '2025-12-29' }),
        sd(3, 3, { dataZeroPreta: '2025-12-29', dataZeroVermelha: '2025-12-30' }),
        sd(4, 4, { dataZeroPreta: '2025-12-30', dataZeroVermelha: '2025-12-31' }),
      ],
      historico: [
        {
          data: '2026-01-04', // tirou domingo na vermelha
          funcaoId: 10,
          militarId: 1,
          postoId: 3,
          tipoEscala: 'VERMELHA',
          zeraFolga: true,
        },
      ],
    }),
  );
  const diaDoSd1 = r2.novas.filter((n) => n.militarId === 1).map((n) => n.data);
  ok(
    !diaDoSd1.includes('2026-01-05') && !diaDoSd1.includes('2026-01-06'),
    'quem tirou domingo não entrou na segunda nem na terça',
  );
  ok(
    diaDoSd1.includes('2026-01-07'),
    `voltou a ser escalável na quarta (obteve: ${JSON.stringify(diaDoSd1)})`,
  );
  ok(r2.novas.length === 3, 'os três dias foram preenchidos, sem vaga em aberto');
  ok(r2.intervalosRelaxados.length === 0, 'com efetivo suficiente, o intervalo foi respeitado');

  // Com efetivo insuficiente, o motor prefere relaxar a deixar a guarda vazia.
  const r3 = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-07',
      militares: [sd(1, 1, { dataZeroPreta: '2025-01-01' })], // único militar
      historico: [
        {
          data: '2026-01-04',
          funcaoId: 10,
          militarId: 1,
          postoId: 3,
          tipoEscala: 'VERMELHA',
          zeraFolga: true,
        },
      ],
    }),
  );
  ok(r3.novas.length === 3, 'com um só militar, o motor relaxa e não deixa o posto vazio');
  ok(r3.intervalosRelaxados.length > 0, 'e reporta cada relaxamento ao brigada');
}

// -------------------------------------------------------------- dispensas
secao('Requisito 6/14 — militar dispensado não é escalado');
{
  const r = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-07',
      militares: [sd(1, 1, { dataZeroPreta: '2025-01-01' }), sd(2, 2)],
      dispensas: [{ militarId: 1, dataInicio: '2026-01-05', dataFim: '2026-01-06' }],
      intervaloMinimo: 0,
    }),
  );
  const d5 = r.novas.find((n) => n.data === '2026-01-05');
  const d6 = r.novas.find((n) => n.data === '2026-01-06');
  const d7 = r.novas.find((n) => n.data === '2026-01-07');
  ok(d5?.militarId === 2 && d6?.militarId === 2, 'durante a dispensa, o SD1 não entrou');
  ok(d7?.militarId === 1, 'no dia seguinte ao fim da dispensa o SD1 voltou a ser escalável');
}

// ------------------------------------------------------------- desempate
secao('Requisito 24 — empate de folga vai para o mais moderno');
{
  const r = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      militares: [
        sd(1, 1, { dataZeroPreta: '2026-01-01' }), // mais antigo
        sd(2, 5, { dataZeroPreta: '2026-01-01' }), // mais moderno, mesma folga
        sd(3, 3, { dataZeroPreta: '2026-01-01' }),
      ],
    }),
  );
  ok(r.novas[0]?.militarId === 2, 'escalou o de maior ordem de antiguidade (mais moderno)');
}

// ------------------------------------------------------------ escala corrida
secao('Requisito 17 — função corrida ignora o calendário');
{
  const r = planejar(
    base({
      inicio: '2026-01-04', // domingo
      fim: '2026-01-05', // segunda
      funcoes: [fn(20, 'Motorista de Dia', { sistema: 'CORRIDA', ordem: 1 })],
      vagas: [{ funcaoId: 20, postoIds: [3], qtdPreta: 0, qtdVermelha: 0, qtdCorrida: 1 }],
      militares: [sd(1, 1), sd(2, 2)],
      intervaloMinimo: 0,
    }),
  );
  ok(r.novas.length === 2, 'função corrida escalou no domingo e na segunda');
  ok(
    r.novas.every((n) => n.tipoEscala === 'CORRIDA'),
    'os serviços foram marcados como CORRIDA, não preta/vermelha',
  );
}

// ------------------------------------------------- quantidades por escala
secao('Requisito 13 — quantidade por posto e por escala');
{
  const r = planejar(
    base({
      inicio: '2026-01-04', // domingo = vermelha
      fim: '2026-01-05', // segunda = preta
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 6, qtdVermelha: 3, qtdCorrida: 0 }],
      militares: Array.from({ length: 12 }, (_, i) => sd(i + 1, i + 1)),
      intervaloMinimo: 0,
    }),
  );
  ok(r.novas.filter((n) => n.data === '2026-01-04').length === 3, 'domingo (vermelha): 3 sentinelas');
  ok(r.novas.filter((n) => n.data === '2026-01-05').length === 6, 'segunda (preta): 6 sentinelas');
}

// ---------------------------------------------------- escalações preservadas
secao('Requisito 18 — edição manual é preservada e consome a vaga');
{
  const manual: ServicoInfo = {
    data: '2026-01-05',
    funcaoId: 10,
    militarId: 3,
    postoId: 3,
    tipoEscala: 'PRETA',
    zeraFolga: false, // o brigada decidiu que este serviço não zera a folga
  };
  const r = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-06',
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
      militares: [sd(1, 1, { dataZeroPreta: '2025-01-01' }), sd(2, 2), sd(3, 3)],
      preservadas: [manual],
    }),
  );
  const d5 = r.novas.filter((n) => n.data === '2026-01-05');
  ok(d5.length === 0, 'a vaga do dia 05 já estava tomada pela escalação manual');
  const d6 = r.novas.find((n) => n.data === '2026-01-06');
  ok(
    d6 !== undefined && d6.militarId !== 3,
    'no dia 06 entrou outro militar: o intervalo mínimo barra o SD3 ainda que o serviço dele não tenha zerado folga',
  );
}

secao('Requisito 18/22 — serviço que não zera a folga não altera a contagem');
{
  // SD1 tirou serviço no dia 05 sem zerar; no dia 08 ele ainda é o mais folgado.
  const r = planejar(
    base({
      inicio: '2026-01-08',
      fim: '2026-01-08',
      militares: [
        sd(1, 1, { dataZeroPreta: '2025-01-01' }),
        sd(2, 2, { dataZeroPreta: '2025-06-01' }),
      ],
      historico: [
        {
          data: '2026-01-05',
          funcaoId: 10,
          militarId: 1,
          postoId: 3,
          tipoEscala: 'PRETA',
          zeraFolga: false,
        },
      ],
    }),
  );
  ok(r.novas[0]?.militarId === 1, 'o serviço com zeraFolga=false não zerou a folga do SD1');
}

secao('Requisito 22 — a folga vem da última data, não da contagem de serviços');
{
  // SD2 tirou 5 serviços, mas o último foi há muito tempo: ele é o mais folgado.
  const historico: ServicoInfo[] = ['2025-09-01', '2025-09-10', '2025-09-20', '2025-10-01'].map(
    (data) => ({
      data,
      funcaoId: 10,
      militarId: 2,
      postoId: 3,
      tipoEscala: 'PRETA',
      zeraFolga: true,
    }),
  );
  historico.push({
    data: '2026-01-02',
    funcaoId: 10,
    militarId: 1,
    postoId: 3,
    tipoEscala: 'PRETA',
    zeraFolga: true,
  });
  const r = planejar(
    base({ inicio: '2026-01-06', fim: '2026-01-06', militares: [sd(1, 1), sd(2, 2)], historico }),
  );
  ok(
    r.novas[0]?.militarId === 2,
    'o SD2 entrou apesar de ter mais serviços no histórico: a folga dele é maior',
  );
}

secao('Requisito 7 — relaxamento quando o efetivo não permite o intervalo');
{
  const r = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-08',
      militares: [sd(1, 1), sd(2, 2)], // 2 militares, 1 vaga/dia -> gap máximo 2
    }),
  );
  ok(r.novas.length === 4, 'todos os dias foram preenchidos mesmo assim');
  ok(r.intervalosRelaxados.length > 0, 'o relaxamento do intervalo foi reportado como alerta');
}

secao('Ninguém tira dois serviços no mesmo dia');
{
  const r = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      funcoes: [fn(10, 'Sentinela', { ordem: 1 }), fn(11, 'Plantão', { ordem: 2 })],
      vagas: [
        { funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
        { funcaoId: 11, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
      ],
      militares: [sd(1, 1), sd(2, 2)],
      intervaloMinimo: 0,
    }),
  );
  const ids = r.novas.map((n) => n.militarId);
  ok(new Set(ids).size === ids.length && ids.length === 2, 'duas funções, dois militares distintos');
}


// ------------------------------------------------- motorista / plantão / sentinela
secao('Requisito 27/28 — habilitação e antiguidade definem a função, folga define quem entra');
{
  // 1 motorista + 1 plantão + 2 sentinelas por dia; 8 Sd, 3 habilitados.
  const funcoes = [
    fn(1, 'Motorista de Dia', { ordem: 1, exigeHabilitacao: true, preferenciaAntiguidade: 'ANTIGO' }),
    fn(2, 'Plantão', { ordem: 2, preferenciaAntiguidade: 'ANTIGO' }),
    fn(3, 'Sentinela', { ordem: 3, preferenciaAntiguidade: 'MODERNO' }),
  ];
  const vagas = [
    { funcaoId: 1, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
    { funcaoId: 2, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
    { funcaoId: 3, postoIds: [3], qtdPreta: 2, qtdVermelha: 2, qtdCorrida: 0 },
  ];
  // Habilitados: SD1 (antig. 1, o mais antigo), SD4 (antig. 4), SD7 (antig. 7).
  const militares = Array.from({ length: 8 }, (_, i) =>
    sd(i + 1, i + 1, { habilitadoMotorista: [1, 4, 7].includes(i + 1) }),
  );
  const r = planejar(base({ inicio: '2026-01-05', fim: '2026-01-25', militares, funcoes, vagas }));

  const motoristas = r.novas.filter((n) => n.funcaoId === 1);
  ok(
    motoristas.every((n) => [1, 4, 7].includes(n.militarId)),
    'só militares habilitados foram escalados como motorista',
  );
  ok(r.vagasEmAberto.length === 0, 'nenhuma vaga ficou em aberto');

  // Em cada dia, o motorista é o mais antigo entre os habilitados que estão de serviço.
  let coerente = true;
  for (const dia of new Set(r.novas.map((n) => n.data))) {
    const doDia = r.novas.filter((n) => n.data === dia);
    const mot = doDia.find((n) => n.funcaoId === 1);
    if (!mot) continue;
    const habilitadosDeServico = doDia
      .map((n) => militares.find((m) => m.id === n.militarId)!)
      .filter((m) => m.habilitadoMotorista);
    const maisAntigo = habilitadosDeServico.sort(
      (a, b) => a.ordemAntiguidade - b.ordemAntiguidade,
    )[0];
    if (maisAntigo.id !== mot.militarId) coerente = false;
  }
  ok(coerente, 'o motorista do dia é sempre o mais antigo dos habilitados que estão de serviço');

  // A cadeira de motorista roda entre os habilitados: nos dias em que o mais
  // antigo está de folga, outro habilitado dirige. Sem isso, um único militar
  // pegaria o volante a cada intervalo mínimo.
  const quemDirigiu = new Set(motoristas.map((n) => n.militarId));
  ok(
    quemDirigiu.size >= 2,
    `a escala de motorista rodou entre ${quemDirigiu.size} habilitados, não ficou com um só`,
  );
  const porHabilitado = [1, 4, 7].map((id) => motoristas.filter((n) => n.militarId === id).length);
  ok(
    Math.max(...porHabilitado) - Math.min(...porHabilitado) <= 11,
    `distribuição do volante entre os habilitados: ${JSON.stringify(porHabilitado)}`,
  );

  // A folga é que decide a entrada: ninguém tira muito mais serviço que os outros.
  const contagem = militares.map((m) => r.novas.filter((n) => n.militarId === m.id).length);
  ok(
    Math.max(...contagem) - Math.min(...contagem) <= 2,
    `a carga ficou equilibrada pela folga (min ${Math.min(...contagem)}, max ${Math.max(...contagem)})`,
  );

  // Sentinela prefere os modernos: na média, antiguidade da sentinela > do plantão.
  const media = (fid: number) => {
    const l = r.novas
      .filter((n) => n.funcaoId === fid)
      .map((n) => militares.find((m) => m.id === n.militarId)!.ordemAntiguidade);
    return l.reduce((a, b) => a + b, 0) / l.length;
  };
  ok(media(3) > media(2), `sentinela ficou com os mais modernos (${media(3).toFixed(1)} > ${media(2).toFixed(1)})`);
}

secao('Requisito 27 — só o mais antigo habilitado vira motorista quando há um só posto');
{
  const funcoes = [
    fn(1, 'Motorista de Dia', { ordem: 1, exigeHabilitacao: true, preferenciaAntiguidade: 'ANTIGO' }),
  ];
  const vagas = [{ funcaoId: 1, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }];
  // Três habilitados, todos com a mesma folga: entra o mais antigo (SD2, antig. 2).
  const militares = [
    sd(1, 5, { habilitadoMotorista: true, dataZeroPreta: '2026-01-01' }),
    sd(2, 2, { habilitadoMotorista: true, dataZeroPreta: '2026-01-01' }),
    sd(3, 9, { habilitadoMotorista: true, dataZeroPreta: '2026-01-01' }),
    sd(4, 1, { habilitadoMotorista: false, dataZeroPreta: '2025-01-01' }), // mais antigo, sem CNH
  ];
  const r = planejar(
    base({ inicio: '2026-01-05', fim: '2026-01-05', militares, funcoes, vagas }),
  );
  ok(r.novas.length === 1, 'uma vaga de motorista preenchida');
  ok(
    r.novas[0].militarId === 2,
    'entre habilitados de folga igual, o mais antigo dirige; o Sd sem CNH não concorre mesmo sendo o mais antigo',
  );
}

secao('Nova regra — selecionar a que serviços cada militar concorre');
{
  const funcoes = [
    fn(1, 'Motorista de Dia', { ordem: 1, exigeHabilitacao: true, preferenciaAntiguidade: 'ANTIGO' }),
    fn(3, 'Sentinela', { ordem: 3, preferenciaAntiguidade: 'MODERNO' }),
  ];
  const vagas = [
    { funcaoId: 1, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
    { funcaoId: 3, postoIds: [3], qtdPreta: 2, qtdVermelha: 2, qtdCorrida: 0 },
  ];
  // SD1 é habilitado e está travado SÓ para motorista (bloqueado na sentinela).
  const militares = [
    sd(1, 1, { habilitadoMotorista: true, funcoesBloqueadas: [3] }),
    sd(2, 2, { habilitadoMotorista: true }),
    sd(3, 3),
    sd(4, 4),
    sd(5, 5),
    sd(6, 6),
  ];
  const r = planejar(base({ inicio: '2026-01-05', fim: '2026-01-20', militares, funcoes, vagas }));
  ok(
    r.novas.filter((n) => n.militarId === 1).every((n) => n.funcaoId === 1),
    'o militar reservado para motorista nunca apareceu na sentinela',
  );
  ok(
    r.novas.some((n) => n.militarId === 1),
    'e ainda assim ele continuou sendo escalado como motorista',
  );
  ok(r.vagasEmAberto.length === 0, 'as sentinelas foram preenchidas pelos demais');
}


secao('Troca de serviço — quem aparece na tabela x de quem é a folga');
{
  // SD3 cobre o serviço do SD1 no dia 05: na tabela aparece SD3, mas a folga
  // zerada é a do SD1 e é o SD1 quem fica barrado pelo intervalo.
  const troca: ServicoInfo = {
    data: '2026-01-05',
    funcaoId: 10,
    militarId: 3, // quem aparece
    militarFolgaId: 1, // de quem é a folga
    postoId: 3,
    tipoEscala: 'PRETA',
    zeraFolga: true,
  };
  const r = planejar(
    base({
      inicio: '2026-01-06',
      fim: '2026-01-06',
      militares: [
        sd(1, 1, { dataZeroPreta: '2025-01-01' }), // seria o mais folgado de todos
        sd(2, 2, { dataZeroPreta: '2025-12-31' }),
        sd(3, 3, { dataZeroPreta: '2025-12-30' }), // o mais folgado entre 2 e 3
      ],
      historico: [troca],
    }),
  );
  ok(
    r.novas[0]?.militarId !== 1,
    'o titular SD1 teve a folga zerada pela troca e não foi o mais folgado no dia seguinte',
  );
  ok(
    r.novas[0]?.militarId === 3,
    'o SD3, que de fato tirou o serviço, manteve a folga e o intervalo intactos e entrou normalmente',
  );

  // A troca de sexta/sábado que o brigada descreveu: cada um mantém a sua folga.
  const sexta: ServicoInfo = { data: '2026-01-09', funcaoId: 10, militarId: 2, militarFolgaId: 1, postoId: 3, tipoEscala: 'PRETA', zeraFolga: true };
  const sabado: ServicoInfo = { data: '2026-01-10', funcaoId: 10, militarId: 1, militarFolgaId: 2, postoId: 3, tipoEscala: 'VERMELHA', zeraFolga: true };
  const r2 = planejar(
    base({
      inicio: '2026-01-11',
      fim: '2026-01-11', // domingo, escala vermelha
      militares: [
        sd(1, 1, { dataZeroPreta: '2025-01-01', dataZeroVermelha: '2025-01-01' }),
        sd(2, 2, { dataZeroPreta: '2025-01-01', dataZeroVermelha: '2025-01-01' }),
        sd(3, 3, { dataZeroPreta: '2025-06-01', dataZeroVermelha: '2025-06-01' }),
      ],
      historico: [sexta, sabado],
    }),
  );
  // SD2 é o titular do sábado (vermelha) -> folga vermelha zerada e barrado.
  // SD1 é titular da sexta (preta) -> folga vermelha intacta, mas barrado pelo
  // intervalo (titular na sexta, só volta na segunda). Sobra o SD3.
  ok(r2.novas[0]?.militarId === 3, 'no domingo entrou quem não estava envolvido na troca');
  ok(
    r2.vagasEmAberto.length === 0,
    'a vaga do domingo foi preenchida normalmente apesar da troca',
  );
}


secao('Intervalo próprio de uma função (não afeta as outras)');
{
  // Sentinela segue o geral (2 dias livres); o Plantão à 2ª Subunidade roda com 1.
  const funcoes = [
    fn(1, 'Plantão à 2ª Subunidade', { ordem: 1, intervaloMinimo: 1 }),
    fn(2, 'Sentinela', { ordem: 2 }),
  ];
  const vagas = [
    { funcaoId: 1, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
    { funcaoId: 2, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
  ];
  // Só 3 soldados para 2 vagas por dia: sem o intervalo próprio, faltaria gente.
  const militares = [
    sd(1, 1, { dataZeroPreta: '2025-12-20', dataZeroVermelha: '2025-12-20' }),
    sd(2, 2, { dataZeroPreta: '2025-12-21', dataZeroVermelha: '2025-12-21' }),
    sd(3, 3, { dataZeroPreta: '2025-12-22', dataZeroVermelha: '2025-12-22' }),
  ];
  const r = planejar(base({ inicio: '2026-01-05', fim: '2026-01-18', militares, funcoes, vagas }));

  const gapsDe = (funcaoId: number) => {
    const gaps: number[] = [];
    for (const m of militares) {
      const datas = r.novas
        .filter((n) => n.militarId === m.id && n.funcaoId === funcaoId)
        .map((n) => n.data)
        .sort();
      for (let i = 1; i < datas.length; i++) gaps.push(diffDays(datas[i - 1], datas[i]));
    }
    return gaps;
  };
  // O que importa: o plantão aceitou 2 dias de distância (1 dia livre) sem alerta
  // e a sentinela não foi afrouxada junto.
  const relaxPlantao = r.intervalosRelaxados.filter((a) => a.funcaoId === 1).length;
  const relaxSentinela = r.intervalosRelaxados.filter((a) => a.funcaoId === 2).length;
  ok(relaxPlantao === 0, 'o plantão rodou dentro do intervalo próprio dele, sem alerta');
  ok(
    relaxSentinela > 0,
    'a sentinela continuou exigindo 2 dias livres e avisou quando faltou efetivo',
  );
  ok(r.novas.length > 0, 'a escala foi preenchida');

  // Sem o intervalo próprio, o plantão também seria relaxado.
  const semProprio = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-18',
      militares,
      funcoes: [fn(1, 'Plantão à 2ª Subunidade', { ordem: 1 }), fn(2, 'Sentinela', { ordem: 2 })],
      vagas,
    }),
  );
  ok(
    semProprio.intervalosRelaxados.filter((a) => a.funcaoId === 1).length > 0,
    'a mesma função sem intervalo próprio teria sido afrouxada com alerta',
  );
}

secao('Vaga preenchida com texto livre ("A Cargo da 3ª Cia")');
{
  // O brigada pôs um texto na vaga de sentinela do dia 05.
  const comTexto: ServicoInfo = {
    data: '2026-01-05',
    funcaoId: 10,
    militarId: null, // sem militar nomeado
    postoId: 3,
    tipoEscala: 'PRETA',
    zeraFolga: false,
  };
  const r = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
      militares: [sd(1, 1, { dataZeroPreta: '2025-01-01' }), sd(2, 2)],
      preservadas: [comTexto],
    }),
  );
  ok(r.novas.length === 0, 'a vaga já estava ocupada pelo texto: ninguém mais foi escalado nela');
  ok(r.vagasEmAberto.length === 0, 'e ela não é contada como vaga em aberto');

  // E o texto não zera a folga de ninguém: no dia seguinte todos seguem intactos.
  const depois = planejar(
    base({
      inicio: '2026-01-06',
      fim: '2026-01-06',
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
      militares: [sd(1, 1, { dataZeroPreta: '2025-01-01' }), sd(2, 2, { dataZeroPreta: '2025-06-01' })],
      historico: [comTexto],
    }),
  );
  ok(
    depois.novas[0]?.militarId === 1,
    'o militar mais folgado entrou normalmente no dia seguinte, sem ser afetado pelo texto',
  );
}


secao('Função fora do sistema de folga (Anotador)');
{
  const anotador = fn(20, 'Anotador', { ordem: 2, contaFolga: false });
  const sentinela = fn(10, 'Sentinela', { ordem: 1 });
  const vagas = [
    { funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
    { funcaoId: 20, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
  ];
  const militares = [
    sd(1, 1, { dataZeroPreta: '2025-12-20', dataZeroVermelha: '2025-12-20' }),
    sd(2, 2, { dataZeroPreta: '2025-12-21', dataZeroVermelha: '2025-12-21' }),
    sd(3, 3, { dataZeroPreta: '2025-12-22', dataZeroVermelha: '2025-12-22' }),
    sd(4, 4, { dataZeroPreta: '2025-12-23', dataZeroVermelha: '2025-12-23' }),
  ];

  const r = planejar(
    base({ inicio: '2026-01-05', fim: '2026-01-12', militares, funcoes: [sentinela, anotador], vagas }),
  );
  ok(
    r.novas.every((n) => n.funcaoId !== 20),
    'o Anotador não é preenchido pela geração automática',
  );
  ok(r.novas.some((n) => n.funcaoId === 10), 'as demais funções continuam sendo geradas');
  ok(
    !r.vagasEmAberto.some((a) => a.funcaoId === 20),
    'e a vaga do Anotador não vira alerta de vaga em aberto',
  );

  // Lançado à mão, ele ocupa o militar no dia mas não mexe na folga dele.
  const lancado: ServicoInfo = {
    data: '2026-01-05',
    funcaoId: 20,
    militarId: 1,
    postoId: 3,
    tipoEscala: 'PRETA',
    zeraFolga: false,
    contaFolga: false,
  };
  const r2 = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      militares,
      funcoes: [sentinela, anotador],
      vagas,
      preservadas: [lancado],
    }),
  );
  ok(
    !r2.novas.some((n) => n.militarId === 1),
    'quem está de Anotador no dia não é pego para outro serviço no mesmo dia',
  );
  ok(r2.novas.length === 1, 'a sentinela do dia foi preenchida por outro militar');

  // No dia seguinte ele segue com a folga intacta e sem bloqueio de intervalo.
  const r3 = planejar(
    base({
      inicio: '2026-01-06',
      fim: '2026-01-06',
      militares: [
        sd(1, 1, { dataZeroPreta: '2025-01-01' }), // o mais folgado de todos
        sd(2, 2, { dataZeroPreta: '2025-12-30' }),
      ],
      funcoes: [sentinela, anotador],
      vagas,
      historico: [lancado],
    }),
  );
  ok(
    r3.novas[0]?.militarId === 1,
    'no dia seguinte ele entrou normalmente: o Anotador não zerou folga nem travou o intervalo',
  );
}


secao('Vaga a cargo de uma companhia');
{
  // Sentinela: 2 a cargo da 2ª Cia e 1 a cargo da 1ª Cia, no mesmo posto.
  const sentinela = fn(10, 'Sentinela', { ordem: 1 });
  const vagas = [
    { funcaoId: 10, postoIds: [3], qtdPreta: 2, qtdVermelha: 2, qtdCorrida: 0, companhia: '2ª Cia' },
    { funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0, companhia: '1ª Cia' },
  ];
  const militares = [
    sd(1, 1, { companhia: '2ª Cia' }),
    sd(2, 2, { companhia: '2ª Cia' }),
    sd(3, 3, { companhia: '2ª Cia' }),
    sd(4, 4, { companhia: '2ª Cia' }),
    sd(5, 5, { companhia: '1ª Cia' }),
    sd(6, 6, { companhia: '1ª Cia' }),
    sd(7, 7, { companhia: '1ª Cia' }),
    sd(8, 8, { companhia: '4ª Cia' }), // não concorre a nenhuma das duas
  ];
  const r = planejar(base({ inicio: '2026-01-05', fim: '2026-01-18', militares, funcoes: [sentinela], vagas }));

  const companhiaDe = (id: number) => militares.find((m) => m.id === id)!.companhia;
  ok(
    r.novas.filter((n) => n.companhia === '2ª Cia').every((n) => companhiaDe(n.militarId) === '2ª Cia'),
    'as vagas da 2ª Cia foram preenchidas só com militares da 2ª Cia',
  );
  ok(
    r.novas.filter((n) => n.companhia === '1ª Cia').every((n) => companhiaDe(n.militarId) === '1ª Cia'),
    'e as da 1ª Cia só com militares da 1ª Cia',
  );
  ok(
    !r.novas.some((n) => n.militarId === 8),
    'o militar de companhia sem vaga não foi escalado em nenhuma das duas',
  );
  const porDia = new Map<string, number>();
  for (const n of r.novas.filter((x) => x.companhia === '2ª Cia')) {
    porDia.set(n.data, (porDia.get(n.data) ?? 0) + 1);
  }
  ok([...porDia.values()].every((n) => n === 2), 'a 2ª Cia entrou com 2 por dia, como configurado');

  // Companhia escrita de outro jeito na planilha ainda casa.
  const r2 = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      funcoes: [sentinela],
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0, companhia: '1ª Cia' }],
      militares: [sd(1, 1, { companhia: '1a CIA' })],
    }),
  );
  ok(r2.novas.length === 1, 'acento e caixa não atrapalham o casamento da companhia');

  // Sem gente da companhia, a vaga fica em aberto e o alerta diz de quem é.
  const r3 = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      funcoes: [sentinela],
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0, companhia: '2ª Cia' }],
      militares: [sd(1, 1, { companhia: '1ª Cia' })],
    }),
  );
  ok(r3.novas.length === 0, 'militar de outra companhia não completa a vaga alheia');
  ok(r3.vagasEmAberto.length === 1, 'a vaga ficou em aberto');
  ok(
    r3.vagasEmAberto[0].companhia === '2ª Cia' && r3.vagasEmAberto[0].motivo.includes('2ª Cia'),
    'e o alerta identifica a companhia responsável',
  );
}

secao('Divisão por companhia não quebra a distribuição por antiguidade');
{
  // Motorista e plantão sem dono; sentinela repartida entre duas companhias.
  const funcoes = [
    fn(1, 'Motorista', { ordem: 1, exigeHabilitacao: true, preferenciaAntiguidade: 'ANTIGO' }),
    fn(2, 'Sentinela', { ordem: 2, preferenciaAntiguidade: 'MODERNO' }),
  ];
  const vagas = [
    { funcaoId: 1, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
    { funcaoId: 2, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0, companhia: '2ª Cia' },
    { funcaoId: 2, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0, companhia: '1ª Cia' },
  ];
  const militares = [
    sd(1, 1, { companhia: '2ª Cia', habilitadoMotorista: true }),
    sd(2, 2, { companhia: '2ª Cia' }),
    sd(3, 3, { companhia: '2ª Cia' }),
    sd(4, 4, { companhia: '1ª Cia', habilitadoMotorista: true }),
    sd(5, 5, { companhia: '1ª Cia' }),
    sd(6, 6, { companhia: '1ª Cia' }),
  ];
  const r = planejar(base({ inicio: '2026-01-05', fim: '2026-01-16', militares, funcoes, vagas }));
  const habilitados = new Set([1, 4]);
  ok(
    r.novas.filter((n) => n.funcaoId === 1).every((n) => habilitados.has(n.militarId)),
    'o motorista continua saindo só entre os habilitados, de qualquer companhia',
  );
  ok(r.vagasEmAberto.length === 0, 'todas as vagas foram preenchidas');
  const sentDaSegunda = r.novas.filter((n) => n.funcaoId === 2 && n.companhia === '2ª Cia');
  ok(
    sentDaSegunda.every((n) => [1, 2, 3].includes(n.militarId)),
    'a sentinela da 2ª Cia ficou com a 2ª Cia mesmo havendo vaga livre na outra',
  );
}


secao('Militar transferido: sai da escala a partir de uma data, sem perder o histórico');
{
  const militares = [
    sd(1, 1, { dataZeroPreta: '2025-01-01', dataSaida: '2026-01-08' }), // sai dia 8
    sd(2, 2, { dataZeroPreta: '2025-06-01' }),
  ];
  const r = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-12',
      militares,
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
      intervaloMinimo: 0,
    }),
  );
  const dias = r.novas.filter((n) => n.militarId === 1).map((n) => n.data);
  ok(dias.length > 0, `o transferido ainda foi escalado antes de sair (${dias.join(', ')})`);
  ok(
    dias.every((d) => d < '2026-01-08'),
    'e não aparece em nenhum dia a partir da data de saída',
  );
  ok(
    r.novas.some((n) => n.data >= '2026-01-08' && n.militarId === 2),
    'a vaga passou para quem ficou',
  );

  // Serviços antigos dele continuam contando para a folga dos outros.
  const r2 = planejar(
    base({
      inicio: '2026-01-10',
      fim: '2026-01-10',
      militares,
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
      historico: [
        { data: '2026-01-06', funcaoId: 10, militarId: 1, postoId: 3, tipoEscala: 'PRETA', zeraFolga: true },
      ],
    }),
  );
  ok(r2.novas[0]?.militarId === 2, 'depois da saída, só quem ficou é escalado');
  ok(r2.vagasEmAberto.length === 0, 'sem vaga em aberto por causa da saída');
}


secao('Vaga com mais de um posto: a quantidade é da função, não do posto');
{
  // Sentinela é sempre 9; quem tira pode ser Sd EV, Sd EP ou os dois.
  const POSTO_EP = 3;
  const POSTO_EV = 4;
  const postos = [
    { id: POSTO_EP, ordem: 14, abreviacao: 'Sd EP' },
    { id: POSTO_EV, ordem: 15, abreviacao: 'Sd EV' },
  ];
  const ep = (id: number, ordem: number) => ({ ...sd(id, ordem), postoId: POSTO_EP });
  const ev = (id: number, ordem: number) => ({ ...sd(id, ordem), postoId: POSTO_EV });
  const efetivo = [
    ...Array.from({ length: 6 }, (_, i) => ep(100 + i, i + 1)),
    ...Array.from({ length: 6 }, (_, i) => ev(200 + i, i + 1)),
  ];

  // Só Sd EV concorrendo: as 3 vagas saem todas do EV.
  const soEV = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      postos,
      militares: efetivo,
      vagas: [{ funcaoId: 10, postoIds: [POSTO_EV], qtdPreta: 3, qtdVermelha: 3, qtdCorrida: 0 }],
    }),
  );
  ok(soEV.novas.length === 3, 'as 3 vagas foram preenchidas');
  ok(
    soEV.novas.every((n) => n.militarId >= 200),
    'com a lista só no Sd EV, nenhum Sd EP foi escalado',
  );

  // Trocando a lista para Sd EP, a mesma função passa a sair do EP, sem mexer
  // na quantidade — é a troca de época do ano.
  const soEP = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      postos,
      militares: efetivo,
      vagas: [{ funcaoId: 10, postoIds: [POSTO_EP], qtdPreta: 3, qtdVermelha: 3, qtdCorrida: 0 }],
    }),
  );
  ok(
    soEP.novas.length === 3 && soEP.novas.every((n) => n.militarId < 200),
    'marcando só o Sd EP, a mesma vaga passa a sair dele',
  );

  // Os dois marcados: o sistema escolhe pela folga, misturando se for o caso.
  const misto = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      postos,
      militares: [
        ...Array.from({ length: 2 }, (_, i) => ({ ...ep(100 + i, i + 1), dataZeroPreta: '2025-01-01' })),
        ...Array.from({ length: 2 }, (_, i) => ({ ...ev(200 + i, i + 1), dataZeroPreta: '2026-01-01' })),
      ],
      vagas: [{ funcaoId: 10, postoIds: [POSTO_EP, POSTO_EV], qtdPreta: 3, qtdVermelha: 3, qtdCorrida: 0 }],
    }),
  );
  ok(misto.novas.length === 3, 'com os dois postos marcados, as 3 vagas saem do conjunto');
  ok(
    misto.novas.filter((n) => n.militarId < 200).length === 2,
    'os dois Sd EP, que estavam mais folgados, entraram primeiro',
  );
  ok(
    misto.novas.some((n) => n.militarId >= 200),
    'e o Sd EV completou a vaga restante',
  );

  // A escalação guarda o posto de quem entrou, não o da vaga.
  const porPosto = new Set(misto.novas.map((n) => n.postoId));
  ok(porPosto.has(POSTO_EP) && porPosto.has(POSTO_EV),
    'cada lançamento guarda o posto do militar que o preencheu');

  // Sem posto marcado, a vaga não escala ninguém e não vira alerta falso.
  const semPosto = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      postos,
      militares: efetivo,
      vagas: [{ funcaoId: 10, postoIds: [], qtdPreta: 3, qtdVermelha: 3, qtdCorrida: 0 }],
    }),
  );
  ok(semPosto.novas.length === 0, 'vaga sem posto elegível não escala ninguém');
}

secao('Antiguidade comparada entre postos diferentes');
{
  const POSTO_EP = 3;
  const POSTO_EV = 4;
  const postos = [
    { id: POSTO_EP, ordem: 14, abreviacao: 'Sd EP' },
    { id: POSTO_EV, ordem: 15, abreviacao: 'Sd EV' },
  ];
  // Todos empatados em folga: quem decide é a hierarquia do posto e depois a
  // antiguidade dentro dele.
  //
  // Os números de `ordemAntiguidade` estão de propósito ao contrário da
  // hierarquia: o Sd EP é o 5º da fila do posto dele e o Sd EV é o 1º da fila
  // do dele. Comparar esses números crus — que é o que o planejador fazia —
  // daria o Sd EV como "mais antigo", e ele é de posto mais baixo. A numeração
  // vale **dentro** do posto; entre postos, manda a hierarquia.
  const militares = [
    { ...sd(1, 5, { dataZeroPreta: '2026-01-01' }), postoId: POSTO_EP },
    { ...sd(2, 1, { dataZeroPreta: '2026-01-01' }), postoId: POSTO_EV },
  ];
  const antigo = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      postos,
      militares,
      funcoes: [fn(10, 'Plantão', { preferenciaAntiguidade: 'ANTIGO' })],
      vagas: [{ funcaoId: 10, postoIds: [POSTO_EP, POSTO_EV], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
    }),
  );
  ok(antigo.novas[0]?.militarId === 1, 'preferindo os antigos, o Sd EP (posto mais alto) entra');

  const moderno = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      postos,
      militares,
      funcoes: [fn(10, 'Sentinela', { preferenciaAntiguidade: 'MODERNO' })],
      vagas: [{ funcaoId: 10, postoIds: [POSTO_EP, POSTO_EV], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
    }),
  );
  ok(moderno.novas[0]?.militarId === 2, 'preferindo os modernos, o Sd EV entra');

  // Duas funções disputando as MESMAS pessoas: é aqui que a redistribuição por
  // preferência decide, e é aqui que comparar `ordemAntiguidade` cru entregava
  // o serviço de antigo ao militar de posto mais baixo.
  const duasFuncoes = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-05',
      postos,
      militares,
      funcoes: [
        fn(10, 'Plantão ao Comando', { ordem: 1, preferenciaAntiguidade: 'ANTIGO' }),
        fn(11, 'Sentinela', { ordem: 2, preferenciaAntiguidade: 'MODERNO' }),
      ],
      vagas: [
        { funcaoId: 10, postoIds: [POSTO_EP, POSTO_EV], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
        { funcaoId: 11, postoIds: [POSTO_EP, POSTO_EV], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
      ],
    }),
  );
  const noPlantao = duasFuncoes.novas.find((n) => n.funcaoId === 10)?.militarId;
  const naSentinela = duasFuncoes.novas.find((n) => n.funcaoId === 11)?.militarId;
  ok(noPlantao === 1, 'na divisão entre funções, o serviço de antigo fica com o Sd EP');
  ok(naSentinela === 2, 'e a sentinela, com o Sd EV, apesar de ele ser o 1º da fila do posto dele');
}

secao('Serviço externo: só ocorre nos dias marcados');
{
  const militares = [sd(1, 1), sd(2, 2), sd(3, 3)];
  const vagas = [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }];

  // Sem marcar nada, a função é de todo dia — o comportamento de sempre.
  const todoDia = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-09',
      militares,
      funcoes: [fn(10, 'Sup Dia Gu')],
      vagas,
    }),
  );
  ok(todoDia.novas.length === 5, 'função sem dias marcados ocorre nos 5 dias');

  // Marcando dois dias, só esses dois são preenchidos.
  const marcados = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-09',
      militares,
      funcoes: [fn(10, 'Sup Dia Gu', { diasMarcados: ['2026-01-06', '2026-01-08'] })],
      vagas,
    }),
  );
  const datas = marcados.novas.map((e) => e.data).sort();
  ok(marcados.novas.length === 2, 'com dois dias marcados, só dois serviços são gerados');
  ok(datas.join(',') === '2026-01-06,2026-01-08', `e são exatamente os marcados: ${datas.join(', ')}`);

  // Dia marcado fora do período pedido não inventa serviço nenhum.
  const fora = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-06',
      militares,
      funcoes: [fn(10, 'Sup Dia Gu', { diasMarcados: ['2026-01-20'] })],
      vagas,
    }),
  );
  ok(fora.novas.length === 0, 'dia marcado fora do período não gera nada');

  // Lista vazia é o jeito de desligar o serviço sem apagar a configuração.
  const nenhum = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-09',
      militares,
      funcoes: [fn(10, 'Sup Dia Gu', { diasMarcados: [] })],
      vagas,
    }),
  );
  ok(nenhum.novas.length === 0, 'lista de dias vazia não escala ninguém');

  // A folga de quem tirou o serviço externo continua contando normalmente.
  const comFolga = planejar(
    base({
      inicio: '2026-01-05',
      fim: '2026-01-09',
      militares,
      funcoes: [
        fn(10, 'Sup Dia Gu', { diasMarcados: ['2026-01-05'] }),
        fn(20, 'Sentinela'),
      ],
      vagas: [
        { funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
        { funcaoId: 20, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
      ],
    }),
  );
  const externo = comFolga.novas.find((e) => e.data === '2026-01-05' && e.funcaoId === 10);
  const depois = comFolga.novas.filter((e) => e.funcaoId === 20).map((e) => e.militarId);
  ok(!!externo, 'o serviço externo do dia marcado foi preenchido');
  ok(depois[0] !== externo!.militarId,
    'e quem o tirou não emenda a sentinela do dia seguinte — a folga conta igual');
}

secao('Aguardar apresentação: volta à escala um dia depois de se apresentar');
{
  // O exemplo do brigada: 4 dias de folga de terça a sexta. Sábado e domingo
  // não têm expediente, então ele se apresenta na segunda e só pode tirar
  // serviço a partir de terça.
  //  2026-03-03 ter · 04 qua · 05 qui · 06 sex · 07 sáb · 08 dom · 09 seg · 10 ter
  const militares = [sd(1, 1, { nomeGuerra: 'VOLTANDO' }), sd(2, 2, { nomeGuerra: 'OUTRO' })];
  const vagas = [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }];
  const janela = { inicio: '2026-03-03', fim: '2026-03-11' };

  const comApresentacao = planejar(
    base({
      ...janela, militares, vagas, funcoes: [fn(10, 'Plantão')],
      dispensas: [{
        militarId: 1, dataInicio: '2026-03-03', dataFim: '2026-03-06',
        aguardaApresentacao: true,
      }],
    }),
  );
  const dele = comApresentacao.novas.filter((e) => e.militarId === 1).map((e) => e.data).sort();
  ok(dele.length > 0, 'ele volta a ser escalado em algum dia');
  ok(dele[0] === '2026-03-10',
    `o primeiro serviço dele é 10/03, a terça seguinte à apresentação (foi ${dele[0]})`);
  ok(!dele.includes('2026-03-07') && !dele.includes('2026-03-08'),
    'não entra no fim de semana entre o fim da folga e a apresentação');
  ok(!dele.includes('2026-03-09'),
    'nem na segunda, que é o dia em que se apresenta');

  // Sem a marcação, ele volta no dia seguinte ao fim — inclusive no sábado.
  const sem = planejar(
    base({
      ...janela, militares, vagas, funcoes: [fn(10, 'Plantão')],
      dispensas: [{ militarId: 1, dataInicio: '2026-03-03', dataFim: '2026-03-06' }],
    }),
  );
  const semDatas = sem.novas.filter((e) => e.militarId === 1).map((e) => e.data).sort();
  ok(semDatas[0] === '2026-03-07',
    `sem aguardar apresentação, volta já no sábado 07/03 (foi ${semDatas[0]})`);

  // Feriado no caminho empurra a apresentação para o próximo dia de expediente.
  // 2026-03-09 (segunda) virada para vermelha: apresenta na terça, serve na quarta.
  const comFeriado = planejar(
    base({
      ...janela, militares, vagas, funcoes: [fn(10, 'Plantão')],
      diasTipo: { '2026-03-09': 'VERMELHA' },
      dispensas: [{
        militarId: 1, dataInicio: '2026-03-03', dataFim: '2026-03-06',
        aguardaApresentacao: true,
      }],
    }),
  );
  const comFer = comFeriado.novas.filter((e) => e.militarId === 1).map((e) => e.data).sort();
  ok(comFer[0] === '2026-03-11',
    `com a segunda sem expediente, o primeiro serviço vai para 11/03 (foi ${comFer[0]})`);

  // A função pura, conferida direto.
  ok(fimDaIndisponibilidade({ dataFim: '2026-03-06', aguardaApresentacao: true }, {}) === '2026-03-09',
    'fimDaIndisponibilidade: sexta + apresentação = segunda');
  ok(fimDaIndisponibilidade({ dataFim: '2026-03-06' }, {}) === '2026-03-06',
    'sem apresentação, o fim é o próprio último dia');
  ok(fimDaIndisponibilidade({ dataFim: '2026-03-02', aguardaApresentacao: true }, {}) === '2026-03-03',
    'terminando numa segunda, apresenta na terça');
}

secao('Períodos que ligam e desligam um serviço');
{
  const militares = [sd(1, 1), sd(2, 2), sd(3, 3)];
  const vagas = [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }];
  const janela = { inicio: '2026-03-02', fim: '2026-03-15' };

  // SUSPENSO: o serviço existe, mas não acontece no período.
  const suspenso = planejar(
    base({
      ...janela, militares, vagas,
      funcoes: [fn(10, 'Plantão', {
        periodos: [{ tipo: 'SUSPENSO', dataInicio: '2026-03-05', dataFim: '2026-03-09' }],
      })],
    }),
  );
  const datas = new Set(suspenso.novas.map((e) => e.data));
  ok(suspenso.novas.length === 14 - 5, `${suspenso.novas.length} dias escalados de 14`);
  ok(!datas.has('2026-03-05') && !datas.has('2026-03-09'), 'nada dentro da suspensão');
  ok(datas.has('2026-03-04') && datas.has('2026-03-10'), 'e os dias de fora seguem normais');
  ok(suspenso.vagasEmAberto.length === 0, 'dia suspenso não é cobrado como vaga em aberto');

  // SOMENTE: o serviço só existe dentro do período — o caso do Aux Cb Gd em curso.
  const somente = planejar(
    base({
      ...janela, militares, vagas,
      funcoes: [fn(10, 'Aux Cb Gd', {
        periodos: [{ tipo: 'SOMENTE', dataInicio: '2026-03-09', dataFim: '2026-03-11' }],
      })],
    }),
  );
  const soDatas = [...new Set(somente.novas.map((e) => e.data))].sort();
  ok(soDatas.join(',') === '2026-03-09,2026-03-10,2026-03-11',
    `só os três dias do período: ${soDatas.join(', ')}`);

  // Vários períodos SOMENTE: dois cursos no mesmo mês.
  const doisCursos = planejar(
    base({
      ...janela, militares, vagas,
      funcoes: [fn(10, 'Aux Cb Gd', {
        periodos: [
          { tipo: 'SOMENTE', dataInicio: '2026-03-03', dataFim: '2026-03-04' },
          { tipo: 'SOMENTE', dataInicio: '2026-03-12', dataFim: '2026-03-13' },
        ],
      })],
    }),
  );
  ok(doisCursos.novas.length === 4, 'dois períodos SOMENTE somam os dias dos dois');

  // Suspensão ganha de SOMENTE quando as duas alcançam o mesmo dia.
  const conflito = planejar(
    base({
      ...janela, militares, vagas,
      funcoes: [fn(10, 'Aux Cb Gd', {
        periodos: [
          { tipo: 'SOMENTE', dataInicio: '2026-03-09', dataFim: '2026-03-12' },
          { tipo: 'SUSPENSO', dataInicio: '2026-03-10', dataFim: '2026-03-11' },
        ],
      })],
    }),
  );
  const cDatas = [...new Set(conflito.novas.map((e) => e.data))].sort();
  ok(cDatas.join(',') === '2026-03-09,2026-03-12',
    `a suspensão recorta o período: ${cDatas.join(', ')}`);

  // Dias marcados e período SOMENTE somam, para o serviço eventual.
  const misto = planejar(
    base({
      ...janela, militares, vagas,
      funcoes: [fn(10, 'Sup Dia', {
        diasMarcados: ['2026-03-02'],
        periodos: [{ tipo: 'SOMENTE', dataInicio: '2026-03-14', dataFim: '2026-03-15' }],
      })],
    }),
  );
  const mDatas = [...new Set(misto.novas.map((e) => e.data))].sort();
  ok(mDatas.join(',') === '2026-03-02,2026-03-14,2026-03-15',
    `dia marcado mais período: ${mDatas.join(', ')}`);

  // Sem período nenhum, nada muda: o serviço é de todo dia.
  const semNada = planejar(base({ ...janela, militares, vagas, funcoes: [fn(10, 'Plantão')] }));
  ok(semNada.novas.length === 14, 'função sem período declarado ocorre todo dia');
}

secao('Alterações excepcionais: quem concorre e quando');
{
  const postos = [
    { id: 2, ordem: 1, abreviacao: 'Cb' },
    { id: 3, ordem: 2, abreviacao: 'Sd EP' },
  ];
  const cb = { ...sd(1, 1), postoId: 2, nomeGuerra: 'CABO' };
  const vagas = [{ funcaoId: 10, postoIds: [2], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }];

  // --- PERMITE por posto: falta cabo no Natal e os soldados passam a tirar.
  const natal = planejar(
    base({
      inicio: '2026-12-21', fim: '2026-12-27', postos, funcoes: [fn(10, 'Cabo de Dia')], vagas,
      militares: [
        sd(2, 1, {
          nomeGuerra: 'SOLDADO1',
          alteracoes: [{ tipo: 'PERMITE', funcaoId: 10,
                         dataInicio: '2026-12-20', dataFim: '2026-12-31' }],
        }),
        sd(3, 2, {
          nomeGuerra: 'SOLDADO2',
          alteracoes: [{ tipo: 'PERMITE', funcaoId: 10,
                         dataInicio: '2026-12-20', dataFim: '2026-12-31' }],
        }),
      ],
    }),
  );
  ok(natal.novas.length === 7, 'sem nenhum cabo, os soldados autorizados cobrem os 7 dias');
  ok(new Set(natal.novas.map((e) => e.militarId)).size === 2,
    'e os dois se alternam, pela folga');
  ok(natal.vagasEmAberto.length === 0, 'nada fica em aberto no período');

  const depoisDoNatal = planejar(
    base({
      inicio: '2027-01-05', fim: '2027-01-07', postos, funcoes: [fn(10, 'Cabo de Dia')], vagas,
      militares: [
        sd(2, 1, {
          nomeGuerra: 'SOLDADO1',
          alteracoes: [{ tipo: 'PERMITE', funcaoId: 10,
                         dataInicio: '2026-12-20', dataFim: '2026-12-31' }],
        }),
      ],
    }),
  );
  ok(depoisDoNatal.novas.length === 0 && depoisDoNatal.vagasEmAberto.length === 3,
    'passado o período, a vaga volta a ser só de cabo e fica em aberto');

  // --- PROIBE por escala: militar que só concorre na preta.
  const soPreta = planejar(
    base({
      inicio: '2026-01-05', fim: '2026-01-11', postos: POSTOS,
      funcoes: [fn(10, 'Plantão')],
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
      militares: [
        sd(1, 1, {
          nomeGuerra: 'SOPRETA',
          alteracoes: [{ tipo: 'PROIBE', escalas: ['VERMELHA'], dataInicio: '2026-01-01' }],
        }),
        sd(2, 2, { nomeGuerra: 'QUALQUER' }),
      ],
    }),
  );
  const vermelhas = soPreta.novas.filter((e) => e.tipoEscala === 'VERMELHA');
  ok(vermelhas.length > 0, 'a semana tem dias de escala vermelha');
  ok(vermelhas.every((e) => e.militarId === 2),
    'quem só concorre na preta não entra em nenhum dia vermelho');
  ok(soPreta.novas.some((e) => e.tipoEscala === 'PRETA' && e.militarId === 1),
    'mas continua entrando na preta');

  // --- PROIBE por dia da semana: curso de segunda a quinta.
  const curso = planejar(
    base({
      inicio: '2026-01-05', fim: '2026-01-11', postos: POSTOS,
      funcoes: [fn(10, 'Plantão')],
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
      militares: [
        sd(1, 1, {
          nomeGuerra: 'EMCURSO',
          alteracoes: [{
            tipo: 'PROIBE', diasSemana: [1, 2, 3, 4],
            dataInicio: '2026-01-01', dataFim: '2026-02-28',
          }],
        }),
        sd(2, 2, { nomeGuerra: 'QUALQUER' }),
      ],
    }),
  );
  const dele = curso.novas.filter((e) => e.militarId === 1).map((e) => diaDaSemana(e.data));
  ok(dele.length > 0, 'quem está em curso ainda entra em algum dia');
  ok(dele.every((d) => ![1, 2, 3, 4].includes(d)),
    `e nunca de segunda a quinta (entrou nos dias ${[...new Set(dele)].join(', ')})`);

  // --- PROIBE de um serviço só, por um período.
  const semSentinela = planejar(
    base({
      inicio: '2026-01-05', fim: '2026-01-07', postos: POSTOS,
      funcoes: [fn(10, 'Sentinela'), fn(20, 'Plantão')],
      vagas: [
        { funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
        { funcaoId: 20, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
      ],
      militares: [
        sd(1, 1, {
          nomeGuerra: 'SEMSENT',
          alteracoes: [{ tipo: 'PROIBE', funcaoId: 10,
                         dataInicio: '2026-01-01', dataFim: '2026-03-01' }],
        }),
        sd(2, 2, { nomeGuerra: 'QUALQUER' }),
      ],
    }),
  );
  ok(!semSentinela.novas.some((e) => e.funcaoId === 10 && e.militarId === 1),
    'proibido na sentinela, não aparece nela');
  ok(semSentinela.novas.some((e) => e.funcaoId === 20 && e.militarId === 1),
    'mas continua no plantão');

  // --- Proibição ganha de permissão quando as duas alcançam o mesmo dia.
  const conflito = planejar(
    base({
      inicio: '2026-12-21', fim: '2026-12-22', postos, funcoes: [fn(10, 'Cabo de Dia')], vagas,
      militares: [
        sd(2, 1, {
          nomeGuerra: 'SOLDADO1',
          alteracoes: [
            { tipo: 'PERMITE', funcaoId: 10, dataInicio: '2026-12-20', dataFim: '2026-12-31' },
            { tipo: 'PROIBE', funcaoId: 10, dataInicio: '2026-12-22', dataFim: '2026-12-22' },
          ],
        }),
      ],
    }),
  );
  const datas = conflito.novas.map((e) => e.data);
  ok(datas.includes('2026-12-21') && !datas.includes('2026-12-22'),
    'a proibição recorta a permissão no dia em que as duas se encontram');

  // --- Bloqueio individual x permissão: a nominal vence, a do posto não.
  const vagaCb = [{ funcaoId: 10, postoIds: [2], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }];
  const comBloqueio = (alteracoes: any[]) =>
    planejar(
      base({
        inicio: '2026-12-21', fim: '2026-12-21', postos,
        funcoes: [fn(10, 'Cabo de Dia')], vagas: vagaCb,
        militares: [sd(2, 1, { nomeGuerra: 'SOLDADO', funcoesBloqueadas: [10], alteracoes })],
      }),
    );

  const soDoPosto = comBloqueio([
    { tipo: 'PERMITE', funcaoId: 10, nominal: false,
      dataInicio: '2026-12-20', dataFim: '2026-12-31' },
  ]);
  ok(soDoPosto.novas.length === 0,
    'liberar o posto inteiro não traz de volta quem foi bloqueado nome por nome');

  const nominal = comBloqueio([
    { tipo: 'PERMITE', funcaoId: 10, nominal: true,
      dataInicio: '2026-12-20', dataFim: '2026-12-31' },
  ]);
  ok(nominal.novas.length === 1 && nominal.novas[0].militarId === 2,
    'liberar pelo nome vence o bloqueio individual');

  // --- Sem alteração nenhuma, o padrão continua: concorre a tudo.
  const padrao = planejar(
    base({
      inicio: '2026-01-05', fim: '2026-01-11', postos: POSTOS,
      funcoes: [fn(10, 'Plantão')],
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
      militares: [sd(1, 1), sd(2, 2)],
    }),
  );
  ok(padrao.novas.length === 7, 'sem alteração, o padrão é concorrer todo dia nas duas escalas');
}

// ------------------------------------------- escala do militar, não do serviço
secao('Escala por militar — corrida ou preta/vermelha, escolha do sargenteante');
{
  // Sexta (preta) e sábado (vermelha), mesma função de preta/vermelha.
  const sexta = '2026-01-09';
  const sabado = '2026-01-10';
  ok(tipoDoDia(sexta, {}) === 'PRETA', `${sexta} é preta (âncora)`);
  ok(tipoDoDia(sabado, {}) === 'VERMELHA', `${sabado} é vermelha (âncora)`);

  const r = planejar(
    base({
      inicio: sexta,
      fim: sabado,
      funcoes: [fn(10, 'Sentinela')],
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
      militares: [
        // Em corrida: todo serviço dele conta numa conta só.
        sd(1, 1, { sistemaEscala: 'CORRIDA', dataZeroCorrida: '2025-12-01' }),
        // Em preta/vermelha, com a vermelha fresquinha e a preta antiga.
        sd(2, 2, {
          sistemaEscala: 'PRETA_VERMELHA',
          dataZeroPreta: '2025-12-01',
          dataZeroVermelha: '2026-01-08',
        }),
      ],
      intervaloMinimo: 0,
    }),
  );
  const naSexta = r.novas.find((n) => n.data === sexta);
  const noSabado = r.novas.find((n) => n.data === sabado);
  ok(!!naSexta && !!noSabado, 'as duas vagas foram preenchidas');
  ok(
    naSexta!.tipoEscala === 'PRETA' ? naSexta!.militarId === 1 || naSexta!.militarId === 2 : false,
    `o serviço de sexta foi gravado na escala de quem entrou (${naSexta!.tipoEscala})`,
  );
  // O de corrida grava CORRIDA mesmo num dia de escala preta.
  const doCorrida = r.novas.find((n) => n.militarId === 1);
  if (doCorrida) {
    ok(
      doCorrida.tipoEscala === 'CORRIDA',
      `o serviço de quem está em corrida zera a conta corrida, não a do dia (${doCorrida.data})`,
    );
  }
  const doPretaVermelha = r.novas.find((n) => n.militarId === 2);
  if (doPretaVermelha) {
    ok(
      doPretaVermelha.tipoEscala === tipoDoDia(doPretaVermelha.data, {}),
      `o serviço de quem está em preta/vermelha zera a conta do dia (${doPretaVermelha.tipoEscala})`,
    );
  }
}
{
  // No sábado, quem tem a vermelha fresca perde para quem está em corrida com
  // folga grande: é a conta de cada um que é olhada, não uma só para os dois.
  const sabado = '2026-01-10';
  const r = planejar(
    base({
      inicio: sabado,
      fim: sabado,
      funcoes: [fn(10, 'Sentinela')],
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
      militares: [
        sd(1, 1, { sistemaEscala: 'CORRIDA', dataZeroCorrida: '2025-12-01' }), // 40 dias
        sd(2, 2, { sistemaEscala: 'PRETA_VERMELHA', dataZeroVermelha: '2026-01-09' }), // 1 dia
      ],
      intervaloMinimo: 0,
    }),
  );
  ok(r.novas.length === 1 && r.novas[0].militarId === 1,
    'entrou o de corrida, com 40 dias, e não o de vermelha com 1');
  ok(r.novas[0].tipoEscala === 'CORRIDA', 'e o serviço foi gravado na conta corrida dele');
}
{
  // Sem escolha, nada muda: segue o sistema da função, como antes.
  const r = planejar(
    base({
      inicio: '2026-01-10',
      fim: '2026-01-10',
      funcoes: [fn(10, 'Plantão', { sistema: 'CORRIDA' })],
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 0, qtdVermelha: 0, qtdCorrida: 1 }],
      militares: [sd(1, 1, { dataZeroCorrida: '2026-01-01' })],
    }),
  );
  ok(r.novas.length === 1 && r.novas[0].tipoEscala === 'CORRIDA',
    'militar sem escala própria segue a função: serviço de função corrida grava CORRIDA');
}

// ------------------------------- cota por dia da semana e exceção por data
secao('Cota por companhia muda de um dia para o outro');
{
  // 2026-01-05 é segunda. A Cia A entra seg/qua, a Cia B ter/qui.
  const ciaA = sd(1, 1, { companhia: '1ª Cia' });
  const ciaB = sd(2, 2, { companhia: '2ª Cia' });
  const entrada = base({
    inicio: '2026-01-05',
    fim: '2026-01-08',
    funcoes: [fn(10, 'Sentinela')],
    vagas: [
      { funcaoId: 10, postoIds: [3], companhia: '1ª Cia', diasSemana: [1, 3], qtd: 1,
        qtdPreta: 0, qtdVermelha: 0, qtdCorrida: 0 },
      { funcaoId: 10, postoIds: [3], companhia: '2ª Cia', diasSemana: [2, 4], qtd: 1,
        qtdPreta: 0, qtdVermelha: 0, qtdCorrida: 0 },
    ],
    militares: [ciaA, ciaB],
    intervaloMinimo: 0,
  });
  const r = planejar(entrada);
  const quem = (data: string) => r.novas.filter((n) => n.data === data).map((n) => n.militarId);
  ok(quem('2026-01-05').join() === '1', 'segunda: entra a 1ª Cia');
  ok(quem('2026-01-06').join() === '2', 'terça: entra a 2ª Cia');
  ok(quem('2026-01-07').join() === '1', 'quarta: a 1ª Cia de novo');
  ok(quem('2026-01-08').join() === '2', 'quinta: a 2ª Cia');
  ok(r.novas.length === 4, 'uma vaga por dia, nunca as duas companhias no mesmo dia');
  ok(
    r.vagasEmAberto.length === 0,
    'e nenhuma vaga em aberto: a linha que não vale no dia não cobra nada',
  );
}
{
  // Sábado não está em nenhuma lista: a linha não vale, e ninguém é escalado.
  const r = planejar(
    base({
      inicio: '2026-01-10',
      fim: '2026-01-10',
      funcoes: [fn(10, 'Sentinela')],
      vagas: [
        { funcaoId: 10, postoIds: [3], companhia: '1ª Cia', diasSemana: [1, 3], qtd: 1,
          qtdPreta: 0, qtdVermelha: 0, qtdCorrida: 0 },
      ],
      militares: [sd(1, 1, { companhia: '1ª Cia' })],
      intervaloMinimo: 0,
    }),
  );
  ok(r.novas.length === 0, 'dia fora dos dias da semana declarados não tem vaga');
  ok(r.vagasEmAberto.length === 0, 'e não entra como vaga em aberto');
}
{
  // Exceção de data vence o padrão semanal, inclusive para zerar.
  const vagas = [
    { funcaoId: 10, postoIds: [3], companhia: '1ª Cia', diasSemana: [1], qtd: 1,
      qtdPreta: 0, qtdVermelha: 0, qtdCorrida: 0 },
  ];
  const militares = [sd(1, 1, { companhia: '1ª Cia' }), sd(2, 2, { companhia: '1ª Cia' })];

  const semExcecao = planejar(
    base({ inicio: '2026-01-05', fim: '2026-01-05', funcoes: [fn(10, 'Sentinela')],
      vagas, militares, intervaloMinimo: 0 }),
  );
  ok(semExcecao.novas.length === 1, 'na segunda, o padrão pede 1');

  const comDois = planejar(
    base({ inicio: '2026-01-05', fim: '2026-01-05', funcoes: [fn(10, 'Sentinela')],
      vagas, militares, intervaloMinimo: 0,
      excecoesVaga: [{ funcaoId: 10, companhia: '1ª Cia', data: '2026-01-05', qtd: 2 }] }),
  );
  ok(comDois.novas.length === 2, 'a exceção do dia sobe a cota para 2');

  const zerada = planejar(
    base({ inicio: '2026-01-05', fim: '2026-01-05', funcoes: [fn(10, 'Sentinela')],
      vagas, militares, intervaloMinimo: 0,
      excecoesVaga: [{ funcaoId: 10, companhia: '1ª Cia', data: '2026-01-05', qtd: 0 }] }),
  );
  ok(zerada.novas.length === 0, 'e a exceção com 0 tira a companhia do dia');
  ok(zerada.vagasEmAberto.length === 0, 'sem cobrar vaga em aberto por isso');

  const outroDia = planejar(
    base({ inicio: '2026-01-05', fim: '2026-01-12', funcoes: [fn(10, 'Sentinela')],
      vagas, militares, intervaloMinimo: 0,
      excecoesVaga: [{ funcaoId: 10, companhia: '1ª Cia', data: '2026-01-05', qtd: 0 }] }),
  );
  ok(
    outroDia.novas.length === 1 && outroDia.novas[0].data === '2026-01-12',
    'a exceção vale só no dia dela: a segunda seguinte segue o padrão',
  );
}
{
  // Sem diasSemana, nada muda: a cota segue o tipo do dia, como antes.
  const r = planejar(
    base({
      inicio: '2026-01-09',
      fim: '2026-01-10',
      funcoes: [fn(10, 'Sentinela')],
      vagas: [{ funcaoId: 10, postoIds: [3], qtdPreta: 1, qtdVermelha: 2, qtdCorrida: 0 }],
      militares: [sd(1, 1), sd(2, 2), sd(3, 3)],
      intervaloMinimo: 0,
    }),
  );
  ok(r.novas.filter((n) => n.data === '2026-01-09').length === 1, 'sexta (preta) pede 1');
  ok(r.novas.filter((n) => n.data === '2026-01-10').length === 2, 'sábado (vermelha) pede 2');
}

console.log(`\n${total - falhas}/${total} verificações passaram`);
if (falhas > 0) process.exit(1);
