/**
 * Teste de integração da API da Escala de Serviço.
 *
 * Sobe contra uma API já rodando e um banco VAZIO (ele cria todo o efetivo do
 * zero). Cada bloco cita o requisito que verifica.
 *
 *   node test/integracao.mjs                      # usa http://127.0.0.1:3000/api
 *   API=http://meu-servidor:8080/api node test/integracao.mjs
 */
import { readFileSync } from 'node:fs';

/** Lê o .env da raiz para a senha do gerente não precisar morar neste arquivo. */
function doEnv(chave) {
  try {
    const texto = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
    const linha = texto.split('\n').find((l) => l.startsWith(`${chave}=`));
    return linha ? linha.slice(chave.length + 1).trim() : undefined;
  } catch {
    return undefined;
  }
}

const BASE = process.env.API ?? 'http://127.0.0.1:3000/api';
const SENHA_ADMIN = process.env.ADMIN_SENHA ?? doEnv('ADMIN_SENHA') ?? 'trocar-no-primeiro-acesso';
const LOGIN_ADMIN = process.env.ADMIN_LOGIN ?? doEnv('ADMIN_LOGIN') ?? 'brigada';

let falhas = 0, total = 0;
const ok = (c, m) => { total++; console.log(c ? `  \x1b[32m✓\x1b[0m ${m}` : `  \x1b[31m✗ FALHOU:\x1b[0m ${m}`); if (!c) falhas++; };
const secao = (t) => console.log(`\n\x1b[1m${t}\x1b[0m`);

/**
 * Apaga as escalações de um militar nos dias dados.
 *
 * Os blocos que verificam a geração precisam disto: lançamento à mão feito mais
 * cedo no teste continua valendo (é essa a regra), e sem limpar antes a
 * verificação acusaria a geração por uma escalação que não é dela. Quais dias
 * batem depende do dia em que o teste roda, então a limpeza é incondicional.
 */
async function limparEscalacoes(militarId, dias) {
  for (const d of dias) {
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    for (const f of dia.funcoes ?? []) {
      for (const e of f.escalados ?? []) {
        if (e.militarId === militarId) await api('DELETE', `/escala/escalacao/${e.id}`);
      }
    }
  }
}

let token = null;
async function api(metodo, caminho, corpo, tok = token) {
  const r = await fetch(BASE + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  let dados = null; try { dados = await r.json(); } catch { /* sem corpo */ }
  return { status: r.status, dados };
}
/**
 * Data local, igual ao que a API usa. Com toISOString() o teste falharia toda
 * noite depois das 21h, quando o UTC já virou o dia e o servidor ainda não.
 */
const hoje = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const diaDaSemanaDe = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
const addDias = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dow = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
const gap = (a, b) => (new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000;

// ══════════════════════════════════════════════════ autenticação (req. 8, 11)
secao('Autenticação e separação de acessos (requisitos 8, 11)');
{
  ok((await api('POST', '/auth/login', { login: LOGIN_ADMIN, senha: 'errada' })).status === 401,
    'senha errada é recusada');
  const bom = await api('POST', '/auth/login', { login: LOGIN_ADMIN, senha: SENHA_ADMIN });
  ok(bom.status === 201 && !!bom.dados.token, 'o brigada recebe token ao entrar');
  token = bom.dados.token;
  ok(bom.dados.usuario.papel === 'ADMIN', 'ele entra com papel ADMIN');
  ok((await api('GET', '/militares', null, null)).status === 401, 'rota de gestão exige token');
  const pub = await api('GET', '/publico/cabecalho', null, null);
  ok(pub.status === 200, 'a tela da tropa não exige login');
  // O título vem dos parâmetros (que nascem da sigla da OM, no .env): o teste
  // confere que a tela da tropa mostra o MESMO, não um texto fixo.
  const tituloConfig = (await api('GET', '/config')).dados.titulo;
  ok(pub.dados.titulo === tituloConfig, `o título é "${pub.dados.titulo}" (requisito 12)`);
}

const postos = (await api('GET', '/postos')).dados;
const posto = (a) => postos.find((p) => p.abreviacao === a);
for (const abrev of ['Cad', 'Al CFST', 'Al CFC']) {
  ok(!!posto(abrev), `posto "${abrev}" existe na hierarquia inicial`);
}

// ══════════════════════════════════════════════════════ importação (req. CSV)
secao('Importação de efetivo por CSV');
const SDS = ['ALVES','BRITO','CARDOSO','DUARTE','ESTEVES','FONSECA','GOMES','HENRIQUE','IZIDORO','JARDIM',
             'KRAUSE','LOPES','MARINHO','NOGUEIRA','ORTIZ','PRADO','QUEIROZ','ROCHA','SIQUEIRA','TOLEDO',
             'URBANO','VIEIRA','XAVIER','ZANON'];
{
  const linhas = [
    'Posto/Graduação;Nome de Guerra;Companhia/Seção',
    ...['ANDRADE','BARROS','CASTRO','DIAS'].map((n) => `Capitão;${n};Cmdo`),
    ...['MOREIRA','TEIXEIRA','NUNES','OLIVEIRA','PINTO'].map((n, i) => `3º Sgt;${n};${(i % 2) + 1}ª Cia`),
    ...['PACHECO','RIBAS','SANTOS','TAVARES','VARGAS'].map((n, i) => `Cb;${n};${(i % 2) + 1}ª Cia`),
    ...SDS.map((n, i) => `Sd EP;${n};${(i % 2) + 1}ª Cia`),
    'General;INEXISTENTE;Cmdo',
    ';SEM NOME DE POSTO;Cmdo',
  ].join('\n');

  const previa = await api('POST', '/militares/importar-csv', { conteudo: linhas, confirmar: false });
  ok(previa.dados.previa === true, 'a prévia não grava nada');
  ok((await api('GET', '/militares')).dados.length === 0, 'o efetivo continua vazio depois da prévia');
  ok(previa.dados.resumo.novos === 38, `38 militares seriam criados (obteve ${previa.dados.resumo.novos})`);
  ok(previa.dados.resumo.recusados === 2, 'as 2 linhas problemáticas foram recusadas');
  ok(previa.dados.linhas.find((l) => l.nomeGuerra === 'INEXISTENTE').erro.includes('não existe'),
    'posto inexistente é recusado com explicação, conforme combinado');

  const efetiva = await api('POST', '/militares/importar-csv', { conteudo: linhas, confirmar: true });
  ok(efetiva.dados.resumo.novos === 38, 'importação efetiva criou o efetivo');
  const depois = (await api('GET', '/militares')).dados;
  ok(depois.length === 38, `efetivo com 38 militares (obteve ${depois.length})`);
  ok(depois.find((m) => m.nomeGuerra === 'MOREIRA').companhia === '1ª Cia', 'a companhia veio da planilha');
  const re = await api('POST', '/militares/importar-csv', { conteudo: linhas, confirmar: true });
  ok(re.dados.resumo.novos === 0 && re.dados.resumo.atualizados === 38, 'reimportar não duplica ninguém');
}

let militares = (await api('GET', '/militares')).dados;
const funcoes = (await api('GET', '/funcoes')).dados;
const funcao = (n) => funcoes.find((f) => f.nome === n);
const mil = (n) => militares.find((m) => m.nomeGuerra === n);
const milId = (id) => militares.find((m) => m.id === id);

// ═══════════════════════════ início da contagem de folga vindo do CSV
secao('Colunas opcionais de início de folga no CSV');
{
  // Usamos Sd EV, que não tem vaga em nenhuma função, para não mexer na escala.
  const csv = [
    'Posto/Graduação;Nome de Guerra;Companhia/Seção;Última Escala Preta;Última Escala Vermelha',
    'Sd EV;WALTER;3ª Cia;10/11/2026;2026-11-02',
    'Sd EV;YAGO;3ª Cia;;',
    'Sd EV;ZORZI;3ª Cia;30/02/2026;',
  ].join('\n');

  const previa = await api('POST', '/militares/importar-csv', { conteudo: csv, confirmar: false });
  ok(previa.dados.resumo.temColunasDeFolga === true, 'as colunas de folga foram reconhecidas');
  ok(previa.dados.resumo.recusados === 1, 'a linha com data inexistente foi recusada');
  const ruim = previa.dados.linhas.find((l) => l.nomeGuerra === 'ZORZI');
  ok(ruim.erro.includes('não é uma data'), `a mensagem explica o problema: ${ruim.erro.slice(0, 48)}…`);
  const bom = previa.dados.linhas.find((l) => l.nomeGuerra === 'WALTER');
  ok(bom.dataZeroPreta === '2026-11-10', 'data no formato brasileiro foi convertida');
  ok(bom.dataZeroVermelha === '2026-11-02', 'data no formato ISO também é aceita');

  await api('POST', '/militares/importar-csv', { conteudo: csv, confirmar: true });
  const efetivo = (await api('GET', '/militares')).dados;
  const walter = efetivo.find((m) => m.nomeGuerra === 'WALTER');
  const yago = efetivo.find((m) => m.nomeGuerra === 'YAGO');
  ok(walter.dataZeroPreta === '2026-11-10', 'o militar foi criado já com a contagem iniciada');
  ok(yago.dataZeroPreta === null, 'célula vazia deixa o militar sem data, como antes');

  // Reimportar com data diferente não sobrescreve o que já existe.
  const csv2 = [
    'Posto/Graduação;Nome de Guerra;Companhia/Seção;Última Escala Preta',
    'Sd EV;WALTER;3ª Cia;01/01/2026',
    'Sd EV;YAGO;3ª Cia;05/11/2026',
  ].join('\n');
  await api('POST', '/militares/importar-csv', { conteudo: csv2, confirmar: true });
  const depois = (await api('GET', '/militares')).dados;
  ok(
    depois.find((m) => m.nomeGuerra === 'WALTER').dataZeroPreta === '2026-11-10',
    'a data já informada no sistema não é sobrescrita pela planilha',
  );
  ok(
    depois.find((m) => m.nomeGuerra === 'YAGO').dataZeroPreta === '2026-11-05',
    'mas uma data em branco é preenchida pela planilha',
  );
}

// ═══════════════════════════ folga inicial definida em lote
secao('Folga inicial de vários militares de uma vez');
{
  const efetivo = (await api('GET', '/militares')).dados;
  const alvos = efetivo.filter((m) => m.companhia === '2ª Cia').slice(0, 5);
  ok(alvos.length === 5, `${alvos.length} militares escolhidos para o lote`);

  const r = await api('PUT', '/militares/folgas-lote', {
    militarIds: alvos.map((m) => m.id),
    aplicarPreta: true,
    dataZeroPreta: '2026-11-01',
    aplicarVermelha: true,
    dataZeroVermelha: '2026-10-25',
  });
  ok(r.status === 200 && r.dados.atualizados === 5, 'o lote foi aplicado aos 5 militares');

  const conferir = (await api('GET', '/militares')).dados;
  const todosOk = alvos.every((a) => {
    const m = conferir.find((x) => x.id === a.id);
    return m.dataZeroPreta === '2026-11-01' && m.dataZeroVermelha === '2026-10-25';
  });
  ok(todosOk, 'as duas datas foram gravadas em todos eles');
  ok(
    conferir.find((m) => m.id === alvos[0].id).dataZeroCorrida === alvos[0].dataZeroCorrida,
    'a escala corrida, que não foi marcada, ficou intocada',
  );

  // Marcar a escala sem informar data limpa o campo.
  const limpa = await api('PUT', '/militares/folgas-lote', {
    militarIds: [alvos[0].id],
    aplicarPreta: true,
    dataZeroPreta: null,
  });
  ok(limpa.status === 200, 'limpar a data é aceito');
  ok(
    (await api('GET', '/militares')).dados.find((m) => m.id === alvos[0].id).dataZeroPreta === null,
    'a data da preta foi apagada e ele volta a contar do zero',
  );

  const nada = await api('PUT', '/militares/folgas-lote', { militarIds: [alvos[0].id] });
  ok(nada.status === 400, 'lote sem nenhuma escala marcada é recusado');
  const inexistente = await api('PUT', '/militares/folgas-lote', {
    militarIds: [999999], aplicarPreta: true, dataZeroPreta: '2026-11-01',
  });
  ok(inexistente.status === 400, 'lote com militar inexistente é recusado');
}

// ═════════════════════════════════════ antiguidade, habilitação e vagas (13, 20, 27)
secao('Antiguidade, habilitação e vagas por posto (requisitos 13, 20, 27)');
const HABILITADOS = ['BRITO', 'ESTEVES', 'LOPES', 'ROCHA'];
{
  const ids = SDS.map((n) => mil(n).id);
  ok((await api('PUT', '/militares/ordem', { postoId: posto('Sd EP').id, ids })).status === 200,
    'a antiguidade dos soldados foi gravada na ordem arrastada');
  ok((await api('PUT', '/militares/ordem', { postoId: posto('Sd EP').id, ids: ids.slice(0, 3) })).status === 400,
    'uma lista de antiguidade incompleta é recusada');

  for (const n of HABILITADOS) {
    const m = mil(n);
    await api('PUT', `/militares/${m.id}`, { nomeGuerra: m.nomeGuerra, postoId: m.postoId, companhia: m.companhia, habilitadoMotorista: true });
  }
  militares = (await api('GET', '/militares')).dados;
  ok(militares.filter((m) => m.habilitadoMotorista).length === 4, '4 soldados marcados como habilitados a dirigir');

  const vagas = [
    ['Oficial de Dia', posto('Cap').id, 1, 1],
    ['Comandante da Guarda', posto('3º Sgt').id, 1, 1],
    ['Cabo da Guarda', posto('Cb').id, 1, 1],
    ['Motorista de Dia', posto('Sd EP').id, 1, 1],
    ['Plantão à 2ª Subunidade', posto('Sd EP').id, 1, 1],
    ['Sentinela', posto('Sd EP').id, 3, 2],   // requisito 13: 3 na preta, 2 na vermelha
  ];
  for (const [nome, postoId, qtdPreta, qtdVermelha] of vagas) {
    const r = await api('PUT', `/funcoes/${funcao(nome).id}/vagas`, { vagas: [{ postoIds: [postoId], qtdPreta, qtdVermelha, qtdCorrida: 0 }] });
    ok(r.status === 200, `vagas de ${nome}: ${qtdPreta} na preta, ${qtdVermelha} na vermelha`);
  }
}

// ═══════════════════════════════════════════ dispensas e calendário (6, 14, 15)
secao('Dispensas e calendário (requisitos 6, 14, 15)');
let quartaFeriado = hoje();
{
  const d1 = await api('POST', '/dispensas', { militarId: mil('ALVES').id, dataInicio: addDias(hoje(), 1), dias: 5, motivo: 'Dispensa médica' });
  ok(d1.dados.dataFim === addDias(hoje(), 5), 'dispensa por nº de dias: 5 dias a partir de amanhã termina no 5º dia');
  const d2 = await api('POST', '/dispensas', { militarId: mil('CASTRO').id, dataInicio: addDias(hoje(), 2), dataFim: addDias(hoje(), 8), motivo: 'Curso' });
  ok(d2.status === 201, 'dispensa por data final aceita');
  ok((await api('POST', '/dispensas', { militarId: mil('DUARTE').id, dataInicio: hoje(), dias: 2, dataFim: addDias(hoje(), 5) })).status === 400,
    'informar dias E data final ao mesmo tempo é recusado');
  ok((await api('POST', '/dispensas', { militarId: mil('DUARTE').id, dataInicio: addDias(hoje(), 5), dataFim: hoje() })).status === 400,
    'data final anterior à inicial é recusada');

  while (dow(quartaFeriado) !== 3) quartaFeriado = addDias(quartaFeriado, 1);
  ok((await api('PUT', `/dias/${quartaFeriado}`, { tipo: 'VERMELHA', descricao: 'Feriado de teste' })).status === 200,
    `a quarta ${quartaFeriado} foi virada para escala vermelha`);
  const cal = (await api('GET', `/dias?inicio=${quartaFeriado}&fim=${quartaFeriado}`)).dados[0];
  ok(cal.tipo === 'VERMELHA' && cal.padrao === 'PRETA' && cal.excecao, 'o calendário mostra a quarta como exceção');

  let sabado = hoje();
  while (dow(sabado) !== 6) sabado = addDias(sabado, 1);
  await api('PUT', `/dias/${sabado}`, { tipo: 'PRETA', descricao: 'Sábado com expediente' });
  const calSab = (await api('GET', `/dias?inicio=${sabado}&fim=${sabado}`)).dados[0];
  ok(calSab.tipo === 'PRETA', 'um sábado também pode virar dia de expediente (requisito 4)');
  await api('DELETE', `/dias/${sabado}`);
  ok((await api('GET', `/dias?inicio=${sabado}&fim=${sabado}`)).dados[0].tipo === 'VERMELHA',
    'removida a exceção, o sábado volta ao padrão vermelho');
}

// ═══════════════════════════════════════════════ geração e publicação (req. 23)
secao('Botão de aplicar atualização (requisito 23)');
let aplicou;
{
  const antes = (await api('GET', '/publico/escala', null, null)).dados;
  ok(antes.semanas.flatMap((s) => s.dias).flatMap((d) => d.funcoes).flatMap((f) => f.militares).length === 0,
    'antes de aplicar, a tropa não vê nada');

  aplicou = await api('POST', '/escala/aplicar');
  ok(aplicou.status === 201, 'aplicar atualização respondeu ok');
  ok(aplicou.dados.criadas > 0, `${aplicou.dados.criadas} escalações geradas`);
  ok(aplicou.dados.fim === addDias(hoje(), 30), `a escala foi até hoje + 30 dias (${aplicou.dados.fim})`);
  ok(aplicou.dados.publicadas === aplicou.dados.criadas, 'o que foi gerado foi publicado de uma vez');
  const st = (await api('GET', '/escala/status')).dados;
  ok(!!st.publicadoEm, 'o status guarda quando foi publicado');
  ok(st.ultimoDiaGerado === addDias(hoje(), 30), `o status confirma o último dia gerado (${st.ultimoDiaGerado})`);
}

// ═══════════════════════════════════════════ as regras na escala de verdade
secao('As regras aplicadas à escala gerada');
let trabalho = [];
async function lerEscala() {
  const linhas = [];
  for (let i = 0; i <= 30; i++) {
    const d = addDias(hoje(), i);
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    for (const f of dia.funcoes) for (const e of f.escalados) {
      linhas.push({ data: d, funcaoId: f.funcaoId, tipoDia: dia.dia.tipo, ...e });
    }
  }
  return linhas;
}
{
  trabalho = await lerEscala();
  ok(trabalho.length === aplicou.dados.criadas, `a leitura dia a dia bate com o total gerado (${trabalho.length})`);

  // Requisito 6
  const naDispensa = trabalho.filter((e) => e.militarId === mil('ALVES').id && e.data >= addDias(hoje(), 1) && e.data <= addDias(hoje(), 5));
  ok(naDispensa.length === 0, 'ALVES não foi escalado em nenhum dia da dispensa dele');
  const castro = trabalho.filter((e) => e.militarId === mil('CASTRO').id && e.data >= addDias(hoje(), 2) && e.data <= addDias(hoje(), 8));
  ok(castro.length === 0, 'CASTRO também ficou de fora durante a dispensa dele');

  // Requisito 7
  const porMilitar = new Map();
  for (const e of trabalho) {
    if (!e.militarId) continue; // vaga com texto livre não é de ninguém
    const l = porMilitar.get(e.militarId) ?? [];
    l.push(e.data);
    porMilitar.set(e.militarId, l);
  }
  let menor = Infinity, quem = '';
  for (const [id, datas] of porMilitar) {
    datas.sort();
    for (let i = 1; i < datas.length; i++) if (gap(datas[i - 1], datas[i]) < menor) { menor = gap(datas[i - 1], datas[i]); quem = milId(id).nomeGuerra; }
  }
  ok(menor >= 3, `ninguém tirou serviço com menos de 2 dias livres — menor intervalo: ${menor} dias (${quem})`);
  ok(aplicou.dados.intervalosRelaxados.length === 0, 'com efetivo suficiente, nenhum intervalo precisou ser relaxado');
  ok(aplicou.dados.vagasEmAberto.length === 0, 'nenhuma vaga ficou em aberto');

  // Requisitos 13, 15, 16, 17
  const sentDia = (d) => trabalho.filter((e) => e.data === d && e.funcaoId === funcao('Sentinela').id).length;
  ok(sentDia(quartaFeriado) === 2, `na quarta virada para vermelha entraram 2 sentinelas (obteve ${sentDia(quartaFeriado)})`);
  let quintaUtil = addDias(quartaFeriado, 1);
  ok(sentDia(quintaUtil) === 3, `na quinta de expediente entraram 3 sentinelas (obteve ${sentDia(quintaUtil)})`);
  ok(trabalho.filter((e) => e.data === quartaFeriado).every((e) => e.tipoEscala === 'VERMELHA'),
    'os serviços da quarta virada foram contados na escala VERMELHA');
  let domingo = hoje(); while (dow(domingo) !== 0) domingo = addDias(domingo, 1);
  ok(trabalho.filter((e) => e.data === domingo).every((e) => e.tipoEscala === 'VERMELHA'), 'domingo é escala vermelha');

  // Requisitos 27 e 28
  const habIds = new Set(HABILITADOS.map((n) => mil(n).id));
  const motoristas = trabalho.filter((e) => e.funcaoId === funcao('Motorista de Dia').id);
  ok(motoristas.length > 0 && motoristas.every((e) => habIds.has(e.militarId)), 'só habilitados dirigiram');
  let coerente = true;
  for (const e of motoristas) {
    const habDoDia = trabalho.filter((x) => x.data === e.data && habIds.has(x.militarId)).map((x) => milId(x.militarId));
    const maisAntigo = habDoDia.sort((a, b) => a.ordemAntiguidade - b.ordemAntiguidade)[0];
    if (maisAntigo.id !== e.militarId) coerente = false;
  }
  ok(coerente, 'em todo dia, quem dirige é o mais antigo dos habilitados que estão de serviço');
  ok(new Set(motoristas.map((e) => e.militarId)).size >= 2, 'a escala de motorista rodou entre vários habilitados');

  const mediaAntig = (nome) => {
    const l = trabalho
      .filter((e) => e.funcaoId === funcao(nome).id && e.militarId)
      .map((e) => milId(e.militarId).ordemAntiguidade);
    return l.reduce((a, b) => a + b, 0) / l.length;
  };
  const mSent = mediaAntig('Sentinela');
  const mPlant = mediaAntig('Plantão à 2ª Subunidade');
  ok(mSent > mPlant,
    `sentinela ficou com os mais modernos (média ${mSent.toFixed(1)} contra ${mPlant.toFixed(1)} do plantão)`);

  // Requisito 5: todo mundo do posto entra na roda. A diferença de carga entre
  // o mais e o menos escalado NÃO é critério (requisito 22 diz que a contagem
  // de serviços não importa, só a folga), mas ninguém pode ficar de fora.
  for (const abrev of ['Cap', '3º Sgt', 'Cb', 'Sd EP']) {
    const doPosto = militares.filter((m) => m.postoId === posto(abrev).id);
    const c = doPosto.map((m) => trabalho.filter((e) => e.militarId === m.id).length);
    const deFora = doPosto.filter((m, i) => c[i] === 0).map((m) => m.nomeGuerra);
    ok(deFora.length === 0,
      `${abrev}: os ${doPosto.length} militares entraram na escala (${Math.min(...c)} a ${Math.max(...c)} serviços em 31 dias)`);
  }
}

// ════════════════════════════════════════════════════ edição por dia (req. 18)
secao('Edição manual por dia (requisitos 18 e 22)');
const diaEdicao = addDias(hoje(), 10);
{
  const antes = (await api('GET', `/escala/dia/${diaEdicao}`)).dados;
  ok(antes.funcoes.length === 18, 'a tela do dia traz todas as funções ativas');
  ok(antes.candidatos.length === militares.length, 'e a lista de candidatos com folga de cada um');
  const cand = antes.candidatos.find((c) => c.nomeGuerra === 'ZANON');
  ok(cand.folgas.PRETA !== undefined && cand.diasDesdeUltimoServico !== undefined,
    'cada candidato mostra folga por escala e dias desde o último serviço');
  const dispensado = antes.candidatos.find((c) => c.dispensado);
  ok(antes.candidatos.some((c) => c.jaEscaladoNoDia), 'quem já está escalado no dia vem sinalizado');

  const sentinela = antes.funcoes.find((f) => f.funcaoId === funcao('Sentinela').id);
  const livres = antes.candidatos.filter((c) => c.postoId === posto('Sd EP').id && !c.jaEscaladoNoDia && !c.dispensado).slice(0, 3);
  const salvo = await api('PUT', `/escala/dia/${diaEdicao}`, {
    funcoes: [{
      funcaoId: funcao('Sentinela').id,
      lancamentos: [
        { militarId: livres[0].militarId, zeraFolga: true },
        { militarId: livres[1].militarId, zeraFolga: true },
        // Requisito 18: este serviço não vai zerar a folga do militar.
        { militarId: livres[2].militarId, zeraFolga: false },
      ],
    }],
  });
  ok(salvo.status === 200, 'o dia foi salvo com a troca manual');
  const sent = salvo.dados.funcoes.find((f) => f.funcaoId === funcao('Sentinela').id);
  ok(sent.escalados.length === 3, 'a sentinela do dia ficou com os 3 militares escolhidos');
  ok(sent.escalados.every((e) => e.origem === 'MANUAL' && e.travado), 'a edição manual fica travada');
  ok(sent.escalados.filter((e) => !e.zeraFolga).length === 1, 'um dos lançamentos não zera a folga, como pedido');

  const dup = await api('PUT', `/escala/dia/${diaEdicao}`, {
    funcoes: [{ funcaoId: funcao('Sentinela').id, lancamentos: [{ militarId: livres[0].militarId }, { militarId: livres[0].militarId }] }],
  });
  ok(dup.status === 400 && dup.dados.message.includes('duas vezes'), 'o mesmo militar duas vezes no dia é recusado');

  // Requisito 18: a edição sobrevive a uma nova geração.
  const regerou = await api('POST', '/escala/aplicar');
  ok(regerou.status === 201, 'nova geração executada por cima');
  const depois = (await api('GET', `/escala/dia/${diaEdicao}`)).dados.funcoes.find((f) => f.funcaoId === funcao('Sentinela').id);
  ok(depois.escalados.length === 3 && depois.escalados.every((e) => e.travado), 'a edição manual sobreviveu à regeração');
  const mesmos = depois.escalados.map((e) => e.militarId).sort().join(',') === livres.map((l) => l.militarId).sort().join(',');
  ok(mesmos, 'são exatamente os militares que o brigada escolheu');

  const destravou = await api('POST', `/escala/dia/${diaEdicao}/destravar`);
  ok(destravou.status === 201, 'o dia pode ser destravado para o algoritmo refazer');
}

// ═══════════════════════════════════════════════════════ troca de serviço
secao('Troca de serviço: quem aparece na tabela x de quem é a folga');
{
  // hoje()+16 pode cair num sábado, e aí o serviço zera a folga VERMELHA, não a
  // preta — o teste passava ou falhava conforme o dia da semana em que rodasse.
  // Agora o tipo de escala do dia escolhido é lido da própria resposta.
  const diaTroca = addDias(hoje(), 16);
  const visao = (await api('GET', `/escala/dia/${diaTroca}`)).dados;
  const sentinela = visao.funcoes.find((f) => f.funcaoId === funcao('Sentinela').id);
  const escala = sentinela.tipoEscala;
  const titular = sentinela.escalados[0];
  const substituto = visao.candidatos.find(
    (c) => c.postoId === posto('Sd EP').id && !c.jaEscaladoNoDia && !c.dispensado,
  );
  ok(!!titular && !!substituto, `${substituto.nomeGuerra} vai cobrir o serviço de ${titular.nomeGuerra}`);

  const folgaAntes = (c) => visao.candidatos.find((x) => x.militarId === c).folgas[escala];
  const salvo = await api('PUT', `/escala/dia/${diaTroca}`, {
    funcoes: [{
      funcaoId: funcao('Sentinela').id,
      lancamentos: [
        // Troca: aparece o substituto, a folga é do titular.
        { militarId: substituto.militarId, militarFolgaId: titular.militarId },
        ...sentinela.escalados.slice(1).map((e) => ({ militarId: e.militarId })),
      ],
    }],
  });
  ok(salvo.status === 200, 'a troca foi gravada');
  const gravado = salvo.dados.funcoes.find((f) => f.funcaoId === funcao('Sentinela').id)
    .escalados.find((e) => e.militarId === substituto.militarId);
  ok(gravado?.militarFolgaId === titular.militarId, 'a escalação guarda quem é o titular da folga');

  // No dia seguinte: o titular aparece com a folga zerada, o substituto não.
  const seguinte = (await api('GET', `/escala/dia/${addDias(diaTroca, 1)}`)).dados.candidatos;
  const fTitular = seguinte.find((c) => c.militarId === titular.militarId);
  const fSubstituto = seguinte.find((c) => c.militarId === substituto.militarId);
  // A folga é contada em DIAS DA ESCALA: se o dia seguinte não é dia daquela
  // escala (sábado na preta, por exemplo), o titular aparece com 0 e não com 1.
  // O que o teste quer provar é que a dele zerou e a do substituto não mexeu,
  // então o incremento do dia é lido e usado nas duas contas.
  const incremento = fTitular.folgas[escala];
  ok(incremento <= 1,
    `a folga ${escala.toLowerCase()} de ${titular.nomeGuerra} (titular) zerou com a troca (${incremento})`);
  ok(
    fSubstituto.folgas[escala] === folgaAntes(substituto.militarId) + incremento,
    `${substituto.nomeGuerra} cobriu o serviço mas manteve a folga dele`,
  );

  // Na tela da tropa, aparece quem de fato tirou o serviço, com a marca da troca.
  await api('POST', '/escala/publicar');
  const pub = (await api('GET', `/publico/escala?mes=${diaTroca.slice(0, 7)}`, null, null)).dados;
  const celula = pub.semanas.flatMap((s) => s.dias).find((d) => d.data === diaTroca)
    .funcoes.find((f) => f.funcaoId === funcao('Sentinela').id)
    .militares.find((m) => m.militarId === substituto.militarId);
  ok(!!celula, 'na tabela da tropa aparece o militar que realmente tirou o serviço');
  ok(celula.trocaCom === titular.nomeGuerra, `e a célula sinaliza a troca com ${celula.trocaCom}`);

  const duplo = await api('PUT', `/escala/dia/${diaTroca}`, {
    funcoes: [{
      funcaoId: funcao('Sentinela').id,
      lancamentos: [
        { militarId: substituto.militarId, militarFolgaId: titular.militarId },
        { militarId: sentinela.escalados[1].militarId, militarFolgaId: titular.militarId },
      ],
    }],
  });
  ok(duplo.status === 400, 'o mesmo titular com duas folgas zeradas no dia é recusado');
}

// ═════════════════════════════════════════ folga vem da data, não da contagem (22)
secao('A folga vem da última data e volta sozinha ao apagar um serviço (requisito 22)');
{
  const alvo = militares.find((m) => m.postoId === posto('Cb').id);
  const servicos = (await lerEscala()).filter((e) => e.militarId === alvo.id).sort((a, b) => a.data.localeCompare(b.data));
  ok(servicos.length >= 2, `${alvo.nomeGuerra} tem ${servicos.length} serviços na janela`);

  const diaDoServico = servicos[0].data;
  const antesFolga = (await api('GET', `/escala/dia/${addDias(diaDoServico, 1)}`)).dados
    .candidatos.find((c) => c.militarId === alvo.id);
  const apagou = await api('DELETE', `/escala/escalacao/${servicos[0].id}`);
  ok(apagou.status === 200, 'o serviço foi apagado da escala');
  const depoisFolga = (await api('GET', `/escala/dia/${addDias(diaDoServico, 1)}`)).dados
    .candidatos.find((c) => c.militarId === alvo.id);
  const tipo = servicos[0].tipoEscala;
  ok(depoisFolga.folgas[tipo] === null || depoisFolga.folgas[tipo] > antesFolga.folgas[tipo],
    `apagado o serviço, a folga de ${alvo.nomeGuerra} na ${tipo} voltou a contar de uma data anterior`);
}

// ═══════════════════════════════════════ usuários por função e solicitações (25)
secao('Sargenteante com permissão por função e canal de solicitações (requisito 25)');
{
  const criado = await api('POST', '/usuarios', {
    login: 'sgt.1cia', nome: 'Sargenteante da 1ª Cia', senha: 'sargento123',
    papel: 'OPERADOR', secao: '1ª Cia',
    funcaoIds: [funcao('Sentinela').id, funcao('Cabo da Guarda').id],
  });
  ok(criado.status === 201, 'o brigada criou um usuário de companhia');
  ok(criado.dados.funcoes.length === 2, 'com permissão em 2 funções específicas');
  ok((await api('POST', '/usuarios', { login: 'sgt.1cia', nome: 'x', senha: 'abcdef', papel: 'OPERADOR' })).status === 400,
    'login repetido é recusado');

  const sessao = await api('POST', '/auth/login', { login: 'sgt.1cia', senha: 'sargento123' });
  ok(sessao.status === 201, 'o sargenteante consegue entrar');
  const tokenOp = sessao.dados.token;

  const diaOp = addDias(hoje(), 12);
  const visao = (await api('GET', `/escala/dia/${diaOp}`, null, tokenOp)).dados;
  const podem = visao.funcoes.filter((f) => f.podeEditar).map((f) => f.nome).sort();
  ok(podem.join(',') === 'Cabo da Guarda,Sentinela', `ele só pode editar: ${podem.join(', ')}`);

  const proibido = await api('PUT', `/escala/dia/${diaOp}`, {
    funcoes: [{ funcaoId: funcao('Comandante da Guarda').id, lancamentos: [] }],
  }, tokenOp);
  ok(proibido.status === 403, 'editar uma função fora da permissão dele é bloqueado');

  const sdLivre = visao.candidatos.filter((c) => c.postoId === posto('Sd EP').id && !c.jaEscaladoNoDia && !c.dispensado).slice(0, 3);
  const permitido = await api('PUT', `/escala/dia/${diaOp}`, {
    funcoes: [{ funcaoId: funcao('Sentinela').id, lancamentos: sdLivre.map((c) => ({ militarId: c.militarId })) }],
  }, tokenOp);
  ok(permitido.status === 200, 'editar a sentinela, que é dele, funciona');

  ok((await api('GET', '/usuarios', null, tokenOp)).status === 403, 'ele não enxerga a administração de usuários');
  ok((await api('POST', '/escala/aplicar', null, tokenOp)).status === 403, 'nem pode aplicar a atualização da escala');
  ok((await api('POST', '/militares', { nomeGuerra: 'X', postoId: posto('Cb').id }, tokenOp)).status === 403,
    'nem cadastrar militar');

  const pedido = await api('POST', '/solicitacoes', {
    dataServico: addDias(hoje(), 14), funcaoId: funcao('Comandante da Guarda').id,
    descricao: 'Solicito trocar o Cmt da Guarda: o 3º Sgt escalado está de serviço na Cia.',
  }, tokenOp);
  ok(pedido.status === 201 && pedido.dados.status === 'ABERTA', 'ele abre uma solicitação de alteração');

  const naCaixa = (await api('GET', '/solicitacoes')).dados;
  ok(naCaixa.length === 1 && naCaixa[0].usuario.login === 'sgt.1cia', 'a solicitação chega para o brigada identificada');
  const resp = await api('PUT', `/solicitacoes/${pedido.dados.id}/responder`, { status: 'ACEITA', resposta: 'Trocado. Obrigado.' });
  ok(resp.status === 200 && resp.dados.status === 'ACEITA', 'o brigada responde e fecha a solicitação');
  const doOperador = (await api('GET', '/solicitacoes', null, tokenOp)).dados;
  ok(doOperador[0].resposta === 'Trocado. Obrigado.', 'o sargenteante vê a resposta');
}

// ═════════════════════════════════════════════ vaga com texto livre
secao('Vaga preenchida com texto, sem militar nomeado');
{
  const diaTexto = addDias(hoje(), 18);
  const visao = (await api('GET', `/escala/dia/${diaTexto}`)).dados;
  const sentinela = visao.funcoes.find((f) => f.funcaoId === funcao('Sentinela').id);
  const manter = sentinela.escalados.slice(1).map((e) => ({ militarId: e.militarId }));

  const salvo = await api('PUT', `/escala/dia/${diaTexto}`, {
    funcoes: [{
      funcaoId: funcao('Sentinela').id,
      lancamentos: [
        { textoLivre: 'A Cargo da 3ª Cia', postoId: posto('Sd EP').id },
        ...manter,
      ],
    }],
  });
  ok(salvo.status === 200, 'a vaga com texto livre foi aceita');
  const comTexto = salvo.dados.funcoes.find((f) => f.funcaoId === funcao('Sentinela').id)
    .escalados.find((e) => e.textoLivre);
  ok(comTexto?.textoLivre === 'A Cargo da 3ª Cia', 'o texto foi gravado na vaga');
  ok(comTexto?.militarId === null, 'e a vaga não tem militar vinculado');
  ok(comTexto?.zeraFolga === false, 'vaga com texto não zera folga de ninguém');

  const semNada = await api('PUT', `/escala/dia/${diaTexto}`, {
    funcoes: [{ funcaoId: funcao('Sentinela').id, lancamentos: [{ postoId: posto('Sd EP').id }] }],
  });
  ok(semNada.status === 400, 'vaga sem militar e sem texto é recusada');

  const ambos = await api('PUT', `/escala/dia/${diaTexto}`, {
    funcoes: [{
      funcaoId: funcao('Sentinela').id,
      lancamentos: [{ militarId: mil('ALVES').id, textoLivre: 'x', postoId: posto('Sd EP').id }],
    }],
  });
  ok(ambos.status === 400, 'militar e texto ao mesmo tempo é recusado');

  await api('POST', '/escala/publicar');
  const pub = (await api('GET', `/publico/escala?mes=${diaTexto.slice(0, 7)}`, null, null)).dados;
  const celula = pub.semanas.flatMap((s) => s.dias).find((d) => d.data === diaTexto)
    .funcoes.find((f) => f.funcaoId === funcao('Sentinela').id)
    .militares.find((m) => m.textoLivre);
  ok(celula?.textoLivre === 'A Cargo da 3ª Cia', 'a tropa vê o texto na célula da escala');
}

// ═════════════════════════════════════════════ dispensa em lote
secao('Dispensa para uma companhia inteira de uma vez');
{
  const daCia = militares.filter((m) => m.companhia === '1ª Cia');
  ok(daCia.length > 1, `${daCia.length} militares na 1ª Cia`);
  const antes = (await api('GET', '/dispensas')).dados.length;
  const lote = await api('POST', '/dispensas/lote', {
    militarIds: daCia.map((m) => m.id),
    dataInicio: addDias(hoje(), 40),
    dias: 3,
    motivo: 'Exercício no campo de instrução',
  });
  ok(lote.status === 201, 'o lote foi aceito');
  ok(lote.dados.criadas === daCia.length, `${lote.dados.criadas} dispensas criadas de uma vez`);
  ok(lote.dados.dataFim === addDias(hoje(), 42), 'o período foi resolvido uma vez só para todos');
  const depois = (await api('GET', '/dispensas')).dados.length;
  ok(depois === antes + daCia.length, 'todas aparecem na listagem');

  const invalido = await api('POST', '/dispensas/lote', {
    militarIds: [999999], dataInicio: hoje(), dias: 1,
  });
  ok(invalido.status === 400, 'lote com militar inexistente é recusado por inteiro');
}

// ═════════════════════════════════════════════ intervalo por função
secao('Intervalo próprio de uma função');
{
  const f = funcao('Plantão à 2ª Subunidade');
  const salvo = await api('PUT', `/funcoes/${f.id}`, {
    nome: f.nome, sistema: f.sistema, preferenciaAntiguidade: f.preferenciaAntiguidade,
    exigeHabilitacao: f.exigeHabilitacao, intervaloMinimo: 1,
  });
  ok(salvo.status === 200 && salvo.dados.intervaloMinimo === 1,
    'o plantão passou a exigir 1 dia de intervalo em vez do geral');
  const naTela = (await api('GET', `/escala/dia/${addDias(hoje(), 5)}`)).dados
    .funcoes.find((x) => x.funcaoId === f.id);
  ok(naTela.intervaloMinimo === 1, 'a tela do dia mostra o intervalo próprio da função');
  const outra = (await api('GET', '/funcoes')).dados.find((x) => x.nome === 'Sentinela');
  ok(outra.intervaloMinimo === null, 'as demais funções continuam no intervalo geral');
  // devolve ao normal para não interferir nos demais blocos
  await api('PUT', `/funcoes/${f.id}`, {
    nome: f.nome, sistema: f.sistema, preferenciaAntiguidade: f.preferenciaAntiguidade,
    exigeHabilitacao: f.exigeHabilitacao, intervaloMinimo: null,
  });
}

// ═══════════════════════════════════════════ Anotador: fora do sistema de folga
secao('Anotador — escolhido à mão e fora da conta de folga');
{
  const anotador = funcoes.find((f) => f.nome === 'Anotador');
  ok(anotador.contaFolga === false, 'o Anotador vem cadastrado fora do sistema de folga');
  ok(
    funcoes.filter((f) => f.nome !== 'Anotador').every((f) => f.contaFolga),
    'as demais funções continuam dentro do sistema de folga',
  );

  // Damos vaga a ele e geramos: a automação deve ignorá-lo.
  await api('PUT', `/funcoes/${anotador.id}/vagas`, {
    vagas: [{ postoIds: [posto('Sd EP').id], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
  });
  await api('POST', '/escala/aplicar');
  const diaAnot = addDias(hoje(), 20);
  let visao = (await api('GET', `/escala/dia/${diaAnot}`)).dados;
  const naFuncao = visao.funcoes.find((f) => f.funcaoId === anotador.id);
  ok(naFuncao.escalados.length === 0, 'a geração automática não preencheu o Anotador');
  ok(naFuncao.contaFolga === false, 'a tela do dia sinaliza que ele está fora da folga');

  // Lançando à mão: não zera folga, mesmo pedindo que zere.
  const livre = visao.candidatos.find(
    (c) => c.postoId === posto('Sd EP').id && !c.jaEscaladoNoDia && !c.dispensado,
  );
  const folgaAntes = livre.folgas.PRETA;
  const salvo = await api('PUT', `/escala/dia/${diaAnot}`, {
    funcoes: [{
      funcaoId: anotador.id,
      lancamentos: [{ militarId: livre.militarId, zeraFolga: true, postoId: posto('Sd EP').id }],
    }],
  });
  ok(salvo.status === 200, 'o Anotador foi lançado à mão');
  const lancado = salvo.dados.funcoes.find((f) => f.funcaoId === anotador.id).escalados[0];
  ok(lancado.zeraFolga === false, 'mesmo pedindo para zerar, o serviço não zera folga');

  const seguinte = (await api('GET', `/escala/dia/${addDias(diaAnot, 1)}`)).dados.candidatos
    .find((c) => c.militarId === livre.militarId);
  ok(
    seguinte.folgas.PRETA === folgaAntes + 1,
    `a folga de ${livre.nomeGuerra} seguiu correndo normalmente (${folgaAntes} -> ${seguinte.folgas.PRETA})`,
  );

  // Mas ele ocupa o dia: não pode estar em outro serviço no mesmo dia.
  visao = (await api('GET', `/escala/dia/${diaAnot}`)).dados;
  const jaMarcado = visao.candidatos.find((c) => c.militarId === livre.militarId);
  ok(jaMarcado.jaEscaladoNoDia === true, 'quem está de Anotador aparece como já escalado no dia');
  const outro = visao.funcoes.find((f) => f.funcaoId === funcao('Sentinela').id);
  const conflito = await api('PUT', `/escala/dia/${diaAnot}`, {
    funcoes: [{
      funcaoId: funcao('Sentinela').id,
      lancamentos: [{ militarId: livre.militarId, postoId: posto('Sd EP').id }],
    }],
  });
  ok(conflito.status === 400, 'tentar pô-lo também na sentinela no mesmo dia é recusado');

  // limpa a vaga do Anotador para não atrapalhar os demais blocos
  await api('PUT', `/funcoes/${anotador.id}/vagas`, { vagas: [] });
}

// ═══════════════════════════════════════ quem concorre, definido em lote
secao('Definir em lote quem concorre a um serviço');
{
  const sentinela = funcao('Sentinela');
  const daPrimeira = militares.filter(
    (m) => m.postoId === posto('Sd EP').id && m.companhia === '1ª Cia',
  );
  const daSegunda = militares.filter(
    (m) => m.postoId === posto('Sd EP').id && m.companhia === '2ª Cia',
  );
  ok(daPrimeira.length > 2 && daSegunda.length > 2, `1ª Cia: ${daPrimeira.length} Sd, 2ª Cia: ${daSegunda.length} Sd`);

  // Toda a 1ª Cia deixa de concorrer à sentinela.
  const r = await api('PUT', `/funcoes/${sentinela.id}/concorrentes`, {
    concorrem: daSegunda.map((m) => m.id),
    naoConcorrem: daPrimeira.map((m) => m.id),
  });
  ok(r.status === 200, 'o lote de concorrentes foi aceito');
  ok(r.dados.naoConcorrem === daPrimeira.length, `${r.dados.naoConcorrem} militares saíram da sentinela`);

  const conferir = (await api('GET', '/militares')).dados;
  const umDaPrimeira = conferir.find((m) => m.id === daPrimeira[0].id);
  const umDaSegunda = conferir.find((m) => m.id === daSegunda[0].id);
  ok(
    (umDaPrimeira.funcoesBloqueadas ?? []).some((f) => f.id === sentinela.id),
    'o bloqueio ficou gravado em quem é da 1ª Cia',
  );
  ok(
    !(umDaSegunda.funcoesBloqueadas ?? []).some((f) => f.id === sentinela.id),
    'e quem é da 2ª Cia continua concorrendo',
  );

  // A geração respeita o bloqueio. Olhamos só as escalações automáticas: as
  // edições manuais travadas são escolha explícita do brigada e sobrevivem de
  // propósito à regeração, bloqueio ou não.
  await api('POST', '/escala/aplicar');
  const bloqueados = new Set(daPrimeira.map((m) => m.id));
  let emAutomatica = 0;
  let emTravada = 0;
  for (let i = 0; i <= 30; i++) {
    const d = addDias(hoje(), i);
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    const sent = dia.funcoes.find((f) => f.funcaoId === sentinela.id);
    for (const e of sent.escalados) {
      if (!e.militarId || !bloqueados.has(e.militarId)) continue;
      if (e.origem === 'AUTO' && !e.travado) emAutomatica++;
      else emTravada++;
    }
  }
  ok(
    emAutomatica === 0,
    `a geração automática não escalou nenhum militar da 1ª Cia como sentinela em 30 dias${emTravada ? ` (${emTravada} lançamento(s) manual(is) travado(s) foram mantidos, como esperado)` : ''}`,
  );

  // Desfaz, devolvendo todo mundo à sentinela.
  const volta = await api('PUT', `/funcoes/${sentinela.id}/concorrentes`, {
    concorrem: [...daPrimeira, ...daSegunda].map((m) => m.id),
    naoConcorrem: [],
  });
  ok(volta.status === 200, 'dá para devolver todo mundo à função do mesmo jeito');

  const cruzado = await api('PUT', `/funcoes/${sentinela.id}/concorrentes`, {
    concorrem: [daPrimeira[0].id],
    naoConcorrem: [daPrimeira[0].id],
  });
  ok(cruzado.status === 400, 'o mesmo militar nas duas listas é recusado');
}

// ═══════════════════════════ conferência da escala e aviso de publicação
secao('Conferência da escala gravada e aviso de publicação pendente');
{
  const limpo = (await api('GET', '/escala/problemas')).dados;
  ok(limpo.inicio === hoje(), 'a conferência cobre de hoje até o horizonte');
  ok(typeof limpo.total === 'number', `${limpo.total} problema(s) logo após gerar e publicar`);
  ok(limpo.emDispensa.length === 0, 'ninguém escalado durante a própria dispensa');
  ok(limpo.inativos.length === 0, 'nenhum militar inativo na escala');

  // Dispensa lançada DEPOIS de gerar: o militar sai do dia e a vaga é repreenchida.
  const alvo = addDias(hoje(), 9);
  const dia = (await api('GET', `/escala/dia/${alvo}`)).dados;
  const escalado = dia.funcoes.flatMap((f) => f.escalados).find((e) => e.militarId);
  ok(!!escalado, `há alguém escalado em ${alvo} para o teste`);
  const funcaoDele = dia.funcoes.find((f) => f.escalados.some((e) => e.militarId === escalado.militarId));
  const quantosAntes = funcaoDele.escalados.length;

  const lancada = await api('POST', '/dispensas', {
    militarId: escalado.militarId, dataInicio: alvo, dias: 2, motivo: 'Junta médica',
  });
  ok(lancada.dados.liberados >= 1,
    `a dispensa liberou ${lancada.dados.liberados} serviço(s) que ele não vai mais tirar`);
  ok((lancada.dados.dias ?? []).includes(alvo), `e informa o dia liberado (${alvo})`);

  const depoisDaDispensa = (await api('GET', `/escala/dia/${alvo}`)).dados;
  const aindaLa = depoisDaDispensa.funcoes
    .flatMap((f) => f.escalados)
    .some((e) => e.militarId === escalado.militarId);
  ok(!aindaLa, `${escalado.nomeGuerra} saiu da escala de ${alvo} sem ninguém apagar à mão`);

  const mesmaFuncao = depoisDaDispensa.funcoes.find((f) => f.funcaoId === funcaoDele.funcaoId);
  ok(mesmaFuncao.escalados.length === quantosAntes,
    `a vaga de ${funcaoDele.nome} foi repreenchida: ${mesmaFuncao.escalados.length} de ${quantosAntes}`);
  const substituto = mesmaFuncao.escalados.find((e) => e.militarId);
  ok(substituto && substituto.militarId !== escalado.militarId,
    `puxou o próximo: ${substituto?.nomeGuerra ?? '(ninguém)'}`);

  const comConflito = (await api('GET', '/escala/problemas')).dados;
  ok(
    !comConflito.emDispensa.some((c) => c.data === alvo),
    'e a conferência não tem mais o que acusar nesse dia',
  );

  // O passado não é reescrito: a conferência continua sendo o caminho para ele.
  const ontem = addDias(hoje(), -1);
  const diaDeOntem = (await api('GET', `/escala/dia/${ontem}`)).dados;
  const deOntem = diaDeOntem.funcoes.flatMap((f) => f.escalados).find((e) => e.militarId);
  if (deOntem) {
    await api('POST', '/dispensas', {
      militarId: deOntem.militarId, dataInicio: ontem, dias: 1, motivo: 'Dispensa retroativa',
    });
    const retro = (await api('GET', `/escala/dia/${ontem}`)).dados;
    ok(
      retro.funcoes.flatMap((f) => f.escalados).some((e) => e.militarId === deOntem.militarId),
      'dispensa retroativa não apaga serviço de dia que já passou',
    );
  }

  // O caso que apareceu no batalhão: serviço lançado à MÃO (que a geração
  // preserva e nunca iria mexer) também tem de sair quando entra a dispensa.
  {
    const diaManual = addDias(hoje(), 13);
    const antes = (await api('GET', `/escala/dia/${diaManual}`)).dados;
    const funcao = antes.funcoes.find((f) => f.escalados.some((e) => e.militarId));
    const quem = funcao.escalados.find((e) => e.militarId);
    const previsto = funcao.escalados.length;

    // Regrava a mesma vaga pela tela do dia: isso a marca como MANUAL/travada.
    const salvo = await api('PUT', `/escala/dia/${diaManual}`, {
      funcoes: [
        {
          funcaoId: funcao.funcaoId,
          lancamentos: funcao.escalados.map((e) => ({
            militarId: e.militarId,
            textoLivre: e.textoLivre ?? null,
            militarFolgaId: e.militarFolgaId ?? null,
            zeraFolga: true,
          })),
        },
      ],
    });
    ok(salvo.status === 200, `${quem.nomeGuerra} regravado à mão em ${diaManual}`);
    const conferindo = (await api('GET', `/escala/dia/${diaManual}`)).dados
      .funcoes.find((f) => f.funcaoId === funcao.funcaoId)
      .escalados.find((e) => e.militarId === quem.militarId);
    ok(conferindo?.origem === 'MANUAL', 'o lançamento ficou marcado como manual');

    const r = await api('POST', '/dispensas', {
      militarId: quem.militarId, dataInicio: diaManual, dias: 1, motivo: 'Dispensa médica',
    });
    ok(r.dados.liberados >= 1, 'a dispensa libera até o serviço lançado à mão');
    const depois = (await api('GET', `/escala/dia/${diaManual}`)).dados
      .funcoes.find((f) => f.funcaoId === funcao.funcaoId);
    ok(
      !depois.escalados.some((e) => e.militarId === quem.militarId),
      `${quem.nomeGuerra} saiu de ${funcao.nome} em ${diaManual}, mesmo lançado à mão`,
    );
    ok(depois.escalados.length === previsto,
      `e a vaga foi repreenchida (${depois.escalados.length} de ${previsto})`);
  }

  // Militar desativado continua na escala já gerada até gerar de novo. Precisa
  // de alguém que ESTEJA na escala: o do bloco anterior saiu com a dispensa.
  const outroDia = (await api('GET', `/escala/dia/${addDias(hoje(), 11)}`)).dados;
  const naEscala = outroDia.funcoes.flatMap((f) => f.escalados).find((e) => e.militarId);
  ok(!!naEscala, 'há alguém escalado para o teste do militar inativo');
  await api('PUT', `/militares/${naEscala.militarId}`, {
    nomeGuerra: naEscala.nomeGuerra, postoId: naEscala.postoId, ativo: false,
  });
  const comInativo = (await api('GET', '/escala/problemas')).dados;
  ok(comInativo.inativos.length > 0, 'a conferência acusa militar inativo ainda escalado');

  // Gerar de novo resolve.
  await api('POST', '/escala/aplicar');
  const resolvido = (await api('GET', '/escala/problemas')).dados;
  ok(resolvido.emDispensa.length === 0, 'depois de gerar, não há conflito de dispensa');
  ok(resolvido.inativos.length === 0, 'e o militar inativo sai da escala');

  // Reativa para não atrapalhar os blocos seguintes.
  await api('PUT', `/militares/${naEscala.militarId}`, {
    nomeGuerra: naEscala.nomeGuerra, postoId: naEscala.postoId, ativo: true,
  });

  // Aviso de publicação pendente.
  const logoApos = (await api('GET', '/escala/status')).dados;
  ok(logoApos.pendentePublicacao === false, 'logo após aplicar, nada está pendente de publicação');

  const diaEdit = addDias(hoje(), 7);
  const visao = (await api('GET', `/escala/dia/${diaEdit}`)).dados;
  const sent = visao.funcoes.find((f) => f.funcaoId === funcao('Sentinela').id);
  await api('PUT', `/escala/dia/${diaEdit}`, {
    funcoes: [{ funcaoId: sent.funcaoId, lancamentos: sent.escalados.slice(0, 1).map((e) => ({ militarId: e.militarId })) }],
  });
  const aposEditar = (await api('GET', '/escala/status')).dados;
  ok(
    aposEditar.pendentePublicacao === true,
    'depois de editar um dia, o painel avisa que a tropa ainda não vê a alteração',
  );
  await api('POST', '/escala/publicar');
  ok(
    (await api('GET', '/escala/status')).dados.pendentePublicacao === false,
    'publicando, o aviso some',
  );
}

// ═══════════════════════════ erros que não podem virar erro de servidor
secao('Entradas inválidas devolvem erro explicado, não erro de servidor');
{
  const casos = [
    ['vaga com posto inexistente',
      () => api('PUT', `/funcoes/${funcao('Sentinela').id}/vagas`,
        { vagas: [{ postoIds: [999999], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }] })],
    ['dia com formato errado', () => api('GET', '/escala/dia/17-11-2026')],
    ['dia que não existe no calendário', () => api('GET', '/escala/dia/2026-02-30')],
    ['período invertido na geração', () => api('POST', '/escala/gerar', { inicio: addDias(hoje(), 5), fim: hoje() })],
    ['militar com data impossível', () => api('POST', '/militares',
      { nomeGuerra: 'TESTE', postoId: posto('Cb').id, dataZeroPreta: '2026-02-30' })],
  ];
  for (const [nome, executar] of casos) {
    const r = await executar();
    ok(r.status >= 400 && r.status < 500, `${nome}: ${r.status}`);
  }
}

// ══════════════════════════════════════════════════════ tela da tropa (8, 12, 16)
secao('Tela da tropa (requisitos 8, 12, 16)');
{
  await api('POST', '/escala/aplicar');
  const pub = (await api('GET', `/publico/escala?mes=${hoje().slice(0, 7)}`, null, null)).dados;
  ok(pub.semanas.every((s) => s.dias.length === 7 && s.dias[0].diaSemana === 0),
    'o mês vem em semanas de domingo a sábado');
  const dias = pub.semanas.flatMap((s) => s.dias);
  ok(dias.some((d) => d.hoje), 'o dia de hoje vem marcado');
  ok(dias.filter((d) => d.tipo === 'VERMELHA').length >= 8, 'os dias vermelhos vêm marcados para pintar a tabela');
  ok(dias.find((d) => d.data === quartaFeriado).excecao === true, 'a quarta virada aparece como exceção');
  const comEscala = dias.filter((d) => d.funcoes.some((f) => f.militares.length));
  ok(comEscala.length > 0, `${comEscala.length} dias do mês já têm escala publicada`);
  const cel = comEscala[0].funcoes.find((f) => f.militares.length).militares[0];
  ok(!!cel.postoAbrev && !!cel.nomeGuerra, `a célula mostra posto e nome: "${cel.postoAbrev} ${cel.nomeGuerra}"`);

  const meses = pub.meses;
  ok((await api('GET', `/publico/escala?mes=${meses.anterior}`, null, null)).status === 200, 'o mês anterior é consultável');
  ok((await api('GET', `/publico/escala?mes=${meses.proximo}`, null, null)).status === 200, 'o próximo mês também');
  const longe = new Date(); longe.setMonth(longe.getMonth() + 4);
  ok((await api('GET', `/publico/escala?mes=${longe.toISOString().slice(0, 7)}`, null, null)).status === 400,
    'fora dos três meses é recusado (requisito 8)');

  const prev = (await api('GET', `/publico/previsao/${mil('VIEIRA').id}`, null, null)).dados;
  ok(prev.proximos.length > 0, `a previsão de VIEIRA traz ${prev.proximos.length} serviços à frente`);
  ok(typeof prev.proximos[0].emDias === 'number' && !!prev.proximos[0].funcao,
    `o próximo é "${prev.proximos[0].funcao}" em ${prev.proximos[0].emDias} dia(s)`);
  ok(prev.folgas.PRETA && prev.folgas.VERMELHA && prev.folgas.CORRIDA,
    'a folga aparece separada por escala preta, vermelha e corrida (requisito 19)');
  ok((await api('GET', '/publico/militares', null, null)).dados.length === militares.length, 'a busca pública lista o efetivo');
}

// ══════════════════════════════════════════════════════════ proteções gerais
secao('Proteções de integridade');
{
  ok((await api('DELETE', `/postos/${posto('Cb').id}`)).status === 400, 'não dá para apagar posto com militar vinculado');
  ok((await api('DELETE', `/funcoes/${funcao('Sentinela').id}`)).status === 400, 'nem função que já tem histórico de escala');
  ok((await api('DELETE', `/militares/${mil('VIEIRA').id}`)).status === 400, 'nem militar que já tirou serviço');
  ok((await api('POST', '/postos', { nome: 'Capitão', abreviacao: 'Cap2' })).status === 400, 'posto com nome repetido é recusado');
  ok((await api('PUT', `/dias/2026-13-45`, { tipo: 'PRETA' })).status === 400, 'data inválida é recusada');
  ok((await api('POST', '/militares', { nomeGuerra: 'TESTE', postoId: 99999 })).status === 404, 'posto inexistente ao criar militar');
}

// ═══════════════════════════ vagas a cargo de cada companhia
secao('Vagas repartidas por companhia e o recorte de cada sargenteante');
{
  const sentinela = funcao('Sentinela');
  const sdEP = posto('Sd EP').id;

  // 2 a cargo da 1ª Cia e 1 a cargo da 2ª Cia, no mesmo posto e na mesma função.
  const vagas = await api('PUT', `/funcoes/${sentinela.id}/vagas`, {
    vagas: [
      { postoIds: [sdEP], qtdPreta: 2, qtdVermelha: 1, qtdCorrida: 0, companhia: '1ª Cia' },
      { postoIds: [sdEP], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0, companhia: '2ª Cia' },
    ],
  });
  ok(vagas.status === 200, 'a mesma função aceita os mesmos postos em companhias diferentes');
  ok(vagas.dados.vagas.length === 2, 'as duas linhas foram gravadas');

  const repetida = await api('PUT', `/funcoes/${sentinela.id}/vagas`, {
    vagas: [
      { postoIds: [sdEP], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0, companhia: '1ª Cia' },
      { postoIds: [sdEP], qtdPreta: 2, qtdVermelha: 2, qtdCorrida: 0, companhia: '1a cia' },
    ],
  });
  ok(repetida.status === 400, 'repetir os mesmos postos e a mesma companhia na mesma função é recusado');

  await api('PUT', `/funcoes/${sentinela.id}/vagas`, {
    vagas: [
      { postoIds: [sdEP], qtdPreta: 2, qtdVermelha: 1, qtdCorrida: 0, companhia: '1ª Cia' },
      { postoIds: [sdEP], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0, companhia: '2ª Cia' },
    ],
  });
  await api('POST', '/escala/aplicar');

  // A geração respeitou o dono de cada vaga?
  const porCompanhia = new Map();
  let foraDaCia = 0;
  for (let i = 0; i <= 20; i++) {
    const d = addDias(hoje(), i);
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    const sent = dia.funcoes.find((f) => f.funcaoId === sentinela.id);
    for (const e of sent.escalados) {
      if (!e.militarId) continue;
      const m = (await api('GET', '/militares')).dados.find((x) => x.id === e.militarId);
      porCompanhia.set(e.companhia, (porCompanhia.get(e.companhia) ?? 0) + 1);
      if (e.companhia && m.companhia !== e.companhia) foraDaCia++;
    }
    if (i >= 3) break; // amostra: a checagem completa é do teste do planejador
  }
  ok(foraDaCia === 0, 'ninguém foi escalado numa vaga de companhia que não é a dele');
  ok(porCompanhia.get('1ª Cia') > 0 && porCompanhia.get('2ª Cia') > 0,
    'as duas companhias foram escaladas nas vagas delas');

  // Dois sargenteantes, um por companhia.
  await api('PUT', `/usuarios/${(await api('GET', '/usuarios')).dados.find((u) => u.login === 'sgt.1cia').id}`, {
    login: 'sgt.1cia', nome: 'Sargenteante da 1ª Cia', papel: 'OPERADOR', secao: '1ª Cia',
    funcaoIds: [sentinela.id, funcao('Cabo da Guarda').id], companhias: ['1ª Cia'],
  });
  const criado2 = await api('POST', '/usuarios', {
    login: 'sgt.2cia', nome: 'Sargenteante da 2ª Cia', senha: 'sargento456',
    papel: 'OPERADOR', secao: '2ª Cia',
    funcaoIds: [sentinela.id], companhias: ['2ª Cia'],
  });
  ok(criado2.status === 201, 'segundo sargenteante criado, com recorte na 2ª Cia');

  const t1 = (await api('POST', '/auth/login', { login: 'sgt.1cia', senha: 'sargento123' })).dados.token;
  const t2 = (await api('POST', '/auth/login', { login: 'sgt.2cia', senha: 'sargento456' })).dados.token;

  const diaOp = addDias(hoje(), 11);
  const visao1 = (await api('GET', `/escala/dia/${diaOp}`, null, t1)).dados;
  const sent1 = visao1.funcoes.find((f) => f.funcaoId === sentinela.id);
  const vaga1 = sent1.vagas.find((v) => v.companhia === '1ª Cia');
  const vaga2 = sent1.vagas.find((v) => v.companhia === '2ª Cia');
  ok(vaga1.podeEditar === true, 'o sargenteante da 1ª Cia pode editar a vaga da 1ª Cia');
  ok(vaga2.podeEditar === false, 'e não pode editar a da 2ª Cia, na mesma função');

  const livres1 = visao1.candidatos.filter(
    (c) => c.postoId === sdEP && c.companhia === '1ª Cia' && !c.jaEscaladoNoDia && !c.dispensado,
  );
  const salvar1 = await api('PUT', `/escala/dia/${diaOp}`, {
    funcoes: [{
      funcaoId: sentinela.id, companhia: '1ª Cia',
      lancamentos: livres1.slice(0, 2).map((c) => ({ militarId: c.militarId, postoId: sdEP })),
    }],
  }, t1);
  ok(salvar1.status === 200, 'ele salva as vagas da própria companhia');

  const invadir = await api('PUT', `/escala/dia/${diaOp}`, {
    funcoes: [{ funcaoId: sentinela.id, companhia: '2ª Cia', lancamentos: [] }],
  }, t1);
  ok(invadir.status === 403, 'mas é barrado ao tentar mexer nas vagas da 2ª Cia');
  ok(invadir.dados.message.includes('2ª Cia'), 'a mensagem diz de quem é a vaga');

  // E a escala da outra companhia continuou intacta depois do salvamento dele.
  const depois = (await api('GET', `/escala/dia/${diaOp}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinela.id);
  ok(
    depois.escalados.filter((e) => e.companhia === '2ª Cia').length === 1,
    'salvar a 1ª Cia não apagou o lançamento da 2ª Cia',
  );
  globalThis.__t1 = t1;
  globalThis.__t2 = t2;
  globalThis.__sentinelaId = sentinela.id;
}

// ═══════════════════════════ troca entre companhias com aceite dos dois lados
secao('Troca DIRETA: dois aceites e a confirmação do gerente');
{
  const t1 = globalThis.__t1;
  const t2 = globalThis.__t2;
  const sentinelaId = globalThis.__sentinelaId;

  // Acha um serviço da 1ª Cia e um da 2ª Cia, em dias diferentes.
  let servicoA = null;
  let servicoB = null;
  for (let i = 12; i <= 25 && (!servicoA || !servicoB); i++) {
    const dia = (await api('GET', `/escala/dia/${addDias(hoje(), i)}`)).dados;
    const sent = dia.funcoes.find((f) => f.funcaoId === sentinelaId);
    for (const e of sent.escalados) {
      if (!e.militarId) continue;
      if (!servicoA && e.companhia === '1ª Cia') servicoA = { ...e, data: dia.data };
      else if (!servicoB && e.companhia === '2ª Cia' && (!servicoA || dia.data !== servicoA.data)) {
        servicoB = { ...e, data: dia.data };
      }
    }
  }
  ok(!!servicoA && !!servicoB, `achei ${servicoA?.nomeGuerra} (1ª Cia) e ${servicoB?.nomeGuerra} (2ª Cia)`);

  const pedido = await api('POST', '/trocas', {
    escalacaoAId: servicoA.id,
    escalacaoBId: servicoB.id,
    justificativa: 'Os dois combinaram a troca por motivo particular.',
  }, t1);
  ok(pedido.status === 201, 'o sargenteante da 1ª Cia abre o pedido');
  ok(pedido.dados.tipo === 'DIRETA', 'com os dois serviços, é troca direta');
  ok(pedido.dados.status === 'PENDENTE', 'o pedido fica pendente, não aplica sozinho');
  ok(Array.isArray(pedido.dados.avisos), 'e o pedido volta com a lista de conferência');

  const naLista1 = (await api('GET', '/trocas', null, t1)).dados;
  ok(naLista1.length === 1 && naLista1[0].aguardandoVoce === false,
    'para quem pediu, não aparece como pendente de resposta dele');
  const naLista2 = (await api('GET', '/trocas', null, t2)).dados;
  ok(naLista2.length === 1 && naLista2[0].aguardandoVoce === true,
    'para o sargenteante da 2ª Cia, aparece aguardando resposta');

  const proprio = await api('PUT', `/trocas/${pedido.dados.id}/responder`, { aceitar: true }, t1);
  ok(proprio.status === 403, 'quem pediu não pode aceitar a própria troca pelo outro lado');

  // Primeiro degrau: o outro lado aceita e o pedido SOBE para o gerente.
  const aceite = await api('PUT', `/trocas/${pedido.dados.id}/responder`,
    { aceitar: true, resposta: 'De acordo.' }, t2);
  ok(aceite.status === 200, 'o outro lado aceita');
  ok(aceite.dados.status === 'AGUARDANDO_GERENTE',
    'e o pedido sobe para o gerente, com os dois aceites');
  ok(!!aceite.dados.aceiteOutroEm, 'o aceite do outro lado fica registrado');

  const aindaIgual = (await api('GET', `/escala/dia/${servicoA.data}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinelaId)
    .escalados.find((e) => e.id === servicoA.id);
  ok(aindaIgual.militarId === servicoA.militarId,
    'a escala ainda NÃO mudou: falta a confirmação do gerente');

  const porOperador = await api('PUT', `/trocas/${pedido.dados.id}/responder`, { aceitar: true }, t2);
  ok(porOperador.status === 403, 'e o operador não pode dar o aceite final');

  const naListaGerente = (await api('GET', '/trocas')).dados.find((t) => t.id === pedido.dados.id);
  ok(naListaGerente.aguardandoVoce === true, 'para o gerente, aparece aguardando ele');

  // Segundo degrau: o gerente confirma e a escala muda.
  const confirma = await api('PUT', `/trocas/${pedido.dados.id}/responder`,
    { aceitar: true, resposta: 'Confirmado.' });
  ok(confirma.dados.status === 'ACEITA', 'o gerente confirma e o pedido fica aceito');

  const diaA = (await api('GET', `/escala/dia/${servicoA.data}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinelaId);
  const novoA = diaA.escalados.find((e) => e.id === servicoA.id);
  ok(novoA.militarId === servicoB.militarId, 'no serviço da 1ª Cia agora está o militar da 2ª Cia');
  ok(novoA.militarFolgaId === servicoA.militarId,
    'e a folga continua contando para o titular original');

  const diaB = (await api('GET', `/escala/dia/${servicoB.data}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinelaId);
  const novoB = diaB.escalados.find((e) => e.id === servicoB.id);
  ok(novoB.militarId === servicoA.militarId, 'e o outro serviço ficou com o militar da 1ª Cia');
  ok(novoB.militarFolgaId === servicoB.militarId, 'com a folga no titular dele também');
  ok(novoB.travado === true, 'os dois lançamentos ficam travados contra a regeração');

  // Recusa em qualquer degrau encerra o pedido.
  const dia3 = (await api('GET', `/escala/dia/${addDias(hoje(), 26)}`)).dados;
  const sent3 = dia3.funcoes.find((f) => f.funcaoId === sentinelaId);
  const a3 = sent3.escalados.find((e) => e.militarId && e.companhia === '1ª Cia');
  const b3 = sent3.escalados.find((e) => e.militarId && e.companhia === '2ª Cia');
  if (a3 && b3) {
    const p3 = await api('POST', '/trocas', {
      escalacaoAId: a3.id, escalacaoBId: b3.id, justificativa: 'teste de recusa',
    }, t1);
    const r3 = await api('PUT', `/trocas/${p3.dados.id}/responder`,
      { aceitar: false, resposta: 'Não dá, ele está de serviço na Cia.' }, t2);
    ok(r3.dados.status === 'RECUSADA', 'a recusa é registrada com a justificativa');
    const conferir = (await api('GET', `/escala/dia/${dia3.data}`)).dados
      .funcoes.find((f) => f.funcaoId === sentinelaId);
    ok(
      conferir.escalados.find((e) => e.id === a3.id).militarId === a3.militarId,
      'e a escala não foi alterada pela recusa',
    );
  }

  // O gerente responde pelos dois lados: aplica na hora.
  const dia4 = (await api('GET', `/escala/dia/${addDias(hoje(), 27)}`)).dados;
  const sent4 = dia4.funcoes.find((f) => f.funcaoId === sentinelaId);
  const a4 = sent4.escalados.find((e) => e.militarId && e.companhia === '1ª Cia');
  const b4 = sent4.escalados.find((e) => e.militarId && e.companhia === '2ª Cia');
  if (a4 && b4) {
    const direto = await api('POST', '/trocas', {
      escalacaoAId: a4.id, escalacaoBId: b4.id, justificativa: 'Ajuste do gerente.',
    });
    ok(direto.dados.status === 'ACEITA', 'o gerente responde pelos dois lados e aplica na hora');
    const conferir = (await api('GET', `/escala/dia/${dia4.data}`)).dados
      .funcoes.find((f) => f.funcaoId === sentinelaId);
    const novo = conferir.escalados.find((e) => e.id === a4.id);
    ok(novo.militarId === b4.militarId, 'os militares trocaram de lugar');
    ok(novo.militarFolgaId === a4.militarId, 'e a folga ficou com o titular, sempre');
  }

  const passado = await api('POST', '/trocas', {
    escalacaoAId: servicoA.id, escalacaoBId: servicoB.id, justificativa: 'x',
  });
  ok(passado.status === 400 || passado.status === 201, 'pedidos inválidos não viram erro de servidor');
}

// ═════════════════════════════ troca SIMPLES: um assume o serviço do outro
secao('Troca SIMPLES: um militar assume o serviço, a folga fica com o titular');
{
  const t1 = globalThis.__t1;
  const sentinelaId = globalThis.__sentinelaId;

  // Um serviço da 1ª Cia e um militar da mesma companhia livre naquele dia.
  let alvo = null;
  let dia = null;
  for (let i = 15; i <= 28 && !alvo; i++) {
    const d = (await api('GET', `/escala/dia/${addDias(hoje(), i)}`)).dados;
    const sent = d.funcoes.find((f) => f.funcaoId === sentinelaId);
    const e = sent.escalados.find((x) => x.militarId && x.companhia === '1ª Cia' && !x.militarFolgaId);
    if (e) {
      alvo = e;
      dia = d;
    }
  }
  ok(!!alvo, `achei ${alvo?.nomeGuerra} de serviço em ${dia?.data}`);

  const livre = dia.candidatos.find(
    (c) => !c.jaEscaladoNoDia && !c.dispensado && c.companhia === '1ª Cia'
      && c.postoId === alvo.postoId && c.militarId !== alvo.militarId,
  );
  ok(!!livre, `e ${livre?.nomeGuerra} livre para assumir`);

  const pedido = await api('POST', '/trocas', {
    escalacaoAId: alvo.id,
    militarEntraId: livre.militarId,
    justificativa: 'Ele pediu para assumir o serviço.',
  }, t1);
  ok(pedido.status === 201, 'o sargenteante abre o pedido de troca simples');
  ok(pedido.dados.tipo === 'SIMPLES', 'sem segundo serviço, é troca simples');
  // Os dois militares são da companhia dele, na vaga dela: é trabalho dele, e
  // a troca entra na escala na hora, sem passar pelo gerente.
  ok(pedido.dados.status === 'ACEITA',
    'troca dentro da própria companhia é aplicada na hora, sem solicitação');

  const depois = (await api('GET', `/escala/dia/${dia.data}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinelaId)
    .escalados.find((e) => e.id === alvo.id);
  ok(depois.militarId === livre.militarId, `agora ${livre.nomeGuerra} aparece na escala`);
  ok(depois.militarFolgaId === alvo.militarId,
    `e a folga continua contando para ${alvo.nomeGuerra}, o titular`);
  ok(depois.travado === true, 'o lançamento fica travado contra a regeração');

  // Militar de OUTRA companhia assumindo: aí sim é pedido, com aceite do
  // sargenteante dela e confirmação do gerente.
  const t2 = globalThis.__t2;
  let alvo2 = null;
  let dia2 = null;
  for (let i = 29; i <= 40 && !alvo2; i++) {
    const d = (await api('GET', `/escala/dia/${addDias(hoje(), i)}`)).dados;
    const sent = d.funcoes.find((f) => f.funcaoId === sentinelaId);
    const e = (sent?.escalados ?? []).find(
      (x) => x.militarId && x.companhia === '1ª Cia' && !x.militarFolgaId,
    );
    if (e) {
      alvo2 = e;
      dia2 = d;
    }
  }
  const deFora = dia2?.candidatos.find(
    (c) => !c.jaEscaladoNoDia && !c.dispensado && c.companhia === '2ª Cia'
      && c.postoId === alvo2.postoId,
  );
  ok(!!alvo2 && !!deFora,
    `para a troca entre companhias: ${alvo2?.nomeGuerra} (1ª) e ${deFora?.nomeGuerra} (2ª)`);
  if (alvo2 && deFora) {
    const cruzado = await api('POST', '/trocas', {
      escalacaoAId: alvo2.id,
      militarEntraId: deFora.militarId,
      justificativa: 'A 2ª Cia topou ceder um militar.',
    }, t1);
    ok(cruzado.dados.status === 'PENDENTE',
      'militar de outra companhia: o pedido espera o aceite de lá');

    const paraT2 = (await api('GET', '/trocas', null, t2)).dados
      .find((t) => t.id === cruzado.dados.id);
    ok(paraT2?.aguardandoVoce === true,
      'e aparece para o sargenteante da 2ª Cia como pendente de resposta dele');

    const aceite2 = await api('PUT', `/trocas/${cruzado.dados.id}/responder`,
      { aceitar: true, resposta: 'Pode levar.' }, t2);
    ok(aceite2.dados.status === 'AGUARDANDO_GERENTE',
      'com o aceite dos dois lados, sobe para o gerente');

    const aindaNao = (await api('GET', `/escala/dia/${dia2.data}`)).dados
      .funcoes.find((f) => f.funcaoId === sentinelaId)
      .escalados.find((e) => e.id === alvo2.id);
    ok(aindaNao.militarId === alvo2.militarId, 'a escala ainda não mudou');

    const fim = await api('PUT', `/trocas/${cruzado.dados.id}/responder`, { aceitar: true });
    ok(fim.dados.status === 'ACEITA', 'o gerente confirma');
    const mudou = (await api('GET', `/escala/dia/${dia2.data}`)).dados
      .funcoes.find((f) => f.funcaoId === sentinelaId)
      .escalados.find((e) => e.id === alvo2.id);
    ok(mudou.militarId === deFora.militarId, `${deFora.nomeGuerra} assumiu o serviço`);
    ok(mudou.militarFolgaId === alvo2.militarId, 'e a folga ficou com o titular');
  }

  // Função que o operador NÃO edita: pedir é livre (é só um pedido), mas nada
  // entra na escala sem o gerente. É o que a aba de solicitações usa.
  const oficial = funcao('Oficial de Dia');
  let doOficial = null;
  let diaOficial = null;
  for (let i = 15; i <= 28 && !doOficial; i++) {
    const d = (await api('GET', `/escala/dia/${addDias(hoje(), i)}`)).dados;
    const f = d.funcoes.find((x) => x.funcaoId === oficial.id);
    const e = (f?.escalados ?? []).find((x) => x.militarId);
    if (e) {
      doOficial = e;
      diaOficial = d;
    }
  }
  ok(!!doOficial, `achei ${doOficial?.nomeGuerra} no Oficial de Dia em ${diaOficial?.data}`);
  if (doOficial) {
    const outroOficial = diaOficial.candidatos.find(
      (c) => c.postoId === doOficial.postoId && c.militarId !== doOficial.militarId
        && !c.jaEscaladoNoDia,
    );
    const pedidoLivre = await api('POST', '/trocas', {
      escalacaoAId: doOficial.id,
      militarEntraId: (outroOficial ?? diaOficial.candidatos[0]).militarId,
      justificativa: 'Pedido pela aba de solicitações: função que não é minha.',
    }, t1);
    ok(pedidoLivre.status === 201,
      `o operador PEDE troca em função que não edita (${pedidoLivre.status})`);
    ok(pedidoLivre.dados.status === 'PENDENTE', 'e o pedido fica pendente, sem aplicar nada');

    const intacto = (await api('GET', `/escala/dia/${diaOficial.data}`)).dados
      .funcoes.find((f) => f.funcaoId === oficial.id)
      .escalados.find((e) => e.id === doOficial.id);
    ok(intacto.militarId === doOficial.militarId, 'a escala não foi tocada pelo pedido');

    const semLado = await api('PUT', `/trocas/${pedidoLivre.dados.id}/responder`,
      { aceitar: true }, t1);
    ok(semLado.status === 403, 'e quem pediu não dá o próprio aceite');

    const peloGerente = await api('PUT', `/trocas/${pedidoLivre.dados.id}/responder`,
      { aceitar: true, resposta: 'Autorizado.' });
    ok(peloGerente.dados.status === 'ACEITA', 'o gerente confirma o pedido');
    const aplicado = (await api('GET', `/escala/dia/${diaOficial.data}`)).dados
      .funcoes.find((f) => f.funcaoId === oficial.id)
      .escalados.find((e) => e.id === doOficial.id);
    ok(aplicado.militarId === (outroOficial ?? diaOficial.candidatos[0]).militarId,
      'e aí sim a escala muda');
    ok(aplicado.militarFolgaId === doOficial.militarId, 'com a folga no titular');
  }
}

// ═══════════════════════════════════ Boletim Interno
secao('Copiar para o Boletim Interno');
{
  const dia = addDias(hoje(), 4);
  const bi = await api('GET', `/escala/bi/${dia}`);
  ok(bi.status === 200, 'o boletim do dia é gerado');
  ok(bi.dados.cabecalho.startsWith('PARA O DIA '), `cabeçalho: ${bi.dados.cabecalho}`);
  ok(/\((domingo|segunda|terça|quarta|quinta|sexta|sábado)/.test(bi.dados.cabecalho),
    'o cabeçalho traz o dia da semana por extenso');
  ok(bi.dados.texto.includes('INTERNA:'), 'tem a seção interna');
  // O rótulo do BI é cadastro, não texto fixo: vem da função.
  const rotuloOficial = funcao('Oficial de Dia').rotuloBI;
  ok(bi.dados.texto.includes(`- ${rotuloOficial}:`), 'usa o rótulo do boletim, não o nome da função');
  ok(!bi.dados.texto.includes('Oficial de Dia:'), 'o nome usado na escala não vaza para o boletim');

  // As linhas de sobreaviso saem mesmo sem ninguém.
  for (const r of ['Bombeiro Dia', 'Graduado de dia ao Rancho', 'Guarnição de serviço ao Rancho']) {
    ok(bi.dados.texto.includes(`- ${r}`), `linha de sobreaviso presente: ${r}`);
  }
  ok(!bi.dados.texto.includes('Anotador'), 'função marcada como oculta não sai no boletim');

  // Negrito: tudo menos posto e nome.
  ok(bi.dados.html.includes('<b>PARA O DIA'), 'cabeçalho em negrito no HTML');
  ok(bi.dados.html.includes(`<b>- ${rotuloOficial}:</b> `), 'rótulo em negrito e militar fora dele');

  // Relação de vários militares numa linha só.
  const rotuloSentinela = funcao('Sentinela').rotuloBI;
  const sentinela = bi.dados.secoes
    .flatMap((x) => x.linhas)
    .find((l) => l.rotulo === rotuloSentinela);
  ok(!!sentinela, `a sentinela sai como "${rotuloSentinela}"`);
  if (sentinela && sentinela.conteudo.includes(',')) {
    ok(sentinela.conteudo.includes(' e '), `vários militares ligados com "e": ${sentinela.conteudo}`);
  }

  // A tropa também consegue gerar, sem login.
  const pub = await api('GET', `/publico/bi/${dia}`, null, null);
  ok(pub.status === 200, 'a tela da tropa também gera o boletim, sem login');
  ok(pub.dados.cabecalho === bi.dados.cabecalho, 'mesmo cabeçalho');
}

// ═══════════════════════════════════ saída de militar transferido
secao('Militar transferido sai da escala sem apagar o histórico');
{
  const efetivo = (await api('GET', '/militares')).dados;
  const alvo = efetivo.find((m) => m.nomeGuerra === 'TOLEDO') ?? efetivo.find((m) => m.ativo);
  const servicos = [];
  for (let i = 0; i <= 20; i++) {
    const d = addDias(hoje(), i);
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    for (const f of dia.funcoes) {
      for (const e of f.escalados) if (e.militarId === alvo.id) servicos.push(d);
    }
  }
  ok(servicos.length > 0, `${alvo.nomeGuerra} tem ${servicos.length} serviço(s) na janela`);

  const apagar = await api('DELETE', `/militares/${alvo.id}`);
  ok(apagar.status === 400, 'excluir quem já tem histórico é recusado');
  ok(apagar.dados.message.includes('Tirar da escala'), 'e a mensagem aponta o caminho certo');

  const corte = addDias(hoje(), 10);
  const saida = await api('PUT', `/militares/${alvo.id}/saida`, {
    dataSaida: corte, limparFuturos: true, motivo: 'Transferido para outra OM',
  });
  ok(saida.status === 200, 'a saída foi registrada');
  ok(saida.dados.servicosFuturosApagados >= 0, `${saida.dados.servicosFuturosApagados} serviço(s) futuro(s) liberado(s)`);

  // O passado continua lá.
  const antesDoCorte = servicos.filter((d) => d < corte);
  let mantidos = 0;
  for (const d of antesDoCorte) {
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    if (dia.funcoes.some((f) => f.escalados.some((e) => e.militarId === alvo.id))) mantidos++;
  }
  ok(mantidos === antesDoCorte.length,
    `os ${antesDoCorte.length} serviço(s) anteriores ao corte ficaram intactos`);

  // E ele não volta a ser escalado.
  await api('POST', '/escala/aplicar');
  let depois = 0;
  for (let i = 0; i <= 25; i++) {
    const d = addDias(hoje(), i);
    if (d < corte) continue;
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    if (dia.funcoes.some((f) => f.escalados.some((e) => e.militarId === alvo.id))) depois++;
  }
  ok(depois === 0, 'depois de gerar de novo, ele não aparece em nenhum dia a partir da saída');

  const candidato = (await api('GET', `/escala/dia/${addDias(hoje(), 15)}`)).dados
    .candidatos.find((c) => c.militarId === alvo.id);
  ok(!candidato, 'ele também sumiu da lista de candidatos do dia');

  // Dá para desfazer.
  ok((await api('DELETE', `/militares/${alvo.id}/saida`)).status === 200, 'a saída pode ser desfeita');
  await api('PUT', `/militares/${alvo.id}/saida`, { dataSaida: corte, limparFuturos: false });
}

// ═══════════════════════════════════ recorte do que a tropa enxerga
secao('Brigada escolhe o que a tropa pode consultar');
{
  const tudo = (await api('GET', '/publico/escala', null, null)).dados;
  ok(tudo.meses.permitidos.length === 3, 'por padrão, três meses disponíveis');
  ok(!!tudo.semanaAtual, `a resposta indica a semana corrente (${tudo.semanaAtual})`);

  await api('PUT', '/config', { visibilidadePublica: 'SEMANA_ATUAL' });
  const semana = (await api('GET', '/publico/escala', null, null)).dados;
  const diasVisiveis = semana.semanas.flatMap((s) => s.dias).filter((d) => d.visivel);
  ok(diasVisiveis.length === 7, `só a semana corrente fica visível (${diasVisiveis.length} dias)`);
  ok(semana.janela.politica === 'SEMANA_ATUAL', 'a resposta informa a política em vigor');
  const foraDaSemana = semana.semanas.flatMap((s) => s.dias).filter((d) => !d.visivel);
  ok(
    foraDaSemana.every((d) => d.funcoes.every((f) => f.militares.length === 0)),
    'dia fora da janela não entrega nome nenhum',
  );
  const mesVizinho = await api('GET', `/publico/escala?mes=${addDias(hoje(), 40).slice(0, 7)}`, null, null);
  ok(mesVizinho.status === 400, 'e o mês seguinte deixa de ser consultável');

  await api('PUT', '/config', { visibilidadePublica: 'MES_ATUAL' });
  const mes = (await api('GET', '/publico/escala', null, null)).dados;
  ok(mes.meses.permitidos.length === 1, 'na política de mês, só o mês corrente');

  await api('PUT', '/config', {
    visibilidadePublica: 'PERIODO',
    visibilidadeInicio: hoje(),
    visibilidadeFim: addDias(hoje(), 6),
  });
  const periodo = (await api('GET', '/publico/escala', null, null)).dados;
  const visiveis = periodo.semanas.flatMap((s) => s.dias).filter((d) => d.visivel);
  // A tela mostra **um mês**: no fim do mês o período atravessa a virada e só a
  // parte dele que cai no mês mostrado aparece. O que o teste mede é que a
  // janela é respeitada dia a dia, não que sempre sobram sete.
  const dentroDoPeriodo = (d) => d.data >= hoje() && d.data <= addDias(hoje(), 6);
  const noMes = periodo.semanas.flatMap((s) => s.dias).filter(dentroDoPeriodo);
  ok(
    visiveis.length === noMes.length &&
      visiveis.every(dentroDoPeriodo) &&
      visiveis[0]?.data === hoje(),
    `o período específico é respeitado dia a dia (${visiveis.length} dia(s) no mês mostrado)`,
  );

  await api('PUT', '/config', { visibilidadePublica: 'TRES_MESES' });
  ok(
    (await api('GET', '/publico/escala', null, null)).dados.meses.permitidos.length === 3,
    'volta ao padrão de três meses',
  );
}

// ═══════════════════════════════════ feriados nacionais
secao('Feriados nacionais entram sozinhos e podem ser cancelados');
{
  const ano = Number(hoje().slice(0, 4));
  const natal = `${ano}-12-25`;
  const cal = (await api('GET', `/dias?inicio=${natal}&fim=${natal}`)).dados[0];
  ok(cal.tipo === 'VERMELHA', 'o Natal já vem como dia sem expediente');
  ok(cal.feriado === 'Natal', 'e o calendário diz qual é o feriado');
  ok(cal.excecao === false, 'sem precisar de cadastro manual nenhum');
  ok(cal.padrao === 'VERMELHA', 'o padrão do dia considera o feriado');

  const setembro = (await api('GET', `/dias?inicio=${ano}-09-07&fim=${ano}-09-07`)).dados[0];
  ok(setembro.feriado === 'Independência do Brasil', 'Sete de Setembro reconhecido');

  // Feriado móvel, calculado pela Páscoa, muda de data a cada ano.
  const proximo = ano + 1;
  const carnaval = (await api('GET', `/dias?inicio=${proximo}-01-01&fim=${proximo}-12-31`)).dados
    .filter((d) => d.feriado === 'Carnaval');
  ok(carnaval.length === 2, `o Carnaval de ${proximo} aparece em dois dias`);
  ok(carnaval.every((d) => d.feriadoMovel), 'marcados como feriado móvel');
  ok(carnaval.every((d) => d.tipo === 'VERMELHA'), 'e como dia sem expediente');

  // O brigada cancela um feriado marcando o dia com expediente.
  const cancelar = await api('PUT', `/dias/${natal}`, {
    tipo: 'PRETA', descricao: 'Expediente excepcional',
  });
  ok(cancelar.status === 200, 'o feriado pode ser cancelado');
  const depois = (await api('GET', `/dias?inicio=${natal}&fim=${natal}`)).dados[0];
  ok(depois.tipo === 'PRETA', 'o dia passa a ter expediente');
  ok(depois.feriado === 'Natal', 'mas o sistema continua sabendo que é feriado');
  ok(depois.feriadoCancelado === true, 'e marca que o feriado foi cancelado');

  await api('DELETE', `/dias/${natal}`);
  ok(
    (await api('GET', `/dias?inicio=${natal}&fim=${natal}`)).dados[0].tipo === 'VERMELHA',
    'removendo o cancelamento, o feriado volta a valer',
  );

  // Feriado municipal: o brigada cadastra à mão, do mesmo jeito.
  const municipal = `${ano}-08-15`;
  await api('PUT', `/dias/${municipal}`, { tipo: 'VERMELHA', descricao: 'Aniversário da cidade' });
  const m = (await api('GET', `/dias?inicio=${municipal}&fim=${municipal}`)).dados[0];
  ok(m.tipo === 'VERMELHA' && m.excecao, 'feriado municipal cadastrado à mão funciona igual');
  ok(m.feriado === null, 'e não se confunde com os nacionais');
  await api('DELETE', `/dias/${municipal}`);

  // Dá para desligar os nacionais de uma vez.
  await api('PUT', '/config', { feriadosNacionais: 'false' });
  const semFeriados = (await api('GET', `/dias?inicio=${natal}&fim=${natal}`)).dados[0];
  ok(semFeriados.feriado === null && semFeriados.tipo === 'PRETA',
    'desligando o parâmetro, o Natal volta a ser dia comum');
  await api('PUT', '/config', { feriadosNacionais: 'true' });
}

// ═══════════════ a quantidade é da função, não do posto
secao('Vagas com mais de um posto: a quantidade é da função');
{
  const sentinela = funcao('Sentinela');
  const sdEP = posto('Sd EP').id;
  const sdEV = posto('Sd EV').id;

  // Efetivo de Sd EV suficiente para a função ser preenchida só com eles.
  for (const nome of ['EVARISTO', 'EVALDO', 'EVANDRO', 'EVERTON']) {
    await api('POST', '/militares', { nomeGuerra: nome, postoId: sdEV, companhia: '3ª Cia' });
  }

  // Uma linha só, com 3 vagas que tanto Sd EP quanto Sd EV podem preencher.
  const mista = await api('PUT', `/funcoes/${sentinela.id}/vagas`, {
    vagas: [{ postoIds: [sdEP, sdEV], qtdPreta: 3, qtdVermelha: 3, qtdCorrida: 0, rotulo: 'Guarda' }],
  });
  ok(mista.status === 200, 'uma linha de vaga aceita vários postos elegíveis');
  ok(mista.dados.vagas.length === 1, 'continua sendo uma linha só');
  ok(mista.dados.vagas[0].postoIds.length === 2, 'com os dois postos marcados');
  ok(mista.dados.vagas[0].rotulo === 'Guarda', 'e guarda o nome que o brigada deu');

  const d = addDias(hoje(), 1);
  const diaMisto = (await api('GET', `/escala/dia/${d}`)).dados;
  const fMisto = diaMisto.funcoes.find((f) => f.funcaoId === sentinela.id);
  ok(fMisto.vagas.length === 1, 'a tela do dia mostra um grupo só');
  ok(fMisto.vagas[0].previsto === 3, 'com as 3 vagas da função');
  ok(/Sd E[PV] \/ Sd E[PV]/.test(fMisto.vagas[0].postoAbrev),
    `o grupo diz quem pode preencher: "${fMisto.vagas[0].postoAbrev}"`);
  const podem = new Set(fMisto.vagas[0].postoIds);
  ok(podem.has(sdEP) && podem.has(sdEV), 'os dois postos concorrem à mesma vaga');

  // Trocar o posto elegível muda QUEM tira, sem mexer na quantidade.
  await api('PUT', `/funcoes/${sentinela.id}/vagas`, {
    vagas: [{ postoIds: [sdEV], qtdPreta: 3, qtdVermelha: 3, qtdCorrida: 0 }],
  });
  await api('POST', '/escala/aplicar');
  const soEV = (await api('GET', `/escala/dia/${d}`)).dados;
  const escEV = soEV.funcoes.find((f) => f.funcaoId === sentinela.id).escalados.filter((e) => e.militarId);
  ok(escEV.length === 3, 'a quantidade seguiu sendo 3 depois de trocar o posto');
  ok(escEV.every((e) => e.postoId === sdEV), 'e agora só Sd EV tira o serviço');

  await api('PUT', `/funcoes/${sentinela.id}/vagas`, {
    vagas: [{ postoIds: [sdEP], qtdPreta: 3, qtdVermelha: 3, qtdCorrida: 0 }],
  });
  await api('POST', '/escala/aplicar');
  const soEP = (await api('GET', `/escala/dia/${d}`)).dados;
  const escEP = soEP.funcoes.find((f) => f.funcaoId === sentinela.id).escalados.filter((e) => e.militarId);
  ok(escEP.length === 3, 'trocando para Sd EP a quantidade continua 3');
  ok(escEP.every((e) => e.postoId === sdEP), 'e só Sd EP tira o serviço');

  // Vaga sem posto marcado não escala ninguém, mas também não dá erro.
  const semPosto = await api('PUT', `/funcoes/${sentinela.id}/vagas`, {
    vagas: [{ postoIds: [], qtdPreta: 3, qtdVermelha: 3, qtdCorrida: 0 }],
  });
  ok(semPosto.status === 200 && semPosto.dados.vagas.length === 0,
    'linha sem posto marcado é descartada ao salvar');

  await api('PUT', `/funcoes/${sentinela.id}/vagas`, {
    vagas: [{ postoIds: [sdEP], qtdPreta: 3, qtdVermelha: 3, qtdCorrida: 0 }],
  });
  await api('POST', '/escala/aplicar');
}

// ═══════════════ backup e restauração
secao('Backup SQL: gerar, baixar e restaurar');
{
  const resumo = await api('GET', '/manutencao/resumo');
  ok(resumo.status === 200, 'o resumo do backup responde ao gerente');
  ok(resumo.dados.militares > 0, `diz quantos militares vão no arquivo (${resumo.dados.militares})`);
  ok(/^escala-\d{4}-\d{2}-\d{2}\.sql$/.test(resumo.dados.sugestaoDeNome),
    `sugere um nome com a data: ${resumo.dados.sugestaoDeNome}`);

  // Sessão de operador própria: o tokenOp do outro bloco é local a ele.
  const op = await api('POST', '/auth/login', { login: 'sgt.1cia', senha: 'sargento123' });
  ok((await api('GET', '/manutencao/resumo', undefined, op.dados.token)).status === 403,
    'operador não tem acesso à manutenção');
  ok((await api('GET', '/manutencao/backup', undefined, null)).status === 401,
    'sem token não se baixa backup');

  // O download não é JSON, então vai de fetch cru.
  const baixado = await fetch(`${BASE}/manutencao/backup`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  ok(baixado.status === 200, 'o backup é gerado e entregue');
  ok(/attachment; filename="escala-\d{4}-\d{2}-\d{2}\.sql"/.test(
    baixado.headers.get('content-disposition') ?? ''), 'como arquivo para baixar');
  const sql = await baixado.text();
  ok(sql.includes('CREATE TABLE') && sql.includes('INSERT INTO'),
    `o arquivo tem a estrutura e os dados (${Math.round(sql.length / 1024)} kB)`);
  ok(sql.includes('`militar`') && sql.includes('`escalacao`'),
    'incluindo o efetivo e o histórico de escalações');
  ok(sql.includes('funcao_vaga_posto'), 'e os postos elegíveis de cada vaga');

  ok((await api('POST', '/manutencao/restaurar', { conteudo: sql, confirmar: false })).status === 400,
    'restaurar sem confirmar é recusado');
  ok((await api('POST', '/manutencao/restaurar',
    { conteudo: 'isto não é um backup', confirmar: true })).status === 400,
    'arquivo que não é backup é recusado');

  // Mexe no banco depois do backup e confere que a restauração desfaz a mexida.
  const antes = (await api('GET', '/militares')).dados.length;
  const novo = await api('POST', '/militares', {
    nomeGuerra: 'POSBACKUP', postoId: posto('Sd EP').id, companhia: '1ª Cia',
  });
  ok(novo.status === 201, 'um militar é cadastrado depois do backup');
  ok((await api('GET', '/militares')).dados.length === antes + 1, 'e o efetivo cresceu');

  const restaurou = await api('POST', '/manutencao/restaurar', { conteudo: sql, confirmar: true });
  ok(restaurou.status === 201 || restaurou.status === 200,
    `o backup é aceito de volta (${restaurou.dados?.militares ?? restaurou.status})`);
  const voltou = (await api('GET', '/militares')).dados;
  ok(voltou.length === antes, `a restauração voltou o efetivo ao retrato (${voltou.length})`);
  ok(!voltou.some((m) => m.nomeGuerra === 'POSBACKUP'),
    'quem entrou depois do backup não está mais lá');

  // O resto do banco também tem que voltar, não só o efetivo.
  const escalaDepois = (await api('GET', '/escala/status')).dados;
  ok(escalaDepois.escalacoesTrabalho > 0, 'a escala de trabalho voltou com o backup');
  const funcoesDepois = (await api('GET', '/funcoes')).dados;
  const sentDepois = funcoesDepois.find((f) => f.nome === 'Sentinela');
  ok((sentDepois.vagas[0]?.postoIds ?? []).length > 0,
    'e as vagas voltaram com os postos elegíveis');
}

// ═══════════════ serviço externo em dias marcados
secao('Serviço externo: só nos dias marcados');
{
  const externo = funcao('Sup Dia Gu');
  const sdEP = posto('Sd EP').id;
  await api('PUT', `/funcoes/${externo.id}/vagas`, {
    vagas: [{ postoIds: [sdEP], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
  });

  const d1 = addDias(hoje(), 3);
  const d2 = addDias(hoje(), 6);
  const livre = addDias(hoje(), 4);

  const marcou = await api('PUT', `/funcoes/${externo.id}/dias`, {
    somenteDiasMarcados: true, dias: [d1, d2],
  });
  ok(marcou.status === 200, 'o brigada marca os dias em que o serviço externo ocorre');
  ok((marcou.dados.dias ?? []).join(',') === [d1, d2].join(','),
    `as duas datas foram gravadas: ${(marcou.dados.dias ?? []).join(', ')}`);
  ok(marcou.dados.somenteDiasMarcados === true, 'e a função ficou marcada como eventual');

  ok((await api('PUT', `/funcoes/${externo.id}/dias`,
    { somenteDiasMarcados: true, dias: ['2026-02-30'] })).status === 400,
    'data que não existe no calendário é recusada');

  await api('POST', '/escala/aplicar');

  const escaladosEm = async (d) => {
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    const f = dia.funcoes.find((x) => x.funcaoId === externo.id);
    return { f, gente: f.escalados.filter((e) => e.militarId) };
  };

  const marcado = await escaladosEm(d1);
  ok(marcado.gente.length === 1, `no dia marcado ${d1} o serviço externo foi preenchido`);
  ok(marcado.f.ocorreHoje === true, 'e a tela do dia diz que ele ocorre');
  ok(marcado.f.vagas.length === 1, 'com a vaga prevista à vista');

  const vazio = await escaladosEm(livre);
  ok(vazio.gente.length === 0, `no dia ${livre}, não marcado, ninguém foi escalado`);
  ok(vazio.f.ocorreHoje === false, 'e a tela do dia diz que ele não ocorre hoje');
  ok(vazio.f.vagas.length === 0, 'sem oferecer vaga nenhuma');

  // A conferência não cobra vaga em aberto num dia em que o serviço não ocorre.
  const problemas = (await api('GET', '/escala/problemas')).dados;
  const cobrancas = problemas.vagasEmAberto.filter((v) => v.funcao === externo.nome);
  ok(!cobrancas.some((v) => v.data === livre),
    'o painel não cobra vaga em aberto num dia em que o serviço não ocorre');

  // Desligar devolve a função ao comportamento de todo dia.
  const desligou = await api('PUT', `/funcoes/${externo.id}/dias`,
    { somenteDiasMarcados: false, dias: [] });
  ok(desligou.status === 200 && desligou.dados.somenteDiasMarcados === false,
    'desmarcando a opção, a função volta a ser de todo dia');
  await api('POST', '/escala/aplicar');
  const voltou = await escaladosEm(livre);
  ok(voltou.gente.length === 1, 'e aí ela passa a ser escalada no dia que antes ficava vazio');

  // Limpa para não atrapalhar quem rodar depois.
  await api('PUT', `/funcoes/${externo.id}/vagas`, { vagas: [] });
  await api('POST', '/escala/aplicar');
}

// ═══════════════ mover militar de função no mesmo dia
secao('Trocar um militar de função no mesmo dia');
{
  // O brigada remaneja: quem estava no Cabo da Guarda passa para o Cabo de Dia
  // no mesmo dia. Como a unique é (data, militarId), apagar e inserir
  // intercalado por função estourava erro de banco em vez de salvar.
  const d = addDias(hoje(), 9);
  const cbGd = funcao('Cabo da Guarda');
  const cbDia = funcao('Cabo de Dia');
  const cb = posto('Cb').id;
  await api('PUT', `/funcoes/${cbGd.id}/vagas`,
    { vagas: [{ postoIds: [cb], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }] });
  await api('PUT', `/funcoes/${cbDia.id}/vagas`,
    { vagas: [{ postoIds: [cb], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }] });
  await api('POST', '/escala/aplicar');

  const antes = (await api('GET', `/escala/dia/${d}`)).dados;
  const naGuarda = antes.funcoes.find((f) => f.funcaoId === cbGd.id).escalados[0];
  const noDia = antes.funcoes.find((f) => f.funcaoId === cbDia.id).escalados[0];
  ok(!!naGuarda && !!noDia, `${naGuarda?.nomeGuerra} no Cb da Guarda e ${noDia?.nomeGuerra} no Cb de Dia`);

  // Troca os dois de lugar num único envio.
  const trocado = await api('PUT', `/escala/dia/${d}`, {
    funcoes: [
      { funcaoId: cbGd.id, lancamentos: [{ militarId: noDia.militarId }] },
      { funcaoId: cbDia.id, lancamentos: [{ militarId: naGuarda.militarId }] },
    ],
  });
  ok(trocado.status === 200, 'trocar dois militares de função no mesmo dia é aceito');
  const depois = (await api('GET', `/escala/dia/${d}`)).dados;
  ok(depois.funcoes.find((f) => f.funcaoId === cbGd.id).escalados[0]?.militarId === noDia.militarId,
    'quem estava no Cb de Dia assumiu o Cb da Guarda');
  ok(depois.funcoes.find((f) => f.funcaoId === cbDia.id).escalados[0]?.militarId === naGuarda.militarId,
    'e vice-versa');

  // Mover um só, para uma função que ele não ocupava, também tem de passar.
  const mover = await api('PUT', `/escala/dia/${d}`, {
    funcoes: [
      { funcaoId: cbGd.id, lancamentos: [] },
      { funcaoId: cbDia.id, lancamentos: [{ militarId: noDia.militarId }] },
    ],
  });
  ok(mover.status === 200, 'mover um militar de uma função para a outra é aceito');
  const fim = (await api('GET', `/escala/dia/${d}`)).dados;
  ok(fim.funcoes.find((f) => f.funcaoId === cbGd.id).escalados.length === 0,
    'a função de origem ficou vazia');
  ok(fim.funcoes.find((f) => f.funcaoId === cbDia.id).escalados[0]?.militarId === noDia.militarId,
    'e o militar está só na função de destino');
}

// ═══════════════ a restauração não pode envenenar a sessão
secao('Depois de restaurar, a aplicação continua gravando');
{
  const baixado = await fetch(`${BASE}/manutencao/backup`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const sql = await baixado.text();
  ok(!/SET\s+SQL_MODE/i.test(sql),
    'o backup não liga NO_AUTO_VALUE_ON_ZERO (grava id 0 nas inserções seguintes)');

  const r = await api('POST', '/manutencao/restaurar', { conteudo: sql, confirmar: true });
  ok(r.status === 201 || r.status === 200, 'o backup foi restaurado');

  // O teste de verdade: gravar logo depois, pela MESMA aplicação. Se a conexão
  // tiver voltado ao pool com sql_mode alterado, isto falha com erro 500.
  const d = addDias(hoje(), 10);
  const anotador = funcao('Anotador');
  const salvo = await api('PUT', `/escala/dia/${d}`, {
    funcoes: [{ funcaoId: anotador.id,
                lancamentos: [{ textoLivre: 'A Cargo da 2ª Cia', postoId: posto('Sd EP').id }] }],
  });
  ok(salvo.status === 200, 'gravar um dia logo após a restauração funciona');
  const lancado = salvo.dados?.funcoes?.find((f) => f.funcaoId === anotador.id)?.escalados?.[0];
  ok(!!lancado && lancado.id > 0,
    `a escalação recebeu id de verdade (${lancado?.id}) e não 0`);
}

// ═══════════════ documento semanal de previsão
secao('Previsão de Escala: o documento que o sargenteante assina');
{
  await api('PUT', '/config', {
    previsaoLinha1: 'MINISTÉRIO DA DEFESA',
    previsaoLinha3: '1º BATALHÃO DE EXEMPLO',
    previsaoDiaInicial: '4',
    previsaoNumero: '47',
    previsaoNumeroSemana: '2026-11-19',
    brigadaNome: 'FULANO - 1º Sgt',
    brigadaFuncao: 'Sargento-Brigada',
  });

  const doc = (await api('GET', '/publico/previsao-semanal?inicio=2026-11-19', null, null)).dados;
  ok(doc.inicio === '2026-11-19' && doc.fim === '2026-11-25', 'a semana vai de quinta a quarta');
  ok(doc.dias.length === 7, 'com sete colunas de dia');
  ok(doc.numero === 47, `a numeração sai da semana informada: NR ${doc.numero}`);
  ok(doc.brigadaNome === 'FULANO - 1º Sgt' && doc.brigadaFuncao === 'Sargento-Brigada',
    'o nome de quem assina vem dos parâmetros');
  ok(doc.cabecalho.includes('MINISTÉRIO DA DEFESA'), 'o cabeçalho do documento também');

  // A numeração anda sozinha para as semanas vizinhas.
  const prox = (await api('GET', '/publico/previsao-semanal?inicio=2026-11-26', null, null)).dados;
  const ant = (await api('GET', '/publico/previsao-semanal?inicio=2026-11-12', null, null)).dados;
  ok(prox.numero === 48 && ant.numero === 46,
    `semana seguinte NR ${prox.numero} e anterior NR ${ant.numero}, sem reconfigurar`);

  // Sem data, abre na semana corrente — a que contém hoje.
  const corrente = (await api('GET', '/publico/previsao-semanal', null, null)).dados;
  ok(corrente.inicio <= hoje() && hoje() <= corrente.fim,
    `sem parâmetro, abre na semana de hoje (${corrente.inicio} a ${corrente.fim})`);
  const d = new Date(corrente.inicio + 'T00:00:00Z').getUTCDay();
  ok(d === 4, 'e ela começa na quinta-feira, como manda o parâmetro');

  // A troca sai no formato do documento: titular fora, quem tira entre parênteses.
  const dia = corrente.dias[0].data;
  const sent = funcao('Sentinela');
  const visao = (await api('GET', `/escala/dia/${dia}`)).dados;
  const livres = visao.candidatos.filter((c) => c.postoId === posto('Sd EP').id && !c.jaEscaladoNoDia).slice(0, 2);
  if (livres.length === 2) {
    await api('PUT', `/escala/dia/${dia}`, {
      funcoes: [{ funcaoId: sent.id, lancamentos: [
        { militarId: livres[1].militarId, militarFolgaId: livres[0].militarId },
      ] }],
    });
    await api('POST', '/escala/publicar');
    const comTroca = (await api('GET', `/publico/previsao-semanal?inicio=${corrente.inicio}`, null, null)).dados;
    const linha = comTroca.servicos.find((s) => s.funcaoId === sent.id);
    const cel = linha.celulas[0].find((c) => c.substituto);
    ok(!!cel, 'a troca aparece no documento');
    ok(cel.titular.includes(livres[0].nomeGuerra),
      `o titular da folga sai em cima (${cel?.titular})`);
    ok(cel.substituto.includes(livres[1].nomeGuerra),
      `e quem tira o serviço entre parênteses (${cel?.substituto})`);
  }

  // Função tirada da previsão some do documento.
  await api('PUT', `/funcoes/${sent.id}`,
    { nome: sent.nome, sistema: sent.sistema, naPrevisao: false });
  const sem = (await api('GET', '/publico/previsao-semanal', null, null)).dados;
  ok(!sem.servicos.some((s) => s.funcaoId === sent.id),
    'função marcada como fora da previsão não sai no documento');
  await api('PUT', `/funcoes/${sent.id}`,
    { nome: sent.nome, sistema: sent.sistema, naPrevisao: true });

  // A numeração recomeça no ano novo: a previsão cuja quinta-feira já cai em
  // 2027 é a nº 1, sem ninguém ter de reconfigurar em janeiro.
  const virada = [
    ['2026-12-24', 52],
    ['2026-12-31', 53],
    ['2027-01-07', 1],
    ['2027-01-14', 2],
    ['2028-01-06', 1],
  ];
  for (const [ini, esperado] of virada) {
    const d = (await api('GET', `/publico/previsao-semanal?inicio=${ini}`, null, null)).dados;
    ok(d.numero === esperado, `${ini} é a NR ${d.numero} (esperado ${esperado})`);
  }

  ok((await api('GET', '/publico/previsao-semanal?inicio=2026-13-40', null, null)).status === 400,
    'data inválida é recusada');
}

// ═══════════════ aguardar apresentação
secao('Aguardar apresentação: volta um dia depois de se apresentar');
{
  const sent = funcao('Sentinela');
  const sdEP = posto('Sd EP').id;
  await api('PUT', `/funcoes/${sent.id}/vagas`,
    { vagas: [{ postoIds: [sdEP], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }] });

  // Escolhe uma quinta-feira à frente, para a folga acabar na sexta e a
  // apresentação cair na segunda — o exemplo do brigada.
  let sexta = addDias(hoje(), 5);
  while (new Date(sexta + 'T00:00:00Z').getUTCDay() !== 5) sexta = addDias(sexta, 1);
  const terca = addDias(sexta, -3);
  const sabado = addDias(sexta, 1);
  const segunda = addDias(sexta, 3);
  const tercaSeguinte = addDias(sexta, 4);

  const alvo = (await api('GET', '/militares')).dados.find((m) => m.postoId === sdEP && m.ativo);
  const criada = await api('POST', '/dispensas', {
    militarId: alvo.id, dataInicio: terca, dataFim: sexta,
    motivo: 'folga', aguardaApresentacao: true,
  });
  ok(criada.status === 201, `${alvo.nomeGuerra} retirado de ${terca} a ${sexta}, aguardando apresentação`);
  ok(criada.dados.aguardaApresentacao === true, 'a marcação foi gravada');

  // Na tela do dia: dispensado no sábado e na segunda; livre na terça seguinte.
  const estaDispensado = async (d) =>
    (await api('GET', `/escala/dia/${d}`)).dados.candidatos
      .find((c) => c.militarId === alvo.id)?.dispensado;
  ok((await estaDispensado(sabado)) === true,
    `no sábado ${sabado} ele ainda está fora (a folga acabou na sexta)`);
  ok((await estaDispensado(segunda)) === true,
    `na segunda ${segunda}, dia em que se apresenta, continua fora`);
  ok((await estaDispensado(tercaSeguinte)) === false,
    `e na terça ${tercaSeguinte} está liberado`);

  const motivo = (await api('GET', `/escala/dia/${segunda}`)).dados.candidatos
    .find((c) => c.militarId === alvo.id)?.motivoDispensa ?? '';
  ok(motivo.includes(segunda), `o motivo informa o dia da apresentação: "${motivo}"`);

  // E a geração respeita: ele não entra entre o fim da folga e a apresentação.
  const diasDaApresentacao = [sabado, addDias(sexta, 2), segunda];
  await limparEscalacoes(alvo.id, diasDaApresentacao);
  await api('POST', '/escala/aplicar');
  for (const d of diasDaApresentacao) {
    const nele = (await api('GET', `/escala/dia/${d}`)).dados
      .funcoes.flatMap((f) => f.escalados).some((e) => e.militarId === alvo.id);
    ok(!nele, `a geração não o escala em ${d}`);
  }

  // Sem a marcação, ele volta já no dia seguinte ao fim.
  await api('PUT', `/dispensas/${criada.dados.id}`, {
    militarId: alvo.id, dataInicio: terca, dataFim: sexta,
    motivo: 'folga', aguardaApresentacao: false,
  });
  ok((await estaDispensado(sabado)) === false,
    'desmarcada a apresentação, ele volta no sábado');

  await api('DELETE', `/dispensas/${criada.dados.id}`);
  await api('PUT', `/funcoes/${sent.id}/vagas`, { vagas: [] });
  await api('POST', '/escala/aplicar');
}

// ═══════════════ serviço desligado não conta como "serviço que o militar tira"
secao('Serviço desligado sai da lista de serviços do militar');
{
  // Mesma regra que a tela usa para a coluna "serviços que pode tirar": o que
  // está desligado não entra, senão o brigada lê que o militar concorre a algo
  // em que ele não entra.
  const aux = funcao('Aux Cb Gd');
  const cb = posto('Cb').id;
  await api('PUT', `/funcoes/${aux.id}/vagas`,
    { vagas: [{ postoIds: [cb], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }] });

  // Ligado: ocorre e é cobrado.
  await api('PUT', `/funcoes/${aux.id}/dias`, { somenteDiasMarcados: false, dias: [] });
  await api('PUT', `/funcoes/${aux.id}/periodos`, { periodos: [] });
  const d = addDias(hoje(), 4);
  let dia = (await api('GET', `/escala/dia/${d}`)).dados;
  let f = dia.funcoes.find((x) => x.funcaoId === aux.id);
  ok(f.ocorreHoje === true && f.vagas.length === 1,
    'com a função ligada, o dia mostra a vaga');

  // Desligado por "só em dias marcados" sem nenhum dia: não ocorre e não cobra.
  await api('PUT', `/funcoes/${aux.id}/dias`, { somenteDiasMarcados: true, dias: [] });
  await api('POST', '/escala/aplicar');
  dia = (await api('GET', `/escala/dia/${d}`)).dados;
  f = dia.funcoes.find((x) => x.funcaoId === aux.id);
  ok(f.ocorreHoje === false && f.vagas.length === 0 && f.escalados.length === 0,
    'desligada, não ocorre, não oferece vaga e não escala ninguém');
  const probs = (await api('GET', '/escala/problemas')).dados;
  ok(!probs.vagasEmAberto.some((v) => v.funcao === aux.nome),
    'e não é cobrada como vaga em aberto em nenhum dia');

  // Com o período do curso, volta a ocorrer só lá.
  const cursoDe = addDias(hoje(), 10);
  const cursoAte = addDias(hoje(), 17);
  await api('PUT', `/funcoes/${aux.id}/periodos`, {
    periodos: [{ tipo: 'SOMENTE', dataInicio: cursoDe, dataFim: cursoAte, motivo: 'curso de cabos' }],
  });
  await api('POST', '/escala/aplicar');
  const noCurso = (await api('GET', `/escala/dia/${addDias(hoje(), 12)}`)).dados
    .funcoes.find((x) => x.funcaoId === aux.id);
  const foraDoCurso = (await api('GET', `/escala/dia/${d}`)).dados
    .funcoes.find((x) => x.funcaoId === aux.id);
  ok(noCurso.ocorreHoje === true && noCurso.escalados.length === 1,
    'dentro do período do curso ela volta e é preenchida');
  ok(foraDoCurso.ocorreHoje === false,
    'e fora do curso continua desligada, sem precisar mexer na vaga');

  await api('PUT', `/funcoes/${aux.id}/periodos`, { periodos: [] });
  await api('PUT', `/funcoes/${aux.id}/vagas`, { vagas: [] });
  await api('PUT', `/funcoes/${aux.id}/dias`, { somenteDiasMarcados: false, dias: [] });
  await api('POST', '/escala/aplicar');
}

// ═══════════════ períodos que ligam e desligam o serviço
secao('Períodos: suspender um serviço e serviço que só existe em certas épocas');
{
  const cbGd = funcao('Cabo da Guarda');
  const aux = funcao('Aux Cb Gd');
  const cb = posto('Cb').id;
  for (const f of [cbGd, aux]) {
    await api('PUT', `/funcoes/${f.id}/vagas`,
      { vagas: [{ postoIds: [cb], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }] });
  }

  // Suspender o Cabo da Guarda por uma semana.
  const de = addDias(hoje(), 3);
  const ate = addDias(hoje(), 9);
  const sus = await api('PUT', `/funcoes/${cbGd.id}/periodos`, {
    periodos: [{ tipo: 'SUSPENSO', dataInicio: de, dataFim: ate, motivo: 'Op PERSEU' }],
  });
  ok(sus.status === 200, 'o brigada suspende um serviço por um período');
  ok(sus.dados.periodos.length === 1 && sus.dados.periodos[0].tipo === 'SUSPENSO',
    'o período foi gravado');

  // Só existe em época de curso: período SOMENTE no Aux Cb Gd.
  const cursoDe = addDias(hoje(), 5);
  const cursoAte = addDias(hoje(), 12);
  await api('PUT', `/funcoes/${aux.id}/periodos`, {
    periodos: [{ tipo: 'SOMENTE', dataInicio: cursoDe, dataFim: cursoAte, motivo: 'curso de cabos' }],
  });
  await api('POST', '/escala/aplicar');

  const vazio = (d) => api('GET', `/escala/dia/${d}`);
  const dentroSus = (await vazio(addDias(hoje(), 5))).dados;
  const foraSus = (await vazio(addDias(hoje(), 1))).dados;
  const fCbDentro = dentroSus.funcoes.find((f) => f.funcaoId === cbGd.id);
  const fCbFora = foraSus.funcoes.find((f) => f.funcaoId === cbGd.id);
  ok(fCbDentro.ocorreHoje === false && fCbDentro.escalados.length === 0,
    'no período suspenso o Cabo da Guarda não é escalado');
  ok(fCbFora.ocorreHoje === true && fCbFora.escalados.length === 1,
    'fora dele, segue normal');

  const fAuxDentro = dentroSus.funcoes.find((f) => f.funcaoId === aux.id);
  const fAuxFora = foraSus.funcoes.find((f) => f.funcaoId === aux.id);
  ok(fAuxDentro.escalados.length === 1, 'o Aux Cb Gd é escalado dentro do período do curso');
  ok(fAuxFora.ocorreHoje === false && fAuxFora.escalados.length === 0,
    'e fora do curso ele não existe');

  // A conferência não cobra nenhum dos dois fora do que vale.
  const probs = (await api('GET', '/escala/problemas')).dados;
  ok(!probs.vagasEmAberto.some((v) => v.funcao === cbGd.nome && v.data >= de && v.data <= ate),
    'o painel não cobra vaga em aberto no período suspenso');
  ok(!probs.vagasEmAberto.some((v) => v.funcao === aux.nome && v.data < cursoDe),
    'nem o serviço que só existe em curso, fora dele');

  ok((await api('PUT', `/funcoes/${cbGd.id}/periodos`,
    { periodos: [{ tipo: 'SUSPENSO', dataInicio: ate, dataFim: de }] })).status === 400,
    'período que termina antes de começar é recusado');

  // Limpa para não atrapalhar os blocos seguintes.
  await api('PUT', `/funcoes/${cbGd.id}/periodos`, { periodos: [] });
  await api('PUT', `/funcoes/${aux.id}/periodos`, { periodos: [] });
  await api('PUT', `/funcoes/${aux.id}/vagas`, { vagas: [] });
  await api('POST', '/escala/aplicar');
}

// ═══════════════ alterações excepcionais
secao('Alterações excepcionais: quem concorre, em que escala e em que dias');
{
  const cbDia = funcao('Cabo de Dia');
  const sent = funcao('Sentinela');
  const cb = posto('Cb').id;
  const sdEP = posto('Sd EP').id;
  await api('PUT', `/funcoes/${cbDia.id}/vagas`,
    { vagas: [{ postoIds: [cb], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }] });
  await api('PUT', `/funcoes/${sent.id}/vagas`,
    { vagas: [{ postoIds: [sdEP], qtdPreta: 2, qtdVermelha: 2, qtdCorrida: 0 }] });

  // --- Validações de borda
  ok((await api('POST', '/alteracoes', { tipo: 'PROIBE', dataInicio: hoje(), dias: 5 })).status === 400,
    'sem militar e sem posto é recusado');
  ok((await api('POST', '/alteracoes', {
    tipo: 'PROIBE', militarId: mil('ALVES').id, postoId: cb, dataInicio: hoje(), dias: 5,
  })).status === 400, 'militar e posto ao mesmo tempo é recusado');
  ok((await api('POST', '/alteracoes', {
    tipo: 'PERMITE', postoId: sdEP, dataInicio: hoje(), dias: 5,
  })).status === 400, 'liberar sem dizer o serviço é recusado');
  ok((await api('POST', '/alteracoes', {
    tipo: 'PROIBE', militarId: mil('ALVES').id, dataInicio: hoje(),
    dias: 5, diasSemana: [0, 1, 2, 3, 4, 5, 6],
  })).status === 400, 'marcar os sete dias da semana é recusado');
  ok((await api('POST', '/alteracoes', {
    tipo: 'PROIBE', militarId: mil('ALVES').id, dataInicio: hoje(),
  })).status === 400, 'sem prazo, sem dias e sem data final é recusado');

  // --- PERMITE por posto: falta cabo e os soldados passam a tirar Cabo de Dia
  const de = addDias(hoje(), 2);
  const ate = addDias(hoje(), 16);
  const porPosto = await api('POST', '/alteracoes', {
    tipo: 'PERMITE', postoId: sdEP, funcaoId: cbDia.id,
    dataInicio: de, dataFim: ate, motivo: 'falta de cabo no Natal',
  });
  ok(porPosto.status === 201, 'os soldados, como posto, passam a poder tirar Cabo de Dia');
  ok(porPosto.dados.postoId === sdEP && porPosto.dados.militarId === null,
    'a alteração é do posto inteiro, não de um militar');

  const dentro = addDias(hoje(), 3);
  const candidatos = (await api('GET', `/escala/dia/${dentro}`)).dados.candidatos;
  const soldados = candidatos.filter((c) => c.postoId === sdEP);
  ok(soldados.length > 1, `${soldados.length} soldados no efetivo`);
  ok(soldados.every((c) => (c.funcoesAutorizadas ?? []).includes(cbDia.id)),
    'e TODOS eles aparecem liberados para o Cabo de Dia, não apenas um');

  const fora = addDias(hoje(), 40);
  const foraDoPeriodo = (await api('GET', `/escala/dia/${fora}`)).dados.candidatos
    .filter((c) => c.postoId === sdEP);
  ok(foraDoPeriodo.every((c) => !(c.funcoesAutorizadas ?? []).includes(cbDia.id)),
    'fora do período, nenhum soldado está liberado');

  // --- PROIBE por escala: militar que só concorre na preta
  const soPreta = mil('BRITO');
  ok((await api('POST', '/alteracoes', {
    tipo: 'PROIBE', militarId: soPreta.id, escalas: ['VERMELHA', 'CORRIDA'],
    dataInicio: hoje(), semPrazo: true, motivo: 'só concorre na preta',
  })).status === 201, `${soPreta.nomeGuerra} passa a concorrer só na preta`);

  const janelaDeDias = [];
  for (let i = 0; i <= 25; i++) janelaDeDias.push(addDias(hoje(), i));
  await limparEscalacoes(soPreta.id, janelaDeDias);
  await api('POST', '/escala/aplicar');
  const janela = (await api('GET', `/escala/problemas`)).dados;
  const diasVermelhos = [];
  const vermelhosComEle = [];
  for (const d of janelaDeDias) {
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    if (dia.dia.tipo !== 'VERMELHA') continue;
    diasVermelhos.push(d);
    if (dia.funcoes.flatMap((f) => f.escalados).some((e) => e.militarId === soPreta.id)) {
      vermelhosComEle.push(d);
    }
  }
  ok(diasVermelhos.length > 0, `${diasVermelhos.length} dias de escala vermelha na janela`);
  ok(
    vermelhosComEle.length === 0,
    vermelhosComEle.length
      ? `${soPreta.nomeGuerra} apareceu em ${vermelhosComEle.join(', ')}, que é vermelha`
      : `${soPreta.nomeGuerra} não apareceu em nenhum dos ${diasVermelhos.length} dias vermelhos`,
  );

  // --- PROIBE por dia da semana: curso de segunda a quinta, em lote
  const turma = (await api('GET', '/militares')).dados
    .filter((m) => m.postoId === sdEP && m.ativo).slice(0, 3).map((m) => m.id);
  const lote = await api('POST', '/alteracoes/lote', {
    militarIds: turma, tipo: 'PROIBE', diasSemana: [1, 2, 3, 4],
    dataInicio: hoje(), dias: 30, motivo: 'curso de segunda a quinta',
  });
  ok(lote.status === 201 && lote.dados.criadas === 3,
    `${lote.dados?.criadas} alterações lançadas de uma vez para a turma`);

  const todas = (await api('GET', '/alteracoes')).dados;
  const daTurma = todas.filter((a) => turma.includes(a.militarId ?? -1) && a.diasSemana.length === 4);
  ok(daTurma.length === 3, 'as três constam na lista, uma por militar');
  ok(daTurma.every((a) => a.diasSemana.join(',') === '1,2,3,4'), 'de segunda a quinta');

  await api('POST', '/escala/aplicar');
  // A geração não escala ninguém da turma de segunda a quinta. O que foi
  // travado à mão antes continua lá — e por isso a conferência tem de acusar.
  let geradoEmDiaProibido = null;
  let manuais = 0;
  for (let i = 0; i <= 25; i++) {
    const d = addDias(hoje(), i);
    const ds = new Date(d + 'T00:00:00Z').getUTCDay();
    if (![1, 2, 3, 4].includes(ds)) continue;
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    for (const f of dia.funcoes) {
      for (const e of f.escalados) {
        if (!turma.includes(e.militarId)) continue;
        if (e.origem === 'AUTO') geradoEmDiaProibido ??= `${d} ${f.nome}`;
        else manuais++;
      }
    }
  }
  ok(
    !geradoEmDiaProibido,
    `a geração não põe ninguém da turma de segunda a quinta${geradoEmDiaProibido ? ' — furou em ' + geradoEmDiaProibido : ''}`,
  );

  const conf = (await api('GET', '/escala/problemas')).dados;
  ok(Array.isArray(conf.impedidos), 'a conferência tem a lista de impedidos');
  if (manuais > 0) {
    ok(conf.impedidos.length >= manuais,
      `e acusa os ${manuais} lançamento(s) manual(is) que a restrição não permite`);
  } else {
    ok(conf.impedidos.length === 0, 'e está vazia, porque nada fura a restrição');
  }

  // --- Remoção em lote desfaz o lançamento
  const rem = await api('POST', '/alteracoes/remover-lote', { ids: daTurma.map((a) => a.id) });
  ok(rem.status === 201 && rem.dados.removidas === 3, 'as três podem ser removidas de uma vez');

  // Limpa o resto para os blocos seguintes.
  for (const a of (await api('GET', '/alteracoes')).dados) {
    await api('DELETE', `/alteracoes/${a.id}`);
  }
  await api('PUT', `/funcoes/${cbDia.id}/vagas`, { vagas: [] });
  await api('POST', '/escala/aplicar');
}

// ═══════════════ trocas em vigor e pendências
secao('Trocas em vigor e aviso de pendências');
{
  const sent = funcao('Sentinela');
  const sdEP = posto('Sd EP').id;
  await api('PUT', `/funcoes/${sent.id}/vagas`,
    { vagas: [{ postoIds: [sdEP], qtdPreta: 2, qtdVermelha: 2, qtdCorrida: 0 }] });
  await api('POST', '/escala/aplicar');

  const d = addDias(hoje(), 7);
  const visao = (await api('GET', `/escala/dia/${d}`)).dados;
  const escalados = visao.funcoes.find((f) => f.funcaoId === sent.id).escalados;
  const substituto = visao.candidatos.find(
    (c) => c.postoId === sdEP && !c.jaEscaladoNoDia && !c.dispensado,
  );

  // Troca lançada direto no dia: não cria pedido nenhum.
  await api('PUT', `/escala/dia/${d}`, {
    funcoes: [{ funcaoId: sent.id, lancamentos: [
      { militarId: substituto.militarId, militarFolgaId: escalados[0].militarId },
      { militarId: escalados[1].militarId },
    ] }],
  });

  const vigor = (await api('GET', '/trocas/em-vigor')).dados;
  const achada = vigor.find((t) => t.data === d);
  ok(!!achada, 'troca lançada direto na edição do dia aparece em "em vigor"');
  ok(achada.quemTira.includes(substituto.nomeGuerra),
    `quem tira: ${achada?.quemTira}`);
  ok(achada.titular.includes(escalados[0].nomeGuerra),
    `folga conta para: ${achada?.titular}`);
  ok(achada.origem === 'MANUAL', 'marcada como lançada à mão');

  // Nos pedidos, essa troca não existe — era o ponto cego.
  const pedidos = (await api('GET', '/trocas')).dados;
  ok(!pedidos.some((t) => t.escalacaoA?.data === d && t.status === 'ACEITA'),
    'e não aparece como pedido, porque pedido não houve');

  // Desfazer devolve a folga a quem está escalado.
  ok((await api('DELETE', `/trocas/em-vigor/${achada.escalacaoId}`)).status === 200,
    'a troca pode ser desfeita');
  ok(!(await api('GET', '/trocas/em-vigor')).dados.some((t) => t.escalacaoId === achada.escalacaoId),
    'e sai da lista');

  // Aviso de pendências para o menu.
  const antes = (await api('GET', '/solicitacoes/pendencias')).dados;
  const nova = await api('POST', '/solicitacoes', {
    descricao: 'Teste do aviso de pendências no menu',
  });
  ok(nova.status === 201, 'uma solicitação é aberta');
  const depois = (await api('GET', '/solicitacoes/pendencias')).dados;
  ok(depois.solicitacoes === antes.solicitacoes + 1,
    `o contador do menu subiu de ${antes.solicitacoes} para ${depois.solicitacoes}`);
}

// ═══════════════════════════════════════ permissões por usuário
secao('O brigada escolhe o que cada usuário pode usar');
{
  const catalogo = (await api('GET', '/usuarios/permissoes')).dados;
  ok(catalogo.permissoes.length === 17, `o catálogo traz ${catalogo.permissoes.length} funcionalidades`);
  ok(
    catalogo.permissoes.every((p) => p.chave && p.rotulo && p.ajuda),
    'cada uma com chave, rótulo e explicação para a tela de usuários',
  );
  ok(catalogo.padraoOperador.includes('ESCALA_DIA'), 'o padrão do operador inclui a escala do dia');
  ok(!catalogo.padraoOperador.includes('BACKUP'), 'e não inclui o backup');

  // Usuário sem lista: continua com o padrão, como era antes de existir permissão.
  const antigo = await api('POST', '/usuarios', {
    login: 'sgt.semlista', nome: 'Sargenteante de antes', senha: 'sargento123',
    papel: 'OPERADOR', funcaoIds: [funcao('Sentinela').id],
  });
  ok(antigo.status === 201, 'um usuário salvo sem lista de funcionalidades');
  const tokAntigo = (await api('POST', '/auth/login',
    { login: 'sgt.semlista', senha: 'sargento123' })).dados.token;
  const diaQualquer = addDias(hoje(), 9);
  ok((await api('GET', `/escala/dia/${diaQualquer}`, null, tokAntigo)).status === 200,
    'abre a escala do dia (estava no padrão)');
  ok((await api('GET', '/manutencao/resumo', null, tokAntigo)).status === 403,
    'e não alcança o backup, que não estava');

  // Usuário calibrado: só baixar a escala.
  const so = await api('POST', '/usuarios', {
    login: 'sgt.sobaixa', nome: 'Só consulta', senha: 'sargento123',
    papel: 'OPERADOR', permissoes: ['BAIXAR_ESCALA'],
  });
  ok(so.status === 201, 'um usuário criado só com "Baixar escala"');
  ok(so.dados.permissoes?.join() === 'BAIXAR_ESCALA', 'a lista foi gravada como pedido');
  const sessaoSo = await api('POST', '/auth/login', { login: 'sgt.sobaixa', senha: 'sargento123' });
  ok(sessaoSo.dados.usuario.permissoes.join() === 'BAIXAR_ESCALA',
    'o login devolve as permissões, que é o que monta o menu dele');
  const tokSo = sessaoSo.dados.token;
  const inicio = hoje();
  const fim = addDias(hoje(), 3);
  const baixa = await fetch(`${BASE}/escala/baixar?inicio=${inicio}&fim=${fim}`,
    { headers: { Authorization: `Bearer ${tokSo}` } });
  ok(baixa.status === 200, 'ele baixa o .xlsx');
  ok((await api('GET', `/escala/dia/${diaQualquer}`, null, tokSo)).status === 403,
    'mas a escala do dia, que é padrão, está fechada para ele');
  const recusa = await api('PUT', `/escala/dia/${diaQualquer}`, { funcoes: [] }, tokSo);
  ok(recusa.status === 403, 'e lançar no dia também');
  ok(
    (recusa.dados?.message ?? '').includes('Escala do dia'),
    `a recusa diz qual tela falta: "${recusa.dados?.message ?? ''}"`,
  );

  // O gerente usa tudo, independentemente do que esteja gravado.
  const eu = (await api('GET', '/auth/eu')).dados;
  ok(eu.permissoes.length === 17, `o gerente recebe as ${eu.permissoes.length} funcionalidades`);

  // Delegar a tela de usuários não pode virar escada para virar gerente.
  const gestor = await api('POST', '/usuarios', {
    login: 'sgt.usuarios', nome: 'Gerencia usuários', senha: 'sargento123',
    papel: 'OPERADOR', permissoes: ['USUARIOS', 'ESCALA_DIA'],
  });
  ok(gestor.status === 201, 'um operador com a tela de usuários liberada');
  const tokGestor = (await api('POST', '/auth/login',
    { login: 'sgt.usuarios', senha: 'sargento123' })).dados.token;
  ok((await api('GET', '/usuarios', null, tokGestor)).status === 200, 'ele abre a lista de usuários');
  const virarGerente = await api('POST', '/usuarios', {
    login: 'sgt.golpe', nome: 'Tentativa', senha: 'sargento123', papel: 'ADMIN',
  }, tokGestor);
  ok(virarGerente.status === 403, 'mas não cria gerente');
  const darBackup = await api('POST', '/usuarios', {
    login: 'sgt.golpe2', nome: 'Tentativa', senha: 'sargento123',
    papel: 'OPERADOR', permissoes: ['BACKUP'],
  }, tokGestor);
  ok(darBackup.status === 403, 'nem libera para outro o que ele mesmo não tem');
  const permitido = await api('POST', '/usuarios', {
    login: 'sgt.ok', nome: 'Criado pelo gestor', senha: 'sargento123',
    papel: 'OPERADOR', permissoes: ['ESCALA_DIA'],
  }, tokGestor);
  ok(permitido.status === 201, 'o que ele usa, ele pode repassar');

  // Revogar tem efeito na requisição seguinte, sem precisar sair e entrar.
  ok((await api('PUT', `/usuarios/${so.dados.id}`, {
    login: 'sgt.sobaixa', nome: 'Só consulta', papel: 'OPERADOR', permissoes: ['ESCALA_DIA'],
  })).status === 200, 'o brigada troca a funcionalidade do usuário');
  const depoisDaTroca = await fetch(`${BASE}/escala/baixar?inicio=${inicio}&fim=${fim}`,
    { headers: { Authorization: `Bearer ${tokSo}` } });
  ok(depoisDaTroca.status === 403, 'o token antigo já não baixa mais a escala');
  ok((await api('GET', `/escala/dia/${diaQualquer}`, null, tokSo)).status === 200,
    'e passa a abrir a escala do dia, com o mesmo token');
}

// ═══════════════════════════ escala de cada militar, pelo sargenteante
secao('O sargenteante define a escala dos militares da companhia dele');
{
  const todos = (await api('GET', '/militares/escala')).dados;
  ok(Array.isArray(todos) && todos.length > 0, `o gerente vê os ${todos.length} militares ativos`);
  ok(
    todos.every((m) => m.sistemaEscala === null),
    'e por padrão todos seguem a escala do serviço',
  );

  const daPrimeira = todos.filter((m) => m.companhia === '1ª Cia');
  const daSegunda = todos.filter((m) => m.companhia === '2ª Cia');
  ok(daPrimeira.length > 0 && daSegunda.length > 0,
    `1ª Cia: ${daPrimeira.length}, 2ª Cia: ${daSegunda.length}`);

  // O sargenteante responde pelos SOLDADOS da companhia dele: de cabo para
  // cima quem altera é o gerente, e é isso que a lista dele reflete.
  const soldadosDaPrimeira = daPrimeira.filter(
    (m) => m.postoAbrev.startsWith('Sd') || m.postoAbrev.startsWith('Al'),
  );
  const tokenCia = (await api('POST', '/auth/login',
    { login: 'sgt.1cia', senha: 'sargento123' })).dados.token;
  const minha = (await api('GET', '/militares/escala', null, tokenCia)).dados;
  ok(minha.length === soldadosDaPrimeira.length,
    `o sargenteante da 1ª Cia vê só os ${minha.length} soldados dela`);
  ok(
    minha.every((m) => m.companhia === '1ª Cia'),
    'nenhum militar de outra companhia aparece para ele',
  );
  ok(
    !minha.some((m) => m.postoAbrev === 'Cb' || m.postoAbrev.includes('Sgt')),
    'e nenhum cabo ou sargento, que são do gerente',
  );

  const alvo = soldadosDaPrimeira[0];
  const mudou = await api('PUT', `/militares/${alvo.id}/escala`,
    { sistemaEscala: 'CORRIDA' }, tokenCia);
  ok(mudou.status === 200, `${alvo.nomeGuerra} passou para escala corrida`);
  ok(mudou.dados.sistemaEscala === 'CORRIDA', 'e a escolha foi gravada');

  const deFora = await api('PUT', `/militares/${daSegunda[0].id}/escala`,
    { sistemaEscala: 'CORRIDA' }, tokenCia);
  ok(deFora.status === 403, 'militar de outra companhia é recusado');
  ok(
    (deFora.dados?.message ?? '').includes(daSegunda[0].nomeGuerra),
    `a recusa diz de quem se trata: "${deFora.dados?.message ?? ''}"`,
  );

  // A escolha vale na geração: o serviço dele passa a zerar a conta corrida.
  const antes = (await api('GET', '/militares/folgas')).dados.find((m) => m.id === alvo.id);
  await api('POST', '/escala/aplicar');
  const servicos = [];
  for (let i = 0; i <= 20; i++) {
    const d = addDias(hoje(), i);
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    for (const f of dia.funcoes) {
      if (f.escalados.some((e) => e.militarId === alvo.id)) servicos.push(d);
    }
  }
  if (servicos.length) {
    // A folga é contada numa data de referência: o primeiro serviço dele está
    // no futuro, então a conferência pede uma referência depois dele.
    const depoisDoPrimeiro = addDias(servicos[0], 1);
    const depois = (await api('GET', `/militares/folgas?referencia=${depoisDoPrimeiro}`)).dados
      .find((m) => m.id === alvo.id);
    ok(
      depois.folgas.CORRIDA.ultimoZero === servicos[0],
      `o serviço de ${servicos[0]} zerou a conta corrida dele (${depois.folgas.CORRIDA.ultimoZero})`,
    );
    // O que importa é que o serviço dele NÃO zerou as outras duas contas. Comparar
    // com o valor anterior falhava por outro motivo legítimo: ao passar para
    // corrida ele sai dos serviços futuros de preta/vermelha, e a regeração
    // move a data daquelas contas para trás.
    ok(
      depois.folgas.PRETA.ultimoZero !== servicos[0] &&
        depois.folgas.VERMELHA.ultimoZero !== servicos[0],
      'e não mexeu nas contas preta e vermelha dele',
    );
  } else {
    ok(true, 'ele não foi escalado na janela — nada a conferir na folga');
  }

  // Voltar ao padrão é uma opção, não um caminho sem volta.
  const voltou = await api('PUT', `/militares/${alvo.id}/escala`,
    { sistemaEscala: null }, tokenCia);
  ok(voltou.status === 200 && voltou.dados.sistemaEscala === null,
    'e dá para voltar a seguir a escala do serviço');
}

// ═══════════════════ cota por companhia e por dia da semana + exceção de data
secao('A divisão por companhia muda de um dia para o outro');
{
  const sentinela = funcao('Sentinela');
  const postoSd = posto('Sd EP').id;

  // As companhias precisam ter militares DO POSTO da vaga: uma companhia só de
  // graduados receberia cota e a vaga ficaria em aberto — correto, mas não é o
  // que este bloco quer medir.
  const efetivo = (await api('GET', '/militares')).dados.filter(
    (m) => m.postoId === postoSd && m.ativo && m.companhia,
  );
  const porCia = new Map();
  for (const m of efetivo) porCia.set(m.companhia, (porCia.get(m.companhia) ?? 0) + 1);
  const comSd = [...porCia.entries()].sort((a, b) => b[1] - a[1]);
  ok(comSd.length >= 2, `${comSd.length} companhias com ${posto('Sd EP').abreviacao}: ${comSd.map(([c, n]) => `${c}(${n})`).join(', ')}`);
  const ciaA = { nome: comSd[0][0] };
  const ciaB = { nome: comSd[1][0] };
  // Segunda e quarta da 1ª; terça e quinta da 2ª; ninguém no resto.
  const gravou = await api('PUT', `/funcoes/${sentinela.id}/vagas`, {
    vagas: [
      { postoIds: [postoSd], companhia: ciaA.nome, diasSemana: [1, 3], qtd: 1,
        qtdPreta: 0, qtdVermelha: 0, qtdCorrida: 0 },
      { postoIds: [postoSd], companhia: ciaB.nome, diasSemana: [2, 4], qtd: 1,
        qtdPreta: 0, qtdVermelha: 0, qtdCorrida: 0 },
    ],
  });
  ok(gravou.status === 200, 'as cotas por dia da semana foram gravadas');
  const lidas = gravou.dados.vagas;
  ok(lidas.length === 2, 'duas linhas, uma por companhia');
  ok(
    lidas.every((v) => Array.isArray(v.diasSemana) && v.diasSemana.every((d) => typeof d === 'number')),
    'os dias voltam como número, não como texto',
  );

  // O previsto do dia tem de bater com a cota daquele dia da semana.
  const previstoEm = async (data) => {
    const dia = (await api('GET', `/escala/dia/${data}`)).dados;
    const f = dia.funcoes.find((x) => x.funcaoId === sentinela.id);
    return (f?.vagas ?? [])
      .filter((v) => v.previsto > 0)
      .map((v) => `${v.companhia || 'geral'}=${v.previsto}`)
      .sort()
      .join(' ');
  };
  const proxima = (dia) => {
    for (let i = 1; i <= 14; i++) {
      const d = addDias(hoje(), i);
      if (diaDaSemanaDe(d) === dia) return d;
    }
    return null;
  };
  const segunda = proxima(1);
  const terca = proxima(2);
  const sabado = proxima(6);
  ok((await previstoEm(segunda)).includes(`${ciaA.nome}=1`), `segunda ${segunda}: previsto da ${ciaA.nome}`);
  ok(!(await previstoEm(segunda)).includes(`${ciaB.nome}=1`), `e nada da ${ciaB.nome} na segunda`);
  ok((await previstoEm(terca)).includes(`${ciaB.nome}=1`), `terça ${terca}: previsto da ${ciaB.nome}`);
  ok((await previstoEm(sabado)) === '', `sábado ${sabado}: nenhuma vaga de sentinela`);

  // A geração respeita: quem entra é da companhia do dia.
  await api('POST', '/escala/aplicar');
  const deQuemEm = async (data) => {
    const dia = (await api('GET', `/escala/dia/${data}`)).dados;
    const f = dia.funcoes.find((x) => x.funcaoId === sentinela.id);
    return (f?.escalados ?? []).map((e) => e.companhia).filter(Boolean);
  };
  /**
   * O que a GERAÇÃO pôs no dia, sem o que foi lançado à mão.
   *
   * Blocos anteriores lançam serviço à mão em dias relativos a hoje, e a
   * geração preserva o manual — então, conforme o dia da semana em que o teste
   * roda, um desses lançamentos cai no dia conferido aqui. O que este bloco
   * mede é a cota, e cota é sobre o que a geração distribui.
   */
  const geradoEm = async (data) => {
    const dia = (await api('GET', `/escala/dia/${data}`)).dados;
    const f = dia.funcoes.find((x) => x.funcaoId === sentinela.id);
    return (f?.escalados ?? [])
      .filter((e) => e.origem === 'AUTO' && !e.travado)
      .map((e) => e.companhia)
      .filter(Boolean);
  };
  const naSegunda = await geradoEm(segunda);
  const naTerca = await geradoEm(terca);
  ok(naSegunda.length === 1 && naSegunda[0] === ciaA.nome,
    `na segunda entrou a ${ciaA.nome} (${naSegunda.join() || 'ninguém'})`);
  ok(naTerca.length === 1 && naTerca[0] === ciaB.nome,
    `na terça entrou a ${ciaB.nome} (${naTerca.join() || 'ninguém'})`);
  ok((await geradoEm(sabado)).length === 0, 'e no sábado a geração não põe sentinela');

  const problemas = (await api('GET', '/escala/problemas')).dados;
  ok(
    !problemas.vagasEmAberto.some((v) => v.funcao === 'Sentinela' && v.data === sabado),
    'dia sem cota não entra como vaga em aberto',
  );

  // --- exceção de um dia vence o padrão
  const semana = proxima(3); // quarta, dia da 1ª Cia
  const exc = await api('PUT', `/funcoes/${sentinela.id}/excecoes`, {
    companhia: ciaB.nome, data: semana, qtd: 2, motivo: 'Exercício da 1ª',
  });
  ok(exc.status === 200, `exceção lançada para ${semana}`);
  const zero = await api('PUT', `/funcoes/${sentinela.id}/excecoes`, {
    companhia: ciaA.nome, data: semana, qtd: 0, motivo: 'Exercício da 1ª',
  });
  ok(zero.status === 200, 'e a 1ª Cia zerada no mesmo dia');

  const previstoNaQuarta = await previstoEm(semana);
  ok(previstoNaQuarta.includes(`${ciaB.nome}=2`), `na quarta a ${ciaB.nome} passa a 2`);
  ok(!previstoNaQuarta.includes(`${ciaA.nome}=1`), `e a ${ciaA.nome} sai do dia`);

  await api('POST', '/escala/aplicar');
  const naQuarta = await geradoEm(semana);
  ok(naQuarta.length === 2 && naQuarta.every((c) => c === ciaB.nome),
    `a geração põe 2 da ${ciaB.nome} na quarta (${naQuarta.join() || 'ninguém'})`);

  const outraQuarta = addDias(semana, 7);
  const naOutra = await geradoEm(outraQuarta);
  ok(naOutra.length === 1 && naOutra[0] === ciaA.nome,
    `e a quarta seguinte volta ao padrão: ${naOutra.join() || 'ninguém'}`);

  const lista = (await api('GET', `/funcoes/${sentinela.id}/excecoes`)).dados;
  ok(lista.length === 2, 'as duas exceções aparecem na lista');
  ok((await api('DELETE', `/funcoes/excecoes/${lista[0].id}`)).status === 200, 'e podem ser removidas');
}

// ═════════════ o escopo do sargenteante vale em TODAS as telas de edição
secao('Função liberada limita o operador em toda tela, não só na Escala do dia');
{
  const sentinela = funcao('Sentinela');
  const oficial = funcao('Oficial de Dia');

  // Um sargenteante com UMA função liberada e nenhuma companhia.
  const criado = await api('POST', '/usuarios', {
    login: 'sgt.soplantao', nome: 'Só sentinela', senha: 'sargento123',
    papel: 'OPERADOR', funcaoIds: [sentinela.id],
  });
  ok(criado.status === 201, 'operador criado com só a Sentinela liberada');
  const tok = (await api('POST', '/auth/login',
    { login: 'sgt.soplantao', senha: 'sargento123' })).dados.token;

  const dia = addDias(hoje(), 6);
  const doDia = (await api('GET', `/escala/dia/${dia}`, null, tok)).dados;
  const podem = doDia.funcoes.filter((f) => f.podeEditar).map((f) => f.nome);
  ok(podem.join() === 'Sentinela', `na Escala do dia ele só edita: ${podem.join(', ') || 'nada'}`);

  // O furo relatado: pela Visualização geral ele mexia em qualquer serviço.
  // Hoje o bloco daquele serviço nem chega na tela dele — e o servidor recusa
  // de todo jeito, que é a proteção que importa.
  const visao = (await api('GET', `/visao-geral?mes=${dia.slice(0, 7)}`, null, tok)).dados;
  ok(
    !visao.funcoes.some((f) => f.funcaoId === oficial.id),
    'na Visualização geral dele, o bloco do Oficial de Dia não aparece',
  );
  const blocoSentinela = visao.funcoes.find((f) => f.funcaoId === sentinela.id);
  ok(
    !!blocoSentinela && blocoSentinela.militares.some((m) => m.podeEditar),
    'e as células da Sentinela são editáveis',
  );
  ok(
    visao.funcoes.every((f) => f.militares.every((m) => m.podeEditar)),
    'toda linha que aparece para ele é editável',
  );

  const qualquerMilitar = (await api('GET', '/militares')).dados.find((m) => m.ativo);
  const tentouOficial = await api('PUT', '/visao-geral/celula', {
    data: dia, funcaoId: oficial.id, militarId: qualquerMilitar.id, escalado: true,
  }, tok);
  ok(
    tentouOficial.status === 400 || tentouOficial.status === 403,
    `e o servidor recusa a gravação no Oficial de Dia (${tentouOficial.status})`,
  );

  // E a Escala do dia continua barrando, como já barrava.
  const pelaTela = await api('PUT', `/escala/dia/${dia}`, {
    funcoes: [{ funcaoId: oficial.id, lancamentos: [] }],
  }, tok);
  ok(pelaTela.status === 403, 'a Escala do dia também recusa a função não liberada');

  // Na função dele, ele mexe — num militar que esteja LIVRE naquele dia:
  // ninguém tira dois serviços no mesmo dia, e essa recusa é outra regra.
  const indiceDoDia = visao.dias.findIndex((d) => d.data === dia);
  const naDele = (blocoSentinela?.militares ?? []).find((m) => {
    const c = m.celulas[indiceDoDia];
    return m.podeEditar && c && !c.escalado && !c.outraFuncao && !c.naoOcorre && !c.proibido;
  });
  ok(!!naDele, 'há militar livre na Sentinela nesse dia para o teste');
  if (naDele) {
    const ligou = await api('PUT', '/visao-geral/celula', {
      data: dia, funcaoId: sentinela.id, militarId: naDele.militarId, escalado: true,
    }, tok);
    ok(ligou.status === 200, 'e na Sentinela a gravação dele passa');
    await api('PUT', '/visao-geral/celula', {
      data: dia, funcaoId: sentinela.id, militarId: naDele.militarId, escalado: false,
    }, tok);
  }
}

// ══════ o recorte de companhia vale na Visualização geral (furo relatado)
secao('Visualização geral: o operador não mexe em militar de outra companhia');
{
  // O sargenteante da 1ª Cia, com Sentinela liberada — a mesma função em que a
  // 2ª Cia também tem vagas. O furo era aqui: a planilha do mês olhava a
  // companhia da VAGA e, não achando, liberava a célula de qualquer militar.
  const t1 = globalThis.__t1;
  const sentinelaId = globalThis.__sentinelaId;
  const mes = addDias(hoje(), 20).slice(0, 7);
  const visao = (await api('GET', `/visao-geral?mes=${mes}`, null, t1)).dados;
  const bloco = visao.funcoes.find((f) => f.funcaoId === sentinelaId);
  ok(!!bloco, 'a Sentinela aparece na planilha do mês para ele');

  const militares = (await api('GET', '/militares')).dados;
  const porId = new Map(militares.map((m) => [m.id, m]));
  const daDele = bloco.militares.filter(
    (m) => (porId.get(m.militarId)?.companhia ?? '') === '1ª Cia',
  );
  ok(daDele.length === bloco.militares.length && daDele.length > 0,
    `as ${daDele.length} linhas do bloco são todas da 1ª Cia`);
  ok(bloco.militares.every((m) => m.podeEditar), 'e todas editáveis por ele');

  // A proteção que importa é a do servidor: militar de outra companhia vem da
  // lista de efetivo, não da planilha dele, e a gravação é recusada.
  const dia = addDias(hoje(), 20);
  const alheio = militares.find((m) => m.ativo && m.companhia === '2ª Cia');
  ok(!!alheio, `${alheio?.nomeGuerra} é da 2ª Cia`);
  const tentou = await api('PUT', '/visao-geral/celula', {
    data: dia, funcaoId: sentinelaId, militarId: alheio.id, escalado: true,
  }, t1);
  ok(tentou.status === 403,
    `o servidor recusa a gravação em militar de outra companhia (${tentou.status})`);
  ok((tentou.dados?.message ?? '').includes(alheio.nomeGuerra),
    `e a recusa diz de quem se trata: "${tentou.dados?.message ?? ''}"`);

  // Retirar também é edição: o furo deixava o operador apagar serviço alheio.
  const retirar = await api('PUT', '/visao-geral/celula', {
    data: dia, funcaoId: sentinelaId, militarId: alheio.id, escalado: false,
  }, t1);
  ok(retirar.status === 403, 'nem para retirar da escala');

  // Folga é correção de contagem, do gerente. No editor em lote a linha é
  // pulada com aviso, em vez de derrubar o salvamento inteiro.
  const lote = await api('PUT', '/visao-geral/dia', {
    data: dia,
    funcaoId: sentinelaId,
    linhas: [{ militarId: daDele[0].militarId, folga: 3 }],
  }, t1);
  ok(lote.status === 200 && lote.dados.folgasGravadas === 0,
    'o operador não grava folga pelo editor do dia');
  ok((lote.dados.avisos ?? []).some((a) => a.includes('gerente')),
    `e o aviso diz por quê: "${(lote.dados.avisos ?? [])[0] ?? ''}"`);

  // E a planilha do gerente continua inteira: ele edita todo mundo.
  const doGerente = (await api('GET', `/visao-geral?mes=${mes}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinelaId);
  ok(doGerente.militares.every((m) => m.podeEditar), 'para o gerente, toda célula é editável');
  ok(
    doGerente.militares.length > bloco.militares.length,
    `e ele vê os ${doGerente.militares.length} militares do bloco, não só os ${bloco.militares.length} de uma companhia`,
  );
}

// ═══════════════════════════════ rendição: dois militares no mesmo serviço
secao('Rendição: quem assume no meio do serviço e de quem é a folga');
{
  const dia = addDias(hoje(), 14);
  await api('POST', '/escala/aplicar');
  const antes = (await api('GET', `/escala/dia/${dia}`)).dados;
  const bloco = antes.funcoes.find(
    (f) => f.contaFolga && f.escalados.some((e) => e.militarId),
  );
  ok(!!bloco, `há serviço lançado em ${dia} para render`);
  const titular = bloco.escalados.find((e) => e.militarId);

  // Quem rende precisa estar livre no dia e ser do mesmo posto da vaga.
  const livre = antes.candidatos.find(
    (c) => !c.jaEscaladoNoDia && !c.dispensado && c.postoId === titular.postoId
      && c.militarId !== titular.militarId,
  );
  ok(!!livre, `e ${livre?.nomeGuerra ?? 'ninguém'} está livre para render`);

  const folgasDe = async (id, referencia) =>
    (await api('GET', `/militares/folgas?referencia=${referencia}`)).dados
      .find((m) => m.id === id).folgas;
  // A referência é o PRÓPRIO dia: serviço posterior venceria a comparação, já
  // que folga é a data do último serviço.
  const antesLivre = await folgasDe(livre.militarId, dia);

  const gravar = (folgaRendicao) =>
    api('PUT', `/escala/dia/${dia}`, {
      funcoes: [
        {
          funcaoId: bloco.funcaoId,
          companhia: titular.companhia || undefined,
          lancamentos: bloco.escalados
            .filter((e) => (e.companhia || '') === (titular.companhia || ''))
            .map((e) => ({
              militarId: e.militarId,
              textoLivre: e.textoLivre ?? null,
              militarFolgaId: e.militarFolgaId ?? null,
              zeraFolga: e.zeraFolga,
              ...(e.militarId === titular.militarId
                ? { militarRendicaoId: livre.militarId, folgaRendicao }
                : {}),
            })),
        },
      ],
    });

  // --- folga só para o titular (padrão)
  const soTitular = await gravar('TITULAR');
  ok(soTitular.status === 200, 'rendição lançada com a folga no titular');
  const comRendicao = soTitular.dados.funcoes
    .find((f) => f.funcaoId === bloco.funcaoId)
    .escalados.find((e) => e.militarId === titular.militarId);
  ok(comRendicao.militarRendicaoId === livre.militarId,
    `a escala guarda quem rendeu: ${comRendicao.nomeRendicao}`);
  ok(comRendicao.folgaRendicao === 'TITULAR', 'e para quem a folga conta');

  const tipo = comRendicao.tipoEscala;
  ok(
    (await folgasDe(livre.militarId, dia))[tipo].ultimoZero === antesLivre[tipo].ultimoZero,
    `com a folga no titular, a conta de ${livre.nomeGuerra} não é mexida`,
  );
  ok(
    (await folgasDe(titular.militarId, dia))[tipo].ultimoZero === dia,
    `e a de ${titular.nomeGuerra} conta do dia do serviço`,
  );

  // --- folga para os dois
  ok((await gravar('AMBOS')).status === 200, 'a folga pode ir para os dois');
  ok((await folgasDe(livre.militarId, dia))[tipo].ultimoZero === dia,
    `a folga de ${livre.nomeGuerra} passou a contar de ${dia}`);
  ok((await folgasDe(titular.militarId, dia))[tipo].ultimoZero === dia,
    `e a de ${titular.nomeGuerra} também`);

  // --- folga só para quem rendeu
  ok((await gravar('RENDICAO')).status === 200, 'a folga pode ir só para quem rendeu');
  const titularAgora = (await folgasDe(titular.militarId, dia))[tipo].ultimoZero;
  ok(
    titularAgora === null || titularAgora < dia,
    `aí o serviço deixa de contar para ${titular.nomeGuerra} (último zero: ${titularAgora})`,
  );
  ok((await folgasDe(livre.militarId, dia))[tipo].ultimoZero === dia,
    `e passa a contar só para ${livre.nomeGuerra}`);

  // Quem rendeu está ocupado: não pode pegar outro serviço no mesmo dia.
  const doDia = (await api('GET', `/escala/dia/${dia}`)).dados;
  const dele = doDia.candidatos.find((c) => c.militarId === livre.militarId);
  ok(dele?.jaEscaladoNoDia === true, `${livre.nomeGuerra} consta como já escalado no dia`);

  const outra = doDia.funcoes.find(
    (f) => f.funcaoId !== bloco.funcaoId && f.podeEditar && f.contaFolga,
  );
  if (outra) {
    const conflito = await api('PUT', `/escala/dia/${dia}`, {
      funcoes: [{ funcaoId: outra.funcaoId, lancamentos: [{ militarId: livre.militarId, zeraFolga: true }] }],
    });
    ok(conflito.status === 400,
      `e pôr quem rendeu em outro serviço no mesmo dia é recusado (${conflito.status})`);
  }

  // Render a si mesmo não é rendição.
  const auto = await api('PUT', `/escala/dia/${dia}`, {
    funcoes: [
      {
        funcaoId: bloco.funcaoId,
        companhia: titular.companhia || undefined,
        lancamentos: [
          {
            militarId: titular.militarId,
            militarRendicaoId: titular.militarId,
            folgaRendicao: 'AMBOS',
            zeraFolga: true,
          },
        ],
      },
    ],
  });
  ok(auto.status === 400, 'render o próprio serviço é recusado');

  // A tropa vê os dois nomes.
  await api('POST', '/escala/publicar');
  const publica = (await api('GET', `/publico/escala?mes=${dia.slice(0, 7)}`)).dados;
  const naTropa = publica.semanas
    .flatMap((sm) => sm.dias)
    .find((d) => d.data === dia)
    ?.funcoes.flatMap((f) => f.militares)
    .find((m) => m.militarId === titular.militarId);
  ok(!!naTropa, 'o serviço aparece na tela da tropa');
  ok(
    naTropa?.rendidoPor === livre.nomeGuerra,
    `e com o nome de quem rendeu: ${naTropa?.rendidoPor ?? '(vazio)'}`,
  );
}

// ══════════════════════ cota do DIA: a tela da semana e o lote de cotas
secao('Cota por dia: cada dia da semana pode ter uma divisão diferente');
{
  const sentinela = funcao('Sentinela');
  const postoSd = posto('Sd EP').id;
  const efetivo = (await api('GET', '/militares')).dados.filter(
    (m) => m.postoId === postoSd && m.ativo && m.companhia,
  );
  const porCia = new Map();
  for (const m of efetivo) porCia.set(m.companhia, (porCia.get(m.companhia) ?? 0) + 1);
  const comSd = [...porCia.entries()].sort((a, b) => b[1] - a[1]);
  const ciaA = comSd[0][0];
  const ciaB = comSd[1][0];

  // Padrão: 1 de cada, todo dia. É ele que carrega os postos elegíveis.
  ok((await api('PUT', `/funcoes/${sentinela.id}/vagas`, {
    vagas: [
      { postoIds: [postoSd], companhia: ciaA, qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
      { postoIds: [postoSd], companhia: ciaB, qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 },
    ],
  })).status === 200, 'padrão do serviço gravado: 1 de cada companhia');

  // A semana que o brigada está vendo: segunda a quarta com divisões diferentes.
  const seg = (() => {
    for (let i = 1; i <= 14; i++) {
      const d = addDias(hoje(), i);
      if (diaDaSemanaDe(d) === 1) return d;
    }
    return null;
  })();
  const ter = addDias(seg, 1);
  const qua = addDias(seg, 2);

  const lote = await api('PUT', `/funcoes/${sentinela.id}/excecoes/lote`, {
    excecoes: [
      { companhia: ciaA, data: seg, qtd: 2 },
      { companhia: ciaB, data: seg, qtd: 0 },
      { companhia: ciaA, data: ter, qtd: 0 },
      { companhia: ciaB, data: ter, qtd: 2 },
      // Quarta igual ao padrão: não precisa virar cota de dia.
      { companhia: ciaA, data: qua, qtd: 1 },
      { companhia: ciaB, data: qua, qtd: 1 },
    ],
  });
  ok(lote.status === 200, 'as cotas da semana foram gravadas de uma vez');
  ok(lote.dados.gravadas === 4,
    `${lote.dados.gravadas} cotas de dia gravadas (as iguais ao padrão não viram exceção)`);

  // Só as da semana: a função pode ter cotas de outros períodos, de outro bloco.
  const guardadas = (await api(
    'GET',
    `/funcoes/${sentinela.id}/excecoes?inicio=${seg}&fim=${addDias(seg, 6)}`,
  )).dados;
  ok(guardadas.length === 4,
    `e só as quatro que diferem do padrão ficam guardadas (${guardadas.length})`);
  ok(
    !guardadas.some((e) => e.data === qua),
    'a quarta, igual ao padrão, não ficou como cota de dia',
  );

  const previstoEm = async (data) => {
    const dia = (await api('GET', `/escala/dia/${data}`)).dados;
    const f = dia.funcoes.find((x) => x.funcaoId === sentinela.id);
    return (f?.vagas ?? [])
      .filter((v) => v.previsto > 0)
      .map((v) => `${v.companhia}=${v.previsto}`)
      .sort()
      .join(' ');
  };
  ok((await previstoEm(seg)) === `${ciaA}=2`, `segunda: só ${ciaA}, com 2`);
  ok((await previstoEm(ter)) === `${ciaB}=2`, `terça: só ${ciaB}, com 2`);
  ok((await previstoEm(qua)) === [`${ciaA}=1`, `${ciaB}=1`].sort().join(' '),
    'quarta: volta ao padrão, 1 de cada');

  // E a geração segue a cota do dia.
  await api('POST', '/escala/aplicar');
  const deQuemEm = async (data) => {
    const dia = (await api('GET', `/escala/dia/${data}`)).dados;
    const f = dia.funcoes.find((x) => x.funcaoId === sentinela.id);
    return (f?.escalados ?? []).map((e) => e.companhia).filter(Boolean).sort();
  };
  ok((await deQuemEm(seg)).join() === `${ciaA},${ciaA}`,
    `na segunda a geração põe 2 da ${ciaA}: ${(await deQuemEm(seg)).join() || 'ninguém'}`);
  ok((await deQuemEm(ter)).join() === `${ciaB},${ciaB}`,
    `na terça 2 da ${ciaB}: ${(await deQuemEm(ter)).join() || 'ninguém'}`);
  ok((await deQuemEm(qua)).join() === [ciaA, ciaB].sort().join(),
    `e na quarta 1 de cada: ${(await deQuemEm(qua)).join() || 'ninguém'}`);

  // Voltar uma cota ao padrão apaga a exceção, em vez de deixar lixo.
  const volta = await api('PUT', `/funcoes/${sentinela.id}/excecoes/lote`, {
    excecoes: [{ companhia: ciaA, data: seg, qtd: 1 }],
  });
  ok(volta.dados.apagadas === 1, 'cota igualada ao padrão apaga a cota de dia');

  // Quais serviços a tela edita fica guardado nos parâmetros.
  const cfg = (await api('GET', '/config')).dados;
  ok(
    (cfg.funcoesSentinelas ?? '').split(',').includes(String(sentinela.id)),
    `a tela já vem com os serviços repartidos marcados: "${cfg.funcoesSentinelas}"`,
  );
}

// ══════════════════════ correção de folga à mão, na Visualização geral
secao('Folga corrigida à mão aparece exatamente como foi pedida');
{
  const mes = hoje().slice(0, 7);
  const lerVisao = () => api('GET', `/visao-geral?mes=${mes}`).then((r) => r.dados);
  const visao = await lerVisao();
  const bloco = visao.funcoes.find((f) => f.contaFolga && f.militares.length);
  ok(!!bloco, `há bloco com militares em ${mes}`);

  const alvo = bloco.militares[0];
  const indice = Math.min(20, visao.dias.length - 1);
  const data = visao.dias[indice].data;
  const tipo = visao.dias[indice].tipo;

  const folgaNaTela = async () =>
    (await lerVisao())
      .funcoes.find((f) => f.funcaoId === bloco.funcaoId)
      .militares.find((m) => m.militarId === alvo.militarId)
      .celulas[indice].folga;

  // O contrato: sem aviso, a tela mostra exatamente o que foi pedido; com
  // aviso, mostra o número que o aviso anuncia. Serve para qualquer militar,
  // com ou sem serviço lançado — era justamente o "pedi 7 e apareceu 2".
  for (const pedido of [0, 2, 5, 9]) {
    const r = await api('PUT', '/visao-geral/folga', {
      militarId: alvo.militarId, data, tipoEscala: tipo, dias: pedido,
    });
    ok(r.status === 200, `folga de ${pedido} dia(s) gravada na escala ${tipo.toLowerCase()}`);
    const naTela = await folgaNaTela();
    if (r.dados.aviso) {
      const anunciado = Number(/vai mostrar (\d+) dia/.exec(r.dados.aviso)?.[1]);
      ok(naTela === anunciado,
        `com serviço mais recente, a tela mostra ${naTela} e o aviso anunciou ${anunciado}`);
    } else {
      ok(naTela === pedido, `a tela mostra ${naTela} — era o pedido (${pedido})`);
    }
  }

  // As três contas são independentes: corrigir uma não mexe na outra.
  const antes = await folgaNaTela();
  const outra = tipo === 'PRETA' ? 'VERMELHA' : 'PRETA';
  ok((await api('PUT', '/visao-geral/folga', {
    militarId: alvo.militarId, data, tipoEscala: outra, dias: 4,
  })).status === 200, `a escala ${outra.toLowerCase()} também aceita correção`);
  ok(
    (await folgaNaTela()) === antes,
    `e corrigir a ${outra.toLowerCase()} não mexeu na ${tipo.toLowerCase()} (${antes})`,
  );

  // O aviso não cita serviço posterior ao dia corrigido: era o que confundia,
  // ver uma data de dezembro ao corrigir novembro.
  const comServico = bloco.militares.find((m) => m.celulas.some((c) => c.escalado));
  if (comServico) {
    const quando = comServico.celulas.findIndex((c) => c.escalado);
    const diaDepois = visao.dias[Math.min(quando + 2, visao.dias.length - 1)];
    const r = await api('PUT', '/visao-geral/folga', {
      militarId: comServico.militarId, data: diaDepois.data, tipoEscala: diaDepois.tipo, dias: 300,
    });
    ok(r.status === 200, 'pedido grande é aceito');
    const citada = /tirou serviço em (\d{4}-\d{2}-\d{2})/.exec(r.dados.aviso ?? '')?.[1];
    if (citada) {
      ok(citada <= diaDepois.data,
        `o aviso cita serviço de ${citada}, dentro do período corrigido (até ${diaDepois.data})`);
    } else {
      ok(!r.dados.aviso, 'sem serviço no caminho, não há aviso');
    }
  }
}

// ══════════════════════ editor rápido da coluna de um dia
secao('Editor do dia: folga de vários e quem entra de serviço, de uma vez');
{
  // O mês do dia de AMANHÃ, não o de hoje: rodando no último dia do mês, o mês
  // corrente não tem dia futuro nenhum e o bloco não tinha o que editar.
  const data = addDias(hoje(), 1);
  const mes = data.slice(0, 7);
  const lerVisao = () => api('GET', `/visao-geral?mes=${mes}`).then((r) => r.dados);
  const visao = await lerVisao();
  const bloco = visao.funcoes.find((f) => f.contaFolga && f.militares.length >= 3);
  ok(!!bloco, 'há bloco com três ou mais militares');

  // Um dia à frente: o passado não é reescrito.
  const indice = visao.dias.findIndex((d) => d.data === data);
  ok(indice >= 0, `${data} está no mês mostrado`);

  const livres = bloco.militares.filter(
    (m) => !m.celulas[indice].escalado && !m.celulas[indice].outraFuncao,
  );
  ok(livres.length >= 2, `${livres.length} militar(es) livres em ${data}`);

  const r = await api('PUT', '/visao-geral/dia', {
    data,
    funcaoId: bloco.funcaoId,
    linhas: [
      { militarId: livres[0].militarId, folga: 6 },
      { militarId: livres[1].militarId, escalar: true },
    ],
  });
  ok(r.status === 200, 'a coluna foi gravada de uma vez');
  ok(r.dados.escalados === 1, `${r.dados.escalados} escalado(s) pelo editor`);
  ok(r.dados.folgasGravadas === 1, `${r.dados.folgasGravadas} folga(s) gravada(s)`);

  const depois = (await lerVisao()).funcoes.find((f) => f.funcaoId === bloco.funcaoId);
  const entrou = depois.militares.find((m) => m.militarId === livres[1].militarId);
  ok(entrou.celulas[indice].escalado === true, `${livres[1].nomeGuerra} entrou de serviço`);

  // Número positivo em quem está de serviço tira do serviço e grava a folga.
  const r2 = await api('PUT', '/visao-geral/dia', {
    data,
    funcaoId: bloco.funcaoId,
    linhas: [{ militarId: livres[1].militarId, escalar: false, folga: 3 }],
  });
  ok(r2.dados.retirados === 1, 'e um número no lugar do 0 tira do serviço');
  const saiu = (await lerVisao())
    .funcoes.find((f) => f.funcaoId === bloco.funcaoId)
    .militares.find((m) => m.militarId === livres[1].militarId);
  ok(!saiu.celulas[indice].escalado, `${livres[1].nomeGuerra} saiu do serviço`);

  // O aviso de serviço mais recente conta troca e rendição, não só quem aparece.
  const comRendicao = (await api('GET', `/escala/dia/${data}`)).dados
    .funcoes.flatMap((f) => f.escalados)
    .find((e) => e.militarRendicaoId);
  if (comRendicao) {
    const depoisDoDia = addDias(data, 2);
    const aviso = (await api('PUT', '/visao-geral/folga', {
      militarId: comRendicao.militarRendicaoId,
      data: depoisDoDia,
      tipoEscala: 'PRETA',
      dias: 200,
    })).dados.aviso;
    ok(
      !!aviso,
      'quem rendeu também é dono da folga: o aviso enxerga o serviço dele',
    );
  }
}

// ═════════════ retirar da escala pela Visualização geral, com as duas em sincronia
secao('Retirada lançada pela planilha do mês é a mesma da aba Retirar da escala');
{
  // O mês de AMANHÃ: rodando no último dia do mês, o mês corrente não tem dia
  // futuro e não havia dia para lançar a retirada.
  const data = addDias(hoje(), 1);
  const mes = data.slice(0, 7);
  const visao = (await api('GET', `/visao-geral?mes=${mes}`)).dados;
  const bloco = visao.funcoes.find((f) => f.contaFolga && f.militares.length);

  // Um militar sem retirada no mês, e um dia a partir de amanhã (o passado não
  // é reescrito).
  const alvo = bloco.militares.find((m) => !m.dispensas.length);
  ok(!!alvo, `${alvo?.nomeGuerra ?? 'nenhum'} está sem retirada no mês`);
  const indice = visao.dias.findIndex((d) => d.data === data);
  ok(indice >= 0, `${data} está no mês mostrado`);

  const antes = (await api('GET', '/dispensas')).dados.length;

  // É o mesmo endpoint da aba de retiradas; a tela só pré-preenche militar e dia.
  const r = await api('POST', '/dispensas', {
    militarId: alvo.militarId, dataInicio: data, dias: 3, motivo: 'Lançado pela planilha',
  });
  ok(r.status === 201, `retirada de ${alvo.nomeGuerra} criada a partir de ${data}`);
  ok(typeof r.dados.liberados === 'number',
    `e devolve quantos serviços saíram (${r.dados.liberados})`);

  // Aparece na aba de retiradas…
  const lista = (await api('GET', '/dispensas')).dados;
  ok(lista.length === antes + 1, 'aparece na aba Retirar da escala');
  const criada = lista.find((d) => d.militarId === alvo.militarId && d.dataInicio === data);
  ok(!!criada, 'com o militar e o dia que a planilha preencheu');
  ok(criada?.motivo === 'Lançado pela planilha', 'e o motivo informado');

  // …e na planilha do mês, pintada nos três dias.
  const depois = (await api('GET', `/visao-geral?mes=${mes}`)).dados
    .funcoes.find((f) => f.funcaoId === bloco.funcaoId)
    .militares.find((m) => m.militarId === alvo.militarId);
  ok(depois.dispensas.length === 1, 'e a planilha do mês já mostra a retirada');
  ok(
    depois.dispensas[0].de === data && depois.dispensas[0].ate === addDias(data, 2),
    `cobrindo ${depois.dispensas[0].de} a ${depois.dispensas[0].ate} (3 dias)`,
  );

  // Editar pela aba de retiradas reflete na planilha: é o mesmo lançamento.
  ok((await api('PUT', `/dispensas/${criada.id}`, {
    militarId: alvo.militarId, dataInicio: data, dias: 5, motivo: 'Prorrogado',
  })).status === 200, 'prorrogada pela aba de retiradas');
  const prorrogada = (await api('GET', `/visao-geral?mes=${mes}`)).dados
    .funcoes.find((f) => f.funcaoId === bloco.funcaoId)
    .militares.find((m) => m.militarId === alvo.militarId);
  ok(
    prorrogada.dispensas[0].ate === addDias(data, 4),
    `e a planilha acompanhou até ${prorrogada.dispensas[0].ate}`,
  );
  ok(prorrogada.dispensas[0].motivo === 'Prorrogado', 'inclusive o motivo');

  // Remover pela aba limpa a planilha.
  ok((await api('DELETE', `/dispensas/${criada.id}`)).status === 200, 'removida pela aba');
  const limpa = (await api('GET', `/visao-geral?mes=${mes}`)).dados
    .funcoes.find((f) => f.funcaoId === bloco.funcaoId)
    .militares.find((m) => m.militarId === alvo.militarId);
  ok(limpa.dispensas.length === 0, 'e a planilha do mês ficou sem a retirada');
}


// ═══════════════ a planilha do mês vem em ordem de hierarquia
secao('Visualização geral: nomes em ordem de hierarquia e antiguidade');
{
  const mes = addDias(hoje(), 10).slice(0, 7);
  const visao = (await api('GET', `/visao-geral?mes=${mes}`)).dados;
  const postos = (await api('GET', '/postos')).dados;
  const ordemDoPosto = new Map(postos.map((p) => [p.id, p.ordem]));
  const militares = (await api('GET', '/militares')).dados;
  const antiguidadeDe = new Map(militares.map((m) => [m.id, m.ordemAntiguidade]));

  let blocosConferidos = 0;
  let foraDeOrdem = [];
  for (const bloco of visao.funcoes) {
    const linhas = bloco.militares;
    if (linhas.length < 2) continue;
    blocosConferidos++;
    for (let i = 1; i < linhas.length; i++) {
      const a = linhas[i - 1];
      const b = linhas[i];
      const pa = ordemDoPosto.get(a.postoId) ?? 999;
      const pb = ordemDoPosto.get(b.postoId) ?? 999;
      // Hierarquia primeiro; dentro do mesmo posto, a antiguidade.
      const ok1 = pa < pb || (pa === pb && (antiguidadeDe.get(a.militarId) ?? 0) <= (antiguidadeDe.get(b.militarId) ?? 0));
      if (!ok1) {
        foraDeOrdem.push(`${bloco.nome}: ${a.postoAbrev} ${a.nomeGuerra} antes de ${b.postoAbrev} ${b.nomeGuerra}`);
      }
    }
  }
  ok(blocosConferidos > 0, `${blocosConferidos} blocos com dois ou mais militares para conferir`);
  ok(
    foraDeOrdem.length === 0,
    foraDeOrdem.length
      ? `${foraDeOrdem.length} par(es) fora de ordem — ex.: ${foraDeOrdem[0]}`
      : 'em todos os blocos, os nomes seguem a hierarquia e a antiguidade do posto',
  );

  // O posto mais alto do bloco tem de ser o primeiro da lista, não um do meio.
  const primeiroBloco = visao.funcoes.find((f) => f.militares.length > 2);
  if (primeiroBloco) {
    const ordens = primeiroBloco.militares.map((m) => ordemDoPosto.get(m.postoId) ?? 999);
    ok(
      ordens[0] === Math.min(...ordens),
      `no bloco "${primeiroBloco.nome}", o primeiro da lista é do posto mais alto ` +
        `(${primeiroBloco.militares[0].postoAbrev})`,
    );
  }

  // A mesma ordem vale na lista de candidatos da Escala do dia.
  const doDia = (await api('GET', `/escala/dia/${addDias(hoje(), 10)}`)).dados;
  const ordensCandidatos = doDia.candidatos.map((c) => ordemDoPosto.get(c.postoId) ?? 999);
  ok(
    ordensCandidatos.every((o, i) => i === 0 || ordensCandidatos[i - 1] <= o),
    'e os candidatos do dia também vêm do posto mais alto para o mais baixo',
  );
}

// ═══════════ refazer um serviço a partir de um dia, com as folgas de agora
secao('Refazer um serviço a partir de um dia');
{
  const sentinela = funcao('Sentinela');
  const oficial = funcao('Oficial de Dia');
  await api('POST', '/escala/aplicar');

  const diaCorte = addDias(hoje(), 8);
  const contar = async (funcaoId, de, ate) => {
    let total = 0;
    for (let d = de; d <= ate; d = addDias(d, 1)) {
      const dia = (await api('GET', `/escala/dia/${d}`)).dados;
      total += (dia.funcoes.find((f) => f.funcaoId === funcaoId)?.escalados ?? [])
        .filter((e) => e.militarId).length;
    }
    return total;
  };
  const quemEm = async (funcaoId, data) =>
    ((await api('GET', `/escala/dia/${data}`)).dados
      .funcoes.find((f) => f.funcaoId === funcaoId)?.escalados ?? [])
      .filter((e) => e.militarId)
      .map((e) => e.militarId)
      .sort()
      .join(',');

  const antesDoCorte = await quemEm(sentinela.id, addDias(hoje(), 3));
  const oficialAntes = await quemEm(oficial.id, addDias(hoje(), 12));
  const sentinelaDepois = await quemEm(sentinela.id, addDias(hoje(), 12));

  const r = await api('POST', '/escala/regerar-funcao', {
    funcaoId: sentinela.id,
    inicio: diaCorte,
  });
  ok(r.status === 201, `o gerente refaz a Sentinela a partir de ${diaCorte} (${r.status})`);
  ok(r.dados.funcao === 'Sentinela', 'a resposta diz qual serviço foi refeito');
  ok(r.dados.criadas > 0, `${r.dados.criadas} serviço(s) redistribuído(s)`);
  ok(r.dados.inicio === diaCorte, 'começando no dia pedido');

  ok(
    (await quemEm(sentinela.id, addDias(hoje(), 3))) === antesDoCorte,
    'os dias ANTES do corte continuam exatamente como estavam',
  );
  ok(
    (await quemEm(oficial.id, addDias(hoje(), 12))) === oficialAntes,
    'e o Oficial de Dia, que não foi pedido, não foi tocado nem depois do corte',
  );
  ok(
    (await contar(sentinela.id, diaCorte, addDias(diaCorte, 3))) > 0,
    'a Sentinela continua preenchida depois do corte',
  );

  // Ninguém fica com dois serviços no mesmo dia: as outras funções entram como
  // preservadas na conta.
  let duplicados = 0;
  for (let i = 8; i <= 20; i++) {
    const d = addDias(hoje(), i);
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    const ids = dia.funcoes.flatMap((f) => f.escalados.map((e) => e.militarId).filter(Boolean));
    if (new Set(ids).size !== ids.length) duplicados++;
  }
  ok(duplicados === 0, 'e ninguém ficou com dois serviços no mesmo dia');

  // Lançamento à mão no período sobrevive por padrão.
  const diaManual = addDias(hoje(), 10);
  const doDia = (await api('GET', `/escala/dia/${diaManual}`)).dados;
  const livre = doDia.candidatos.find(
    (c) => c.postoId === posto('Sd EP').id && !c.jaEscaladoNoDia && !c.dispensado,
  );
  ok(!!livre, `${livre?.nomeGuerra} livre para o lançamento à mão`);
  ok(
    (await api('PUT', '/visao-geral/celula', {
      data: diaManual, funcaoId: sentinela.id, militarId: livre.militarId, escalado: true,
    })).status === 200,
    'lançado à mão na Sentinela',
  );
  const r2 = await api('POST', '/escala/regerar-funcao', {
    funcaoId: sentinela.id, inicio: diaCorte,
  });
  ok(r2.status === 201, 'refaz de novo');
  ok(
    (await quemEm(sentinela.id, diaManual)).split(',').includes(String(livre.militarId)),
    'o lançamento à mão sobreviveu: é a mesma promessa da geração normal',
  );

  // Com `incluirManuais`, o período é limpo e redistribuído do zero.
  const r3 = await api('POST', '/escala/regerar-funcao', {
    funcaoId: sentinela.id, inicio: diaCorte, incluirManuais: true,
  });
  ok(r3.status === 201, 'refaz incluindo os manuais');
  ok(r3.dados.apagadas >= 1, `${r3.dados.apagadas} lançamento(s) apagado(s) antes de refazer`);

  // Recusas explicadas.
  const passado = await api('POST', '/escala/regerar-funcao', {
    funcaoId: sentinela.id, inicio: addDias(hoje(), -1),
  });
  ok(passado.status === 400, 'refazer dia que já passou é recusado');
  ok(
    (passado.dados?.message ?? '').includes('histórico'),
    `e a recusa explica por quê: "${(passado.dados?.message ?? '').slice(0, 60)}…"`,
  );
  const semFuncao = await api('POST', '/escala/regerar-funcao', {
    funcaoId: 99999, inicio: diaCorte,
  });
  ok(semFuncao.status === 404, 'função inexistente devolve 404, não erro de servidor');

  // O sargenteante também refaz — mas só as vagas da companhia dele, e isso
  // tem bloco próprio mais adiante.
  const peloOperador = await api('POST', '/escala/regerar-funcao', {
    funcaoId: sentinela.id, inicio: diaCorte,
  }, globalThis.__t1);
  ok(peloOperador.status === 201,
    `o sargenteante refaz o serviço dele (${peloOperador.status})`);
  ok(
    (peloOperador.dados.companhias ?? []).length === 1,
    `e só a companhia dele entra: ${JSON.stringify(peloOperador.dados.companhias)}`,
  );
}


// ═══════ regerar sem data final: daquele dia até o fim da escala
secao('Regerar sem data final vai até o fim da escala');
{
  const sentinela = globalThis.__sentinelaId;
  await api('POST', '/escala/aplicar');

  // Um lançamento à mão bem à frente, além do horizonte de geração: é ele que
  // define "o fim da escala" deste serviço.
  const bemAFrente = addDias(hoje(), 70);
  const livre = (await api('GET', `/escala/dia/${bemAFrente}`)).dados
    .candidatos.find((c) => c.postoId === posto('Sd EP').id && !c.jaEscaladoNoDia && !c.dispensado);
  ok(!!livre, `${livre?.nomeGuerra} livre em ${bemAFrente}`);
  ok(
    (await api('PUT', '/visao-geral/celula', {
      data: bemAFrente, funcaoId: sentinela, militarId: livre.militarId, escalado: true,
    })).status === 200,
    `serviço lançado à mão em ${bemAFrente}, além do horizonte`,
  );

  const r = await api('POST', '/escala/regerar-funcao', {
    funcaoId: sentinela, inicio: addDias(hoje(), 3),
  });
  ok(r.status === 201, `regera sem informar o fim (${r.status})`);
  ok(r.dados.fim >= bemAFrente,
    `e a janela alcança o último dia do serviço: ${r.dados.fim}`);
  ok(r.dados.inicio === addDias(hoje(), 3), 'começando no dia pedido');

  // O lançamento à mão lá na frente sobrevive, como em qualquer regeração.
  ok(
    (await api('GET', `/escala/dia/${bemAFrente}`)).dados
      .funcoes.find((f) => f.funcaoId === sentinela)
      .escalados.some((e) => e.militarId === livre.militarId),
    'e o lançamento à mão de lá continua de pé',
  );

  // Com data final informada, continua respeitando o pedido.
  const comFim = await api('POST', '/escala/regerar-funcao', {
    funcaoId: sentinela, inicio: addDias(hoje(), 3), fim: addDias(hoje(), 10),
  });
  ok(comFim.dados.fim === addDias(hoje(), 10), 'informando o fim, a janela é a pedida');

  // Limpeza do lançamento de teste.
  const doDia = (await api('GET', `/escala/dia/${bemAFrente}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinela);
  for (const e of doDia.escalados) {
    if (e.militarId === livre.militarId) await api('DELETE', `/escala/escalacao/${e.id}`);
  }
}


// ═══════ vaga com mais de um posto: um assume o serviço do outro
secao('Troca entre postos diferentes que tiram o mesmo serviço (Adjunto)');
{
  // O Adjunto é tirado por 1º e 2º Sgt: a vaga aceita os dois, então um pode
  // assumir o serviço do outro. A tela filtrava pelo posto de **quem estava
  // lá**, e com isso o 1º Sgt não aparecia para cobrir o 2º Sgt.
  const adjunto = funcao('Adjunto ao Oficial de Dia');
  const p1 = posto('1º Sgt');
  const p2 = posto('2º Sgt');
  ok(
    (await api('PUT', `/funcoes/${adjunto.id}/vagas`, {
      vagas: [{ postoIds: [p1.id, p2.id], qtdPreta: 1, qtdVermelha: 1, qtdCorrida: 0 }],
    })).status === 200,
    'a vaga do Adjunto aceita 1º e 2º Sgt',
  );

  const dia = addDias(hoje(), 50);
  const doDia = (await api('GET', `/escala/dia/${dia}`)).dados;
  const bloco = doDia.funcoes.find((f) => f.funcaoId === adjunto.id);
  ok(
    (bloco.vagas ?? []).some((v) => v.postoIds.length === 2),
    'e o payload do dia expõe os dois postos da vaga, que é o que a tela usa para listar',
  );

  // O efetivo deste teste não tem sargentos de 1ª e 2ª classe: são criados aqui
  // e apagados no fim, como no bloco de varredura.
  const criados = [];
  for (const [p, nome] of [[p2, 'ZZADJ2'], [p1, 'ZZADJ1']]) {
    const r = await api('POST', '/militares', {
      nomeGuerra: nome, nomeCompleto: `Sargento de teste ${nome}`,
      postoId: p.id, companhia: 'Cmdo', ativo: true,
    });
    ok(r.status === 201, `${nome} (${p.abreviacao}) cadastrado para o teste`);
    criados.push(r.dados);
  }
  const umSgt = { militarId: criados[0].id, nomeGuerra: 'ZZADJ2' };
  const outroSgt = { militarId: criados[1].id, nomeGuerra: 'ZZADJ1' };

  ok(
    (await api('PUT', '/visao-geral/celula', {
      data: dia, funcaoId: adjunto.id, militarId: umSgt.militarId, escalado: true,
    })).status === 200,
    `${umSgt.nomeGuerra} lançado no Adjunto de ${dia}`,
  );
  const servico = (await api('GET', `/escala/dia/${dia}`)).dados
    .funcoes.find((f) => f.funcaoId === adjunto.id)
    .escalados.find((e) => e.militarId === umSgt.militarId);

  // O gerente lança a troca sem motivo: ele não está pedindo nada a ninguém.
  const troca = await api('POST', '/trocas', {
    escalacaoAId: servico.id,
    militarEntraId: outroSgt.militarId,
  });
  ok(troca.status === 201, `o 1º Sgt assume o serviço do 2º Sgt (${troca.status})`);
  ok(troca.dados.status === 'ACEITA', 'e o gerente lança sem passar por pedido');
  ok(
    (troca.dados.justificativa ?? '').includes('gerente'),
    `o registro guarda de onde veio: "${troca.dados.justificativa}"`,
  );
  const depois = (await api('GET', `/escala/dia/${dia}`)).dados
    .funcoes.find((f) => f.funcaoId === adjunto.id)
    .escalados.find((e) => e.id === servico.id);
  ok(depois.militarId === outroSgt.militarId, `${outroSgt.nomeGuerra} está no serviço`);
  ok(depois.militarFolgaId === umSgt.militarId, 'e a folga ficou com o titular');
  ok(
    !(troca.dados.avisos ?? []).some((a) => a.includes('posto')),
    'e não há aviso de posto: a vaga prevê os dois',
  );

  // O sargenteante continua precisando de motivo: o pedido dele é lido por outro.
  const semMotivo = await api('POST', '/trocas', {
    escalacaoAId: servico.id,
    militarEntraId: umSgt.militarId,
  }, globalThis.__t1);
  ok(semMotivo.status === 400, `pedido sem motivo é recusado para o operador (${semMotivo.status})`);
  ok(
    (semMotivo.dados?.message ?? '').toLowerCase().includes('motivo'),
    `e a recusa diz o que falta: "${semMotivo.dados?.message ?? ''}"`,
  );

  // Limpeza: troca, serviço e os dois militares de teste.
  for (const t of (await api('GET', '/trocas')).dados) {
    if (t.escalacaoAId === servico.id) await api('DELETE', `/trocas/${t.id}`);
  }
  await api('DELETE', `/escala/escalacao/${servico.id}`);
  const apagados = [];
  for (const m of criados) apagados.push((await api('DELETE', `/militares/${m.id}`)).status === 200);
  ok(apagados.every(Boolean), 'os dois sargentos de teste foram apagados');
  ok(
    !(await api('GET', '/militares')).dados.some((m) => m.nomeGuerra.startsWith('ZZADJ')),
    'e não sobrou nome de teste no efetivo',
  );
}


// ═══════════ troca em dia que já passou: fechado por padrão, liberável
secao('Troca retroativa: bloqueada por padrão, liberada por parâmetro');
{
  const sentinela = globalThis.__sentinelaId;
  // Um serviço de ontem, lançado pelo gerente para o teste não depender de
  // como a escala caiu antes de hoje.
  const ontem = addDias(hoje(), -1);
  const doDia = (await api('GET', `/escala/dia/${ontem}`)).dados;
  const livres = doDia.candidatos.filter(
    (c) => c.postoId === posto('Sd EP').id && !c.jaEscaladoNoDia && !c.dispensado,
  );
  ok(livres.length >= 2, `${livres.length} soldados livres em ${ontem}`);
  const [titular, entra] = livres;
  ok(
    (await api('PUT', '/visao-geral/celula', {
      data: ontem, funcaoId: sentinela, militarId: titular.militarId, escalado: true,
    })).status === 200,
    `${titular.nomeGuerra} lançado em ${ontem}`,
  );
  const servico = (await api('GET', `/escala/dia/${ontem}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinela)
    .escalados.find((e) => e.militarId === titular.militarId);

  ok(
    (await api('GET', '/config')).dados.trocaRetroativa === 'false',
    'o parâmetro nasce desligado',
  );
  const bloqueada = await api('POST', '/trocas', {
    escalacaoAId: servico.id,
    militarEntraId: entra.militarId,
    justificativa: 'Teste retroativo.',
  });
  ok(bloqueada.status === 400, `dia passado é recusado (${bloqueada.status})`);
  ok(
    (bloqueada.dados?.message ?? '').includes('Parâmetros'),
    `e a recusa diz onde liberar: "${(bloqueada.dados?.message ?? '').slice(0, 70)}…"`,
  );

  ok(
    (await api('PUT', '/config', { trocaRetroativa: 'true' })).status === 200,
    'o gerente libera em Parâmetros',
  );
  const liberada = await api('POST', '/trocas', {
    escalacaoAId: servico.id,
    militarEntraId: entra.militarId,
    justificativa: 'Teste retroativo.',
  });
  ok(liberada.status === 201 && liberada.dados.status === 'ACEITA',
    `com o parâmetro ligado, a troca de ${ontem} é aplicada (${liberada.status})`);
  const depois = (await api('GET', `/escala/dia/${ontem}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinela)
    .escalados.find((e) => e.id === servico.id);
  ok(depois.militarId === entra.militarId, `${entra.nomeGuerra} assumiu o serviço de ontem`);
  ok(depois.militarFolgaId === titular.militarId, 'e a folga ficou com o titular');

  // Fecha de novo: é o que o brigada faz quando acaba o acerto.
  ok(
    (await api('PUT', '/config', { trocaRetroativa: 'false' })).status === 200,
    'e ele fecha de novo quando termina',
  );
  const bloqueadaDeNovo = await api('POST', '/trocas', {
    escalacaoAId: servico.id,
    militarEntraId: titular.militarId,
    justificativa: 'Teste retroativo 2.',
  });
  ok(bloqueadaDeNovo.status === 400, 'e volta a recusar dia passado');

  // Limpeza do que este bloco lançou.
  for (const t of (await api('GET', '/trocas')).dados) {
    if ((t.justificativa ?? '').startsWith('Teste retroativo')) {
      await api('DELETE', `/trocas/${t.id}`);
    }
  }
  await api('DELETE', `/escala/escalacao/${servico.id}`);
}


// ═════════ a planilha do sargenteante, o regerar dele e o editor de folga
secao('Planilha do sargenteante: só os militares dele, e o regerar segregado');
{
  const t1 = globalThis.__t1;              // 1ª Cia, Sentinela + Cabo da Guarda
  const sentinela = globalThis.__sentinelaId;
  const mes = addDias(hoje(), 12).slice(0, 7);

  // --- a planilha dele traz só quem ele edita
  const minha = (await api('GET', `/visao-geral?mes=${mes}`, null, t1)).dados;
  const militares = (await api('GET', '/militares')).dados;
  const porId = new Map(militares.map((m) => [m.id, m]));
  const postos = (await api('GET', '/postos')).dados;
  const restrito = new Set(postos.filter((p) => p.soGerenteEdita).map((p) => p.id));

  const linhas = minha.funcoes.flatMap((f) => f.militares);
  ok(linhas.length > 0, `${linhas.length} linha(s) na planilha dele`);
  ok(
    linhas.every((m) => (porId.get(m.militarId)?.companhia ?? '') === '1ª Cia'),
    'nenhum militar de outra companhia aparece na planilha dele',
  );
  ok(
    linhas.every((m) => !restrito.has(porId.get(m.militarId)?.postoId)),
    'nenhum cabo para cima aparece: a planilha dele é dos soldados',
  );
  ok(
    linhas.every((m) => m.podeEditar === true),
    'e toda linha que aparece é editável — nada que dê 403 depois',
  );
  ok(
    minha.funcoes.every((f) => f.militares.length > 0),
    'bloco de serviço em que nenhum soldado dele concorre sai de vista',
  );
  ok(
    !minha.funcoes.some((f) => f.funcaoId === funcao('Oficial de Dia').id),
    'o Oficial de Dia, que não é dele, não aparece',
  );

  // --- a do gerente continua inteira
  const doGerente = (await api('GET', `/visao-geral?mes=${mes}`)).dados;
  ok(
    doGerente.funcoes.length > minha.funcoes.length,
    `o gerente continua vendo todos os ${doGerente.funcoes.length} blocos (ele vê ${minha.funcoes.length})`,
  );
  ok(
    doGerente.funcoes.some((f) => f.militares.some((m) => !m.podeEditar) === false) ||
      doGerente.funcoes.flatMap((f) => f.militares).every((m) => m.podeEditar),
    'e para ele toda célula é editável',
  );

  // --- regerar: o sargenteante refaz só as vagas da companhia dele
  const diaCorte = addDias(hoje(), 14);
  const idsDaCia = (cia) =>
    new Set(militares.filter((m) => m.companhia === cia).map((m) => m.id));
  const da1 = idsDaCia('1ª Cia');
  const da2 = idsDaCia('2ª Cia');
  const retrato = async () => {
    const linhasDia = [];
    for (let i = 14; i <= 22; i++) {
      const d = addDias(hoje(), i);
      const dia = (await api('GET', `/escala/dia/${d}`)).dados;
      for (const e of dia.funcoes.find((f) => f.funcaoId === sentinela)?.escalados ?? []) {
        if (e.militarId) linhasDia.push(`${d}:${e.companhia}:${e.militarId}`);
      }
    }
    return linhasDia.sort();
  };
  const antes = await retrato();
  const daOutra = (lista) => lista.filter((l) => da2.has(Number(l.split(':')[2])));

  const r = await api('POST', '/escala/regerar-funcao', {
    funcaoId: sentinela, inicio: diaCorte,
  }, t1);
  ok(r.status === 201, `o sargenteante regera a Sentinela dele (${r.status})`);
  ok(
    JSON.stringify(r.dados.companhias) === JSON.stringify(['1ª Cia']),
    `e a resposta diz o que foi refeito: ${JSON.stringify(r.dados.companhias)}`,
  );
  const depois = await retrato();
  ok(
    JSON.stringify(daOutra(antes)) === JSON.stringify(daOutra(depois)),
    'a escala da 2ª Cia na mesma função continua intacta: cada uma é segregada',
  );
  ok(
    depois.some((l) => da1.has(Number(l.split(':')[2]))),
    'e as vagas da 1ª Cia seguem preenchidas',
  );

  // Função que não é dele: recusada com o caminho.
  const naoDele = await api('POST', '/escala/regerar-funcao', {
    funcaoId: funcao('Oficial de Dia').id, inicio: diaCorte,
  }, t1);
  ok(naoDele.status === 403, `função não liberada é recusada (${naoDele.status})`);
  ok(
    (naoDele.dados?.message ?? '').includes('solicitações'),
    'e a recusa indica o caminho',
  );

  // Cabo da Guarda é liberada para ele, mas é graduação do gerente.
  const doCabo = await api('POST', '/escala/regerar-funcao', {
    funcaoId: funcao('Cabo da Guarda').id, inicio: diaCorte,
  }, t1);
  ok(doCabo.status === 403,
    `serviço de graduação que ele não altera é recusado, mesmo com a função liberada (${doCabo.status})`);

  // Limpar os manuais é só do gerente: para ele o pedido é ignorado.
  const livre = (await api('GET', `/escala/dia/${addDias(diaCorte, 1)}`)).dados
    .candidatos.find(
      (c) => c.companhia === '1ª Cia' && !c.jaEscaladoNoDia && !c.dispensado
        && c.postoId === posto('Sd EP').id,
    );
  if (livre) {
    await api('PUT', '/visao-geral/celula', {
      data: addDias(diaCorte, 1), funcaoId: sentinela, militarId: livre.militarId, escalado: true,
    }, t1);
    const comManuais = await api('POST', '/escala/regerar-funcao', {
      funcaoId: sentinela, inicio: diaCorte, incluirManuais: true,
    }, t1);
    ok(comManuais.status === 201, 'ele regera pedindo para limpar os manuais');
    const aindaLa = (await api('GET', `/escala/dia/${addDias(diaCorte, 1)}`)).dados
      .funcoes.find((f) => f.funcaoId === sentinela)
      .escalados.some((e) => e.militarId === livre.militarId);
    ok(aindaLa, 'mas o lançamento à mão sobrevive: limpar manual é só do gerente');
  }
}

secao('Editor de folga em massa: diz o que não chegou ao número pedido');
{
  const sentinela = globalThis.__sentinelaId;
  const dia = addDias(hoje(), 25);
  const mes = dia.slice(0, 7);
  const celulaDe = async (militarId) => {
    const v = (await api('GET', `/visao-geral?mes=${mes}`)).dados;
    const i = v.dias.findIndex((d) => d.data === dia);
    const b = v.funcoes.find((f) => f.funcaoId === sentinela);
    return b.militares.find((m) => m.militarId === militarId)?.celulas[i] ?? null;
  };

  // Alguém com serviço recente: pedir folga maior não pode "colar".
  const v = (await api('GET', `/visao-geral?mes=${mes}`)).dados;
  const i = v.dias.findIndex((d) => d.data === dia);
  const bloco = v.funcoes.find((f) => f.funcaoId === sentinela);
  const comServico = bloco.militares.find((m) => {
    const c = m.celulas[i];
    return c && !c.deServico && !c.escalado && typeof c.folga === 'number' && c.folga < 30;
  });
  ok(!!comServico, `${comServico?.nomeGuerra} tem ${comServico?.celulas[i]?.folga} de folga em ${dia}`);

  const pedido = (comServico.celulas[i].folga ?? 0) + 40;
  const r = await api('PUT', '/visao-geral/dia', {
    data: dia, funcaoId: sentinela,
    linhas: [{ militarId: comServico.militarId, folga: pedido }],
  });
  ok(r.status === 200, 'o lote grava');
  ok(r.dados.resultados.length === 1, 'e devolve o resultado da linha');
  const linha = r.dados.resultados[0];
  ok(linha.pedido === pedido, `pedido: ${linha.pedido}`);
  ok(
    linha.aplicado !== pedido && r.dados.naoAplicadas === 1,
    `a tela é avisada de que vai mostrar ${linha.aplicado}, não ${pedido}`,
  );
  ok(
    !!linha.conflito && linha.conflito.data < dia,
    `com o dia do serviço que está no caminho: ${linha.conflito?.data} (${linha.conflito?.funcao})`,
  );
  ok(
    (await celulaDe(comServico.militarId))?.folga === linha.aplicado,
    'e a planilha mostra exatamente o número que a resposta anunciou',
  );

  // Com o atalho, o serviço no caminho sai e o número pedido vale — a menos que
  // a linha tenha troca ou rendição, que envolve outro militar e por isso não
  // entra no atalho. Os dois desfechos são corretos; o teste confere o que vale
  // para o caso que apareceu.
  const r2 = await api('PUT', '/visao-geral/dia', {
    data: dia, funcaoId: sentinela, limparNoCaminho: true,
    linhas: [{ militarId: comServico.militarId, folga: pedido }],
  });
  ok(r2.status === 200, 'o lote roda de novo com "apagar o que está no caminho"');
  const depois = r2.dados.resultados[0];
  if (depois.conflito?.compartilhado) {
    ok(
      depois.aplicado !== pedido,
      `o serviço no caminho tem troca/rendição: segue sem aplicar (mostra ${depois.aplicado})`,
    );
    ok(
      (await celulaDe(comServico.militarId))?.folga === depois.aplicado,
      'e a planilha mostra o número que a resposta anunciou',
    );
  } else {
    ok(r2.dados.servicosApagados >= 1, `${r2.dados.servicosApagados} serviço(s) apagado(s)`);
    ok(r2.dados.naoAplicadas === 0, 'e nada ficou sem aplicar');
    ok(
      (await celulaDe(comServico.militarId))?.folga === pedido,
      `a planilha passou a mostrar os ${pedido} dias pedidos`,
    );
  }

  // Pôr de serviço pelo lote continua funcionando (o 0).
  const outro = bloco.militares.find(
    (m) => m.militarId !== comServico.militarId && !m.celulas[i]?.deServico
      && !m.celulas[i]?.outraFuncao,
  );
  if (outro) {
    const r3 = await api('PUT', '/visao-geral/dia', {
      data: dia, funcaoId: sentinela, linhas: [{ militarId: outro.militarId, escalar: true }],
    });
    ok(r3.status === 200 && r3.dados.escalados === 1, `${outro.nomeGuerra} entrou de serviço com 0`);
    ok((await celulaDe(outro.militarId))?.deServico === true, 'e a planilha mostra o serviço');
  }
}


// ═══════════ as três letras da planilha: X na folga, T na troca, R na rendição
secao('Visualização geral: X em quem conta a folga, T na troca, R na rendição');
{
  const sentinela = funcao('Sentinela');
  const sdEP = posto('Sd EP').id;
  const dia = addDias(hoje(), 47);
  const mes = dia.slice(0, 7);

  // O dia começa limpo nesta função: blocos anteriores (e a regeração) podem
  // ter deixado serviço lançado aqui, e o que este bloco mede é a letra de cada
  // papel, não quantos estão de serviço.
  for (const e of (await api('GET', `/escala/dia/${dia}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinela.id)?.escalados ?? []) {
    if (e.militarId) await api('DELETE', `/escala/escalacao/${e.id}`);
  }

  // Três soldados livres naquele dia, lançados pelo gerente.
  const doDia = (await api('GET', `/escala/dia/${dia}`)).dados;
  const livres = doDia.candidatos.filter(
    (c) => c.postoId === sdEP && !c.jaEscaladoNoDia && !c.dispensado,
  );
  ok(livres.length >= 3, `${livres.length} soldados livres em ${dia}`);
  const [titular, substituto, quemRende] = livres;

  ok(
    (await api('PUT', '/visao-geral/celula', {
      data: dia, funcaoId: sentinela.id, militarId: titular.militarId, escalado: true,
    })).status === 200,
    `${titular.nomeGuerra} escalado na Sentinela`,
  );

  const celulaDe = async (militarId) => {
    const visao = (await api('GET', `/visao-geral?mes=${mes}`)).dados;
    const indice = visao.dias.findIndex((d) => d.data === dia);
    const bloco = visao.funcoes.find((f) => f.funcaoId === sentinela.id);
    const linha = bloco.militares.find((m) => m.militarId === militarId);
    return linha?.celulas[indice] ?? null;
  };

  // --- antes de qualquer troca: X simples em quem está de serviço
  const soDele = await celulaDe(titular.militarId);
  ok(soDele?.escalado === true, 'quem está de serviço e gasta a própria folga recebe o X');
  ok(soDele?.deServico === true, 'e aparece como lançado de fato');
  ok(!soDele?.cobertoPor && !soDele?.cobrindoPara, 'sem marca de troca');

  // --- troca simples: o substituto assume e a folga fica com o titular
  const servico = (await api('GET', `/escala/dia/${dia}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinela.id)
    .escalados.find((e) => e.militarId === titular.militarId);
  const troca = await api('POST', '/trocas', {
    escalacaoAId: servico.id,
    militarEntraId: substituto.militarId,
    justificativa: 'Teste das letras da planilha.',
  });
  ok(troca.dados.status === 'ACEITA', 'o gerente aplica a troca simples na hora');

  const doTitular = await celulaDe(titular.militarId);
  ok(doTitular?.escalado === true, 'o X continua com o TITULAR: é a folga dele que o serviço gasta');
  ok(doTitular?.deServico !== true, 'e ele não aparece como lançado, porque não vai ao serviço');
  ok(
    (doTitular?.cobertoPor ?? '').includes(substituto.nomeGuerra),
    `o aviso do X diz quem foi no lugar dele: "${doTitular?.cobertoPor}"`,
  );

  const doSubstituto = await celulaDe(substituto.militarId);
  ok(doSubstituto?.escalado !== true, 'quem assumiu NÃO recebe o X: a folga não é dele');
  ok(doSubstituto?.deServico === true, 'mas está lançado no serviço');
  ok(
    (doSubstituto?.cobrindoPara ?? '').includes(titular.nomeGuerra),
    `e a célula dele diz para quem está tirando: "${doSubstituto?.cobrindoPara}"`,
  );

  // --- a conta do dia soma quem vai ao serviço, não o titular da folga
  const visaoFinal = (await api('GET', `/visao-geral?mes=${mes}`)).dados;
  const indice = visaoFinal.dias.findIndex((d) => d.data === dia);
  const bloco = visaoFinal.funcoes.find((f) => f.funcaoId === sentinela.id);
  const deServicoNoDia = bloco.militares.filter((m) => m.celulas[indice]?.deServico).length;
  ok(deServicoNoDia === 1, `um lançado no dia, não dois (${deServicoNoDia})`);

  // --- rendição: R em quem assumiu, e o aviso nos dois lados
  const paraRender = (await api('GET', `/escala/dia/${dia}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinela.id);
  const lancado = paraRender.escalados.find((e) => e.militarId === substituto.militarId);
  const salvo = await api('PUT', `/escala/dia/${dia}`, {
    funcoes: [{
      funcaoId: sentinela.id,
      companhia: lancado.companhia || undefined,
      lancamentos: paraRender.escalados
        .filter((e) => (e.companhia || '') === (lancado.companhia || ''))
        .map((e) => ({
          militarId: e.militarId,
          textoLivre: e.textoLivre ?? null,
          militarFolgaId: e.militarFolgaId ?? null,
          zeraFolga: e.zeraFolga,
          ...(e.id === lancado.id
            ? { militarRendicaoId: quemRende.militarId, folgaRendicao: 'TITULAR' }
            : {}),
        })),
    }],
  });
  ok(salvo.status === 200, `${quemRende.nomeGuerra} lançado como rendição`);

  const doRendedor = await celulaDe(quemRende.militarId);
  ok(doRendedor?.rendeu === true, 'quem rendeu recebe o R');
  ok(
    (doRendedor?.rendicaoDe ?? '').includes(substituto.nomeGuerra),
    `com o aviso de quem ele rendeu: "${doRendedor?.rendicaoDe}"`,
  );
  const comRendicao = await celulaDe(titular.militarId);
  ok(
    (comRendicao?.rendidoPor ?? '').includes(quemRende.nomeGuerra),
    `e o X do titular avisa da rendição: "${comRendicao?.rendidoPor}"`,
  );

  // Limpeza: o dia volta a ficar vazio nesta função.
  for (const e of (await api('GET', `/escala/dia/${dia}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinela.id).escalados) {
    if (e.militarId) await api('DELETE', `/escala/escalacao/${e.id}`);
  }
  for (const t of (await api('GET', '/trocas')).dados) {
    if ((t.justificativa ?? '').startsWith('Teste das letras')) {
      await api('DELETE', `/trocas/${t.id}`);
    }
  }
}


// ═══════════ de cabo para cima é só o gerente (furo relatado pelo brigada)
secao('Graduação: o sargenteante mexe nos soldados; de cabo para cima é do gerente');
{
  const t1 = globalThis.__t1;              // sargenteante da 1ª Cia
  // Retirar da escala é funcionalidade à parte: o brigada libera para ele.
  const idT1 = (await api('GET', '/usuarios')).dados.find((u) => u.login === 'sgt.1cia').id;
  ok(
    (await api('PUT', `/usuarios/${idT1}`, {
      login: 'sgt.1cia', nome: 'Sargenteante da 1ª Cia', papel: 'OPERADOR',
      funcaoIds: [funcao('Sentinela').id, funcao('Cabo da Guarda').id],
      companhias: ['1ª Cia'],
      permissoes: ['ESCALA_DIA', 'ESCALA_MILITAR', 'VISAO_GERAL', 'BAIXAR_ESCALA',
        'TROCAS', 'SOLICITACOES', 'RETIRAR_ESCALA', 'EFETIVO'],
    })).status === 200,
    'o brigada libera "Retirar da escala" para o sargenteante',
  );
  const caboDaGuarda = funcao('Cabo da Guarda');
  const sentinela = funcao('Sentinela');

  const postos = (await api('GET', '/postos')).dados;
  const cb = postos.find((p) => p.abreviacao === 'Cb');
  const sdEP = postos.find((p) => p.abreviacao === 'Sd EP');
  ok(cb.soGerenteEdita === true, 'a graduação Cb nasce como "só o gerente altera"');
  ok(sdEP.soGerenteEdita === false, 'e Sd EP como "o sargenteante também altera"');
  ok(
    postos.filter((p) => p.ordem <= cb.ordem).every((p) => p.soGerenteEdita),
    'tudo de cabo para cima é do gerente',
  );
  ok(
    postos.filter((p) => p.ordem > cb.ordem).every((p) => !p.soGerenteEdita),
    'e tudo abaixo do cabo é do sargenteante da companhia',
  );

  const militares = (await api('GET', '/militares')).dados;
  const caboDaCia = militares.find((m) => m.postoId === cb.id && m.companhia === '1ª Cia');
  const soldadoDaCia = militares.find((m) => m.postoId === sdEP.id && m.companhia === '1ª Cia');
  const soldadoDeFora = militares.find((m) => m.postoId === sdEP.id && m.companhia === '2ª Cia');
  ok(!!caboDaCia && !!soldadoDaCia && !!soldadoDeFora,
    `cabo da 1ª Cia: ${caboDaCia?.nomeGuerra}, soldados: ${soldadoDaCia?.nomeGuerra} e ${soldadoDeFora?.nomeGuerra}`);

  // --- o furo: retirar da escala quem não é soldado da companhia dele
  const dia = addDias(hoje(), 41);
  const retirarCabo = await api('POST', '/dispensas', {
    militarId: caboDaCia.id, dataInicio: dia, dias: 2, motivo: 'teste de escopo',
  }, t1);
  ok(retirarCabo.status === 403,
    `o sargenteante NÃO retira da escala um cabo da própria companhia (${retirarCabo.status})`);
  ok(
    (retirarCabo.dados?.message ?? '').includes('cabo para cima'),
    `e a recusa explica a regra: "${(retirarCabo.dados?.message ?? '').slice(0, 80)}…"`,
  );

  const retirarDeFora = await api('POST', '/dispensas', {
    militarId: soldadoDeFora.id, dataInicio: dia, dias: 2, motivo: 'teste de escopo',
  }, t1);
  ok(retirarDeFora.status === 403, 'nem soldado de outra companhia');

  const retirarSeu = await api('POST', '/dispensas', {
    militarId: soldadoDaCia.id, dataInicio: dia, dias: 2, motivo: 'Teste: soldado da casa',
  }, t1);
  ok(retirarSeu.status === 201, 'mas retira soldado da companhia dele');
  const dispensaId = retirarSeu.dados?.id;

  // Lote é tudo ou nada: um cabo na lista barra o lançamento inteiro.
  const lote = await api('POST', '/dispensas/lote', {
    militarIds: [soldadoDaCia.id, caboDaCia.id], dataInicio: dia, dias: 1, motivo: 'teste lote',
  }, t1);
  ok(lote.status === 403, 'no lote, um militar fora do escopo barra todos');

  // E o gerente faz tudo.
  const peloGerente = await api('POST', '/dispensas', {
    militarId: caboDaCia.id, dataInicio: addDias(dia, 5), dias: 1, motivo: 'Teste: pelo gerente',
  });
  ok(peloGerente.status === 201, 'o gerente retira qualquer um da escala');

  // Apagar a dispensa do outro também é alteração.
  const apagarDeFora = await api('DELETE', `/dispensas/${peloGerente.dados.id}`, null, t1);
  ok(apagarDeFora.status === 403,
    'e o sargenteante não apaga retirada de militar fora do escopo dele');
  ok((await api('DELETE', `/dispensas/${peloGerente.dados.id}`)).status === 200,
    'o gerente apaga');
  ok((await api('DELETE', `/dispensas/${dispensaId}`, null, t1)).status === 200,
    'e a do soldado dele, o sargenteante apaga');

  // --- escalar: a mesma regra na planilha do mês
  const visao = (await api('GET', `/visao-geral?mes=${dia.slice(0, 7)}`, null, t1)).dados;
  const blocoCb = visao.funcoes.find((f) => f.funcaoId === caboDaGuarda.id);
  if (blocoCb) {
    ok(
      blocoCb.militares.every((m) => !m.podeEditar),
      'na Visualização geral, nenhuma célula de cabo é editável para o sargenteante',
    );
    const tentou = await api('PUT', '/visao-geral/celula', {
      data: dia, funcaoId: caboDaGuarda.id, militarId: caboDaCia.id, escalado: true,
    }, t1);
    ok(tentou.status === 403, 'e a gravação é recusada');
    ok(
      (tentou.dados?.message ?? '').includes('cabo para cima'),
      'com a regra na mensagem',
    );
  }
  const blocoSd = visao.funcoes.find((f) => f.funcaoId === sentinela.id);
  ok(
    blocoSd.militares.some((m) => m.podeEditar),
    'os soldados da companhia dele seguem editáveis',
  );

  // --- tipo de escala: a lista do sargenteante não traz cabo para cima
  const paraEscala = (await api('GET', '/militares/escala', null, t1)).dados;
  ok(
    paraEscala.every((m) => m.postoAbrev.startsWith('Sd') || m.postoAbrev.startsWith('Al')),
    'na tela de tipo de escala ele vê só soldados',
  );
  ok(
    (await api('PUT', `/militares/${caboDaCia.id}/escala`, { sistemaEscala: 'CORRIDA' }, t1)).status === 403,
    'e não muda a escala de um cabo',
  );

  // --- aba Efetivo: apagar é só dos seus, e a saída da OM é só do gerente
  const apagarMilitarDeFora = await api('DELETE', `/militares/${soldadoDeFora.id}`, null, t1);
  ok(apagarMilitarDeFora.status === 403,
    `o sargenteante não apaga militar de outra companhia (${apagarMilitarDeFora.status})`);
  const apagarCabo = await api('DELETE', `/militares/${caboDaCia.id}`, null, t1);
  ok(apagarCabo.status === 403, 'nem cabo da própria companhia');

  const saidaPeloOperador = await api('PUT', `/militares/${soldadoDaCia.id}/saida`, {
    dataSaida: addDias(hoje(), 60), motivo: 'teste',
  }, t1);
  ok(saidaPeloOperador.status === 403,
    `"Tirar da escala" na aba Efetivo é só do gerente, mesmo para soldado da casa (${saidaPeloOperador.status})`);
  ok(
    (await api('DELETE', `/militares/${soldadoDaCia.id}/saida`, null, t1)).status === 403,
    'e desfazer a saída também',
  );
  ok(
    (await api('GET', '/militares', null, t1)).dados.length > 10,
    'mas ele continua VENDO o efetivo inteiro, que é consulta',
  );

  // Importar CSV é alteração em lote: linha de outra companhia barra o arquivo.
  const csvDeFora = await api('POST', '/militares/importar-csv', {
    conteudo: `Posto/Graduação;Nome de Guerra;Companhia\nSd EP;ZZCSV;2ª Cia`,
    confirmar: false,
  }, t1);
  ok(csvDeFora.status === 403,
    `a importação de CSV recusa linha fora do escopo dele (${csvDeFora.status})`);
  const csvDele = await api('POST', '/militares/importar-csv', {
    conteudo: `Posto/Graduação;Nome de Guerra;Companhia\nSd EP;${soldadoDaCia.nomeGuerra};1ª Cia`,
    confirmar: false,
  }, t1);
  ok((csvDele.status === 200 || csvDele.status === 201) && csvDele.dados.previa === true,
    'e aceita a prévia quando as linhas são dos soldados dele');

  // --- mas PEDIR é livre: o caminho das solicitações continua aberto
  let servicoDoCabo = null;
  for (let i = 15; i <= 40 && !servicoDoCabo; i++) {
    const d = (await api('GET', `/escala/dia/${addDias(hoje(), i)}`)).dados;
    const f = d.funcoes.find((x) => x.funcaoId === caboDaGuarda.id);
    const e = (f?.escalados ?? []).find((x) => x.militarId);
    if (e) servicoDoCabo = { ...e, data: d.data };
  }
  if (servicoDoCabo) {
    const pedido = await api('POST', '/trocas', {
      escalacaoAId: servicoDoCabo.id,
      militarEntraId: caboDaCia.id,
      justificativa: 'Pedido: o cabo não é meu, mas posso pedir.',
    }, t1);
    ok(pedido.status === 201 && pedido.dados.status === 'PENDENTE',
      'o sargenteante PEDE troca de serviço de cabo, e o pedido espera decisão');
    await api('DELETE', `/trocas/${pedido.dados.id}`);
  }
  const escrita = await api('POST', '/solicitacoes', {
    dataServico: dia,
    descricao: 'Pedido escrito sobre o Cb da Guarda.',
  }, t1);
  ok(escrita.status === 201, 'e abre solicitação escrita sobre qualquer posto');
  await api('DELETE', `/solicitacoes/${escrita.dados.id}`);
}


// ═══════ nenhuma porta sem escopo: a varredura das funcionalidades do operador
secao('Escopo do operador em TODA funcionalidade, não só nas telas de escala');
{
  const t1 = globalThis.__t1;              // sargenteante da 1ª Cia
  const sentinela = funcao('Sentinela');
  const caboDaGuarda = funcao('Cabo da Guarda');

  // O brigada libera tudo o que existe para este operador: é justamente com a
  // funcionalidade liberada que o recorte tem de valer.
  const idT1 = (await api('GET', '/usuarios')).dados.find((u) => u.login === 'sgt.1cia').id;
  ok(
    (await api('PUT', `/usuarios/${idT1}`, {
      login: 'sgt.1cia', nome: 'Sargenteante da 1ª Cia', papel: 'OPERADOR',
      funcaoIds: [sentinela.id, caboDaGuarda.id],
      companhias: ['1ª Cia'],
      permissoes: ['ESCALA_DIA', 'ESCALA_MILITAR', 'VISAO_GERAL', 'BAIXAR_ESCALA', 'TROCAS',
        'SOLICITACOES', 'RETIRAR_ESCALA', 'EFETIVO', 'ALTERACOES', 'POSTOS', 'USUARIOS',
        'FUNCOES', 'COMPANHIAS', 'CALENDARIO'],
    })).status === 200,
    'o operador recebe todas as funcionalidades, para o recorte ser o único limite',
  );

  const postos = (await api('GET', '/postos')).dados;
  const cb = postos.find((p) => p.abreviacao === 'Cb');
  const sdEP = postos.find((p) => p.abreviacao === 'Sd EP');
  const militares = (await api('GET', '/militares')).dados;
  const meuSd = militares.find((m) => m.postoId === sdEP.id && m.companhia === '1ª Cia');
  const sdDeFora = militares.find((m) => m.postoId === sdEP.id && m.companhia === '2ª Cia');
  const meuCb = militares.find((m) => m.postoId === cb.id && m.companhia === '1ª Cia');
  ok(!!meuSd && !!sdDeFora && !!meuCb, 'alvos do teste encontrados nas duas companhias');

  // ───────────────────────── Alterações excepcionais (relatado pelo brigada)
  const base = {
    tipo: 'PROIBE', funcaoId: sentinela.id, dataInicio: addDias(hoje(), 45), dias: 5,
    motivo: 'Teste de escopo',
  };
  const minha = await api('POST', '/alteracoes', { ...base, militarId: meuSd.id }, t1);
  ok(minha.status === 201, `lança alteração para soldado da companhia dele (${minha.status})`);

  const deFora = await api('POST', '/alteracoes', { ...base, militarId: sdDeFora.id }, t1);
  ok(deFora.status === 403,
    `NÃO lança alteração para militar de outra companhia (${deFora.status})`);
  ok(
    (deFora.dados?.message ?? '').includes(sdDeFora.nomeGuerra),
    `e a recusa diz de quem se trata: "${(deFora.dados?.message ?? '').slice(0, 70)}…"`,
  );
  const doCabo = await api('POST', '/alteracoes', { ...base, militarId: meuCb.id }, t1);
  ok(doCabo.status === 403, 'nem para cabo da própria companhia');

  const doPosto = await api('POST', '/alteracoes', { ...base, postoId: sdEP.id }, t1);
  ok(doPosto.status === 403,
    'nem para o posto inteiro, que vale para todas as companhias');

  const lote = await api('POST', '/alteracoes/lote',
    { ...base, militarIds: [meuSd.id, sdDeFora.id] }, t1);
  ok(lote.status === 403, 'no lote, um militar de fora barra o lançamento todo');

  // A alteração do gerente sobre outra companhia: ele vê, não mexe.
  const doGerente = await api('POST', '/alteracoes', { ...base, militarId: sdDeFora.id });
  ok(doGerente.status === 201, 'o gerente lança para qualquer um');
  const lista = (await api('GET', '/alteracoes?tudo=1', null, t1)).dados;
  const linhaDele = lista.find((a) => a.id === minha.dados.id);
  const linhaDeFora = lista.find((a) => a.id === doGerente.dados.id);
  ok(linhaDele?.podeEditar === true, 'na lista, a alteração do soldado dele é editável');
  ok(linhaDeFora?.podeEditar === false, 'e a de outra companhia vem marcada como não editável');
  ok(
    (await api('PUT', `/alteracoes/${doGerente.dados.id}`,
      { ...base, militarId: meuSd.id }, t1)).status === 403,
    'editar alteração de outra companhia é recusado, mesmo apontando para um soldado dele',
  );
  ok(
    (await api('DELETE', `/alteracoes/${doGerente.dados.id}`, null, t1)).status === 403,
    'e apagá-la também',
  );
  ok((await api('DELETE', `/alteracoes/${minha.dados.id}`, null, t1)).status === 200,
    'a dele, ele apaga');
  await api('DELETE', `/alteracoes/${doGerente.dados.id}`);

  // ───────────────────────── apagar uma escalação avulsa
  //
  // Os serviços são lançados aqui mesmo, pelo gerente, num dia fora do
  // horizonte gerado: assim o teste não depende de a escala ter caído de um
  // jeito nem estraga o que os outros blocos conferem.
  const diaApagar = addDias(hoje(), 46);
  const lancar = async (militarId) => {
    const r = await api('PUT', '/visao-geral/celula', {
      data: diaApagar, funcaoId: sentinela.id, militarId, escalado: true,
    });
    return r.status === 200;
  };
  ok(await lancar(meuSd.id), `${meuSd.nomeGuerra} (1ª Cia) lançado em ${diaApagar}`);
  ok(await lancar(sdDeFora.id), `${sdDeFora.nomeGuerra} (2ª Cia) também`);
  const noDia = (await api('GET', `/escala/dia/${diaApagar}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinela.id).escalados;
  const servicoDele = noDia.find((e) => e.militarId === meuSd.id);
  const servicoDeFora = noDia.find((e) => e.militarId === sdDeFora.id);

  const apagouDeFora = await api('DELETE', `/escala/escalacao/${servicoDeFora.id}`, null, t1);
  ok(apagouDeFora.status === 403,
    `apagar serviço de militar de outra companhia é recusado (${apagouDeFora.status})`);
  ok(
    (await api('GET', `/escala/dia/${diaApagar}`)).dados
      .funcoes.find((f) => f.funcaoId === sentinela.id)
      .escalados.some((e) => e.militarId === sdDeFora.id),
    'e o serviço dele continua lançado',
  );
  ok((await api('DELETE', `/escala/escalacao/${servicoDele.id}`, null, t1)).status === 200,
    'o serviço de um soldado dele, na função dele, ele apaga');
  await api('DELETE', `/escala/escalacao/${servicoDeFora.id}`);

  // ───────────────────────── antiguidade do posto é do batalhão
  const doPostoSd = militares.filter((m) => m.postoId === sdEP.id).map((m) => m.id);
  const ordem = await api('PUT', '/militares/ordem', { postoId: sdEP.id, ids: doPostoSd }, t1);
  ok(ordem.status === 403,
    `reordenar a antiguidade de um posto é do gerente (${ordem.status})`);

  // ───────────────────────── a graduação que ele edita não é ele que define
  const destravar = await api('PUT', `/postos/${cb.id}`,
    { nome: cb.nome, abreviacao: cb.abreviacao, ativo: true, soGerenteEdita: false }, t1);
  ok(destravar.status === 403,
    `o operador não destrava a graduação Cb para si (${destravar.status})`);
  ok(
    (await api('GET', '/postos')).dados.find((p) => p.id === cb.id).soGerenteEdita === true,
    'e a graduação continua restrita ao gerente',
  );
  const renomear = await api('PUT', `/postos/${sdEP.id}`,
    { nome: sdEP.nome, abreviacao: sdEP.abreviacao, ativo: true, soGerenteEdita: false }, t1);
  ok(renomear.status === 200, 'mas salvar o posto sem mexer nessa caixa continua passando');

  // ───────────────────────── criar usuário não é porta de fuga
  const paraOutra = await api('POST', '/usuarios', {
    login: 'sgt.tentativa', nome: 'Tentativa', senha: 'tentativa123', papel: 'OPERADOR',
    companhias: ['2ª Cia'], funcaoIds: [sentinela.id], permissoes: ['ESCALA_DIA'],
  }, t1);
  ok(paraOutra.status === 403,
    `o operador não cria usuário para outra companhia (${paraOutra.status})`);
  const semRecorte = await api('POST', '/usuarios', {
    login: 'sgt.tentativa2', nome: 'Tentativa', senha: 'tentativa123', papel: 'OPERADOR',
    companhias: [], funcaoIds: [sentinela.id], permissoes: ['ESCALA_DIA'],
  }, t1);
  ok(semRecorte.status === 403, 'nem usuário sem recorte de companhia, que valeria para todas');
  const funcaoDeFora = await api('POST', '/usuarios', {
    login: 'sgt.tentativa3', nome: 'Tentativa', senha: 'tentativa123', papel: 'OPERADOR',
    companhias: ['1ª Cia'], funcaoIds: [funcao('Oficial de Dia').id], permissoes: ['ESCALA_DIA'],
  }, t1);
  ok(funcaoDeFora.status === 403, 'nem libera função de serviço que ele mesmo não edita');
  const ajudante = await api('POST', '/usuarios', {
    login: 'sgt.ajudante', nome: 'Ajudante da 1ª Cia', senha: 'ajudante123', papel: 'OPERADOR',
    companhias: ['1ª Cia'], funcaoIds: [sentinela.id], permissoes: ['ESCALA_DIA'],
  }, t1);
  ok(ajudante.status === 201, 'mas cria ajudante para a própria companhia, com o que ele usa');
  if (ajudante.dados?.id) await api('DELETE', `/usuarios/${ajudante.dados.id}`);

  // ───────────────────────── quem concorre a um serviço também é por militar
  const concorrentes = await api('PUT', `/funcoes/${sentinela.id}/concorrentes`, {
    concorrem: [], naoConcorrem: [sdDeFora.id],
  }, t1);
  ok(concorrentes.status === 403,
    `tirar da disputa um militar de outra companhia é recusado (${concorrentes.status})`);
  const meuConcorrente = await api('PUT', `/funcoes/${sentinela.id}/concorrentes`, {
    concorrem: [meuSd.id], naoConcorrem: [],
  }, t1);
  ok(meuConcorrente.status === 200, 'e com os soldados dele, passa');
}


// ═══════ nenhum beco sem saída: o que a tela oferece, o servidor aceita
secao('Sem beco sem saída: funcionalidade da tela x funcionalidade do endpoint');
{
  const sentinela = globalThis.__sentinelaId;
  const idT1 = (await api('GET', '/usuarios')).dados.find((u) => u.login === 'sgt.1cia').id;
  const comoOperador = async (permissoes) => {
    await api('PUT', `/usuarios/${idT1}`, {
      login: 'sgt.1cia', nome: 'Sargenteante da 1ª Cia', papel: 'OPERADOR',
      funcaoIds: [sentinela, funcao('Cabo da Guarda').id], companhias: ['1ª Cia'], permissoes,
    });
    return (await api('POST', '/auth/login', { login: 'sgt.1cia', senha: 'sargento123' })).dados.token;
  };

  // --- só Solicitações, sem Trocas: o pedido de troca é recusado, e é por isso
  //     que a tela esconde as abas de troca nesse caso.
  const soSolic = await comoOperador(['SOLICITACOES']);
  const semTrocas = await api('POST', '/trocas', {
    escalacaoAId: 1, militarEntraId: 1, justificativa: 'teste de funcionalidade',
  }, soSolic);
  ok(semTrocas.status === 403,
    `sem "Trocas de serviço", pedir troca é recusado (${semTrocas.status})`);
  ok(
    (await api('GET', '/solicitacoes', null, soSolic)).status === 200,
    'mas a solicitação escrita continua funcionando',
  );

  // --- Visualização geral sem ser gerente: folga é recusada (a tela esconde o campo)
  const soVisao = await comoOperador(['VISAO_GERAL']);
  const dia = addDias(hoje(), 9);
  const alguem = (await api('GET', '/militares')).dados.find((m) => m.ativo && m.companhia === '1ª Cia');
  const folga = await api('PUT', '/visao-geral/folga', {
    militarId: alguem.id, data: dia, tipoEscala: 'PRETA', dias: 4,
  }, soVisao);
  ok(folga.status === 400 && (folga.dados?.message ?? '').includes('gerente'),
    `folga pela célula é só do gerente (${folga.status})`);
  // --- e destravar o dia também
  const destravar = await api('POST', `/escala/dia/${dia}/destravar`, {}, soVisao);
  ok(destravar.status === 403, `destravar o dia é só do gerente (${destravar.status})`);

  // --- Sentinelas sem Parâmetros: a escolha de serviços da tela é recusada
  const soFuncoes = await comoOperador(['FUNCOES']);
  const escolha = await api('PUT', '/config', { funcoesSentinelas: '1' }, soFuncoes);
  ok(escolha.status === 403,
    `gravar parâmetro exige "Parâmetros" (${escolha.status}) — a tela esconde o botão`);

  // devolve o operador ao estado que os outros blocos esperam
  await comoOperador(['ESCALA_DIA', 'ESCALA_MILITAR', 'VISAO_GERAL', 'BAIXAR_ESCALA',
    'TROCAS', 'SOLICITACOES', 'RETIRAR_ESCALA', 'EFETIVO', 'ALTERACOES']);
  ok(true, 'operador devolvido às funcionalidades de sempre');
}


// ═══════════ promoção, remoção da escala e retorno
secao('Promoção: sai da escala antiga e entra na nova com a maior folga');
{
  const cmt = funcao('Comandante da Guarda');     // vaga de 3º Sgt no teste
  const sentinela = globalThis.__sentinelaId;
  const sdEP = posto('Sd EP');
  const sgt = posto('3º Sgt');

  // Dois soldados de teste, para promover no mesmo dia.
  const criados = [];
  for (const nome of ['ZZPROM1', 'ZZPROM2']) {
    const r = await api('POST', '/militares', {
      nomeGuerra: nome, nomeCompleto: `Promovido ${nome}`, postoId: sdEP.id,
      companhia: '1ª Cia', ativo: true,
      dataZeroPreta: addDias(hoje(), -1), dataZeroVermelha: addDias(hoje(), -1),
    });
    ok(r.status === 201, `${nome} cadastrado como ${sdEP.abreviacao}`);
    criados.push(r.dados);
  }
  const [maisAntigo, maisModerno] = criados; // ordemAntiguidade cresce na ordem de cadastro

  // Um serviço lançado à frente, na escala ANTIGA: tem de sair na promoção.
  const diaAntigo = addDias(hoje(), 6);
  ok(
    (await api('PUT', '/visao-geral/celula', {
      data: diaAntigo, funcaoId: sentinela, militarId: maisAntigo.id, escalado: true,
    })).status === 200,
    `${maisAntigo.nomeGuerra} lançado na Sentinela de ${diaAntigo}`,
  );

  const promover = async (militar) =>
    api('POST', `/militares/${militar.id}/promover`, {
      postoId: sgt.id, data: hoje(), resetarFolga: true, observacao: 'BI de teste',
    });

  const p1 = await promover(maisAntigo);
  ok(p1.status === 201, `${maisAntigo.nomeGuerra} promovido (${p1.status})`);
  ok(p1.dados.de === sdEP.abreviacao && p1.dados.para === sgt.abreviacao,
    `${p1.dados.de} → ${p1.dados.para}`);
  ok(p1.dados.servicosFuturosApagados >= 1,
    `${p1.dados.servicosFuturosApagados} serviço(s) da escala antiga apagado(s)`);
  ok(
    !(await api('GET', `/escala/dia/${diaAntigo}`)).dados
      .funcoes.find((f) => f.funcaoId === sentinela)
      .escalados.some((e) => e.militarId === maisAntigo.id),
    'ele saiu do serviço que tinha na escala antiga',
  );
  const p2 = await promover(maisModerno);
  ok(p2.status === 201, `${maisModerno.nomeGuerra} promovido no mesmo dia`);

  // O cadastro: posto novo e o mais moderno do novo posto.
  const agora = (await api('GET', '/militares')).dados;
  const noPosto = agora.filter((m) => m.postoId === sgt.id);
  const prom1 = agora.find((m) => m.id === maisAntigo.id);
  const prom2 = agora.find((m) => m.id === maisModerno.id);
  ok(prom1.postoId === sgt.id && prom2.postoId === sgt.id, 'os dois são 3º Sgt agora');
  const maiorOrdem = Math.max(...noPosto.map((m) => m.ordemAntiguidade));
  ok(prom2.ordemAntiguidade === maiorOrdem,
    `o último promovido é o mais moderno do posto (${prom2.ordemAntiguidade}º)`);
  ok(prom1.ordemAntiguidade < prom2.ordemAntiguidade,
    'e entre os dois, quem foi promovido primeiro é o mais antigo');

  // A folga: 900 nas duas escalas, e maior que a de todos os do posto.
  //
  // O serviço que eles tiraram como soldado NÃO pode mais contar para a folga
  // deles — era isso que fazia a promoção "não mudar as folgas": a semente
  // nova perdia para o serviço de ontem.
  const folgas = (await api('GET', `/militares/folgas?referencia=${hoje()}`)).dados;
  const folgaDe = (id, tipo) => folgas.find((m) => m.id === id).folgas[tipo].dias ?? -1;
  const antigosDoPosto = noPosto.filter((m) => m.id !== prom1.id && m.id !== prom2.id);
  for (const tipo of ['PRETA', 'VERMELHA']) {
    const maiorDosOutros = Math.max(...antigosDoPosto.map((m) => folgaDe(m.id, tipo)));
    ok(
      folgaDe(prom1.id, tipo) >= 899 && folgaDe(prom2.id, tipo) >= 899,
      `na ${tipo.toLowerCase()}, os promovidos entram com ~900 dias de folga ` +
        `(${folgaDe(prom1.id, tipo)} e ${folgaDe(prom2.id, tipo)})`,
    );
    ok(
      folgaDe(prom1.id, tipo) > maiorDosOutros,
      `e muito acima dos ${antigosDoPosto.length} que já estavam no posto (maior: ${maiorDosOutros})`,
    );
  }
  ok(
    folgaDe(prom1.id, 'PRETA') === folgaDe(prom2.id, 'PRETA'),
    'promovidos no mesmo dia entram com a MESMA folga — o desempate é a antiguidade',
  );
  // A planilha do mês tem de mostrar o mesmo número do Efetivo.
  const visaoProm = (await api('GET', `/visao-geral?mes=${hoje().slice(0, 7)}`)).dados;
  const iHoje = visaoProm.dias.findIndex((d) => d.data === hoje());
  const linhaProm = visaoProm.funcoes
    .flatMap((f) => f.militares)
    .find((m) => m.militarId === prom1.id);
  ok(
    !linhaProm || (linhaProm.celulas[iHoje]?.folga ?? 0) >= 899,
    `e a planilha do mês mostra a folga nova (${linhaProm?.celulas[iHoje]?.folga})`,
  );

  // Sem o reset, a folga fica como está: é a outra opção do mesmo botão.
  const semReset = (await api('POST', '/militares', {
    nomeGuerra: 'ZZPROM3', nomeCompleto: 'Promovido sem reset', postoId: sdEP.id,
    companhia: '1ª Cia', ativo: true,
    dataZeroPreta: addDias(hoje(), -3), dataZeroVermelha: addDias(hoje(), -3),
  })).dados;
  const antesDoSemReset = (await api('GET', `/militares/folgas?referencia=${hoje()}`)).dados
    .find((m) => m.id === semReset.id).folgas.PRETA.dias;
  ok(
    (await api('POST', `/militares/${semReset.id}/promover`, {
      postoId: sgt.id, data: hoje(), resetarFolga: false,
    })).status === 201,
    'promoção sem resetar a folga',
  );
  const depoisDoSemReset = (await api('GET', `/militares/folgas?referencia=${hoje()}`)).dados
    .find((m) => m.id === semReset.id).folgas.PRETA.dias;
  ok(depoisDoSemReset === antesDoSemReset,
    `sem reset, a folga dele não muda (${antesDoSemReset} → ${depoisDoSemReset})`);
  // Já promovido e com a folga do posto antigo: recomeça a contagem na própria
  // graduação, que é o caso do 3º Sgt promovido antes desta correção existir.
  const soReset = await api('POST', `/militares/${semReset.id}/promover`, {
    postoId: sgt.id, data: hoje(), resetarFolga: true,
  });
  ok(soReset.status === 201, 'a mesma graduação é aceita quando o pedido é só o reset');
  ok(
    ((await api('GET', `/militares/folgas?referencia=${hoje()}`)).dados
      .find((m) => m.id === semReset.id).folgas.PRETA.dias ?? 0) >= 899,
    'e a folga dele passa a ser de ~900 dias',
  );
  const semNada = await api('POST', `/militares/${semReset.id}/promover`, {
    postoId: sgt.id, data: hoje(), resetarFolga: false,
  });
  ok(semNada.status === 400, 'mesma graduação sem reset é recusada: não haveria o que fazer');
  ok(
    (semNada.dados?.message ?? '').includes('Resetar a folga'),
    'e a recusa diz como recomeçar a contagem',
  );
  await api('DELETE', `/militares/${semReset.id}`);

  // A geração: o primeiro serviço do posto novo vai para o mais moderno dos dois.
  await api('POST', '/escala/regerar-funcao', { funcaoId: cmt.id, inicio: hoje() });
  let primeiro = null;
  for (let i = 0; i <= 20 && !primeiro; i++) {
    const d = addDias(hoje(), i);
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    const e = (dia.funcoes.find((f) => f.funcaoId === cmt.id)?.escalados ?? [])
      .find((x) => x.militarId === prom1.id || x.militarId === prom2.id);
    if (e) primeiro = { data: d, militarId: e.militarId };
  }
  ok(!!primeiro, `um dos promovidos entra no ${cmt.nome} em ${primeiro?.data}`);
  ok(primeiro?.militarId === prom2.id,
    `e é o mais moderno (${prom2.nomeGuerra}) que tira primeiro`);
  ok(!!primeiro && primeiro.data >= hoje(), 'nunca antes de hoje');

  // Limpeza: os serviços deles e os dois militares.
  for (let i = -1; i <= 40; i++) {
    const d = addDias(hoje(), i);
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    for (const f of dia.funcoes ?? []) {
      for (const e of f.escalados ?? []) {
        if ([prom1.id, prom2.id].includes(e.militarId) || [prom1.id, prom2.id].includes(e.militarFolgaId)) {
          await api('DELETE', `/escala/escalacao/${e.id}`);
        }
      }
    }
  }
  const apagados = [];
  for (const m of criados) apagados.push((await api('DELETE', `/militares/${m.id}`)).status === 200);
  ok(apagados.every(Boolean), 'os dois promovidos de teste foram apagados');
}

secao('Remover da escala: o passado não vira aviso, e o retorno tem data');
{
  const sentinela = globalThis.__sentinelaId;
  const sdEP = posto('Sd EP');
  const novo = (await api('POST', '/militares', {
    nomeGuerra: 'ZZSAIDA', nomeCompleto: 'Saída de teste', postoId: sdEP.id,
    companhia: '1ª Cia', ativo: true,
    dataZeroPreta: addDias(hoje(), -10), dataZeroVermelha: addDias(hoje(), -10),
  })).dados;

  // Um serviço ANTES da saída: é histórico e não pode virar aviso.
  const diaAntes = addDias(hoje(), 2);
  const saiEm = addDias(hoje(), 5);
  ok(
    (await api('PUT', '/visao-geral/celula', {
      data: diaAntes, funcaoId: sentinela, militarId: novo.id, escalado: true,
    })).status === 200,
    `ZZSAIDA lançado em ${diaAntes}, antes de sair`,
  );

  const saida = await api('PUT', `/militares/${novo.id}/saida`, {
    dataSaida: saiEm, limparFuturos: true, motivo: 'Transferido no teste',
  });
  ok(saida.status === 200, `removido da escala a partir de ${saiEm}`);
  const depois = (await api('GET', '/militares')).dados.find((m) => m.id === novo.id);
  ok(depois.ativo === true,
    'com saída marcada para a frente ele continua ativo: ainda tira serviço até a véspera');
  ok(
    (await api('GET', `/escala/dia/${diaAntes}`)).dados
      .funcoes.find((f) => f.funcaoId === sentinela)
      .escalados.some((e) => e.militarId === novo.id),
    'e o serviço anterior à saída continua lançado',
  );
  const problemas = (await api('GET', '/escala/problemas')).dados;
  ok(
    !problemas.inativos.some((i) => i.militar.includes('ZZSAIDA')),
    'a conferência NÃO acusa o serviço anterior à saída — era o falso aviso relatado',
  );

  // Saída para hoje: aí sim ele sai das listas.
  await api('PUT', `/militares/${novo.id}/saida`, { dataSaida: hoje(), limparFuturos: true });
  const agora = (await api('GET', '/militares')).dados.find((m) => m.id === novo.id);
  ok(agora.ativo === false, 'saída para hoje desativa de verdade');

  // Retorno com data futura: a ponte entra como retirada da escala.
  const volta = addDias(hoje(), 4);
  const retorno = await api('POST', `/militares/${novo.id}/retornar`, { data: volta });
  ok(retorno.status === 201, `trazido de volta a partir de ${volta}`);
  ok(retorno.dados.ponte?.ate === addDias(volta, -1),
    `com retirada até a véspera do retorno (${retorno.dados.ponte?.ate})`);
  const voltou = (await api('GET', '/militares')).dados.find((m) => m.id === novo.id);
  ok(voltou.ativo === true && !voltou.dataSaida, 'o cadastro dele voltou ao efetivo');
  const dispensas = (await api('GET', '/dispensas')).dados.filter((d) => d.militarId === novo.id);
  ok(dispensas.length === 1, 'e há uma retirada cobrindo o período até a volta');

  // Limpeza
  for (const d of dispensas) await api('DELETE', `/dispensas/${d.id}`);
  for (let i = -1; i <= 10; i++) {
    const dia = (await api('GET', `/escala/dia/${addDias(hoje(), i)}`)).dados;
    for (const f of dia.funcoes ?? []) {
      for (const e of f.escalados ?? []) {
        if (e.militarId === novo.id) await api('DELETE', `/escala/escalacao/${e.id}`);
      }
    }
  }
  ok((await api('DELETE', `/militares/${novo.id}`)).status === 200, 'militar de teste apagado');
}

secao('Dispensar do dia anterior: a véspera também sai da escala');
{
  const sentinela = globalThis.__sentinelaId;
  const inicio = addDias(hoje(), 12);
  const vespera = addDias(inicio, -1);
  const mes = vespera.slice(0, 7);

  const alvo = (await api('GET', `/escala/dia/${vespera}`)).dados
    .candidatos.find((c) => c.postoId === posto('Sd EP').id && !c.dispensado);
  ok(!!alvo, `${alvo?.nomeGuerra} escolhido para a retirada com véspera`);

  const r = await api('POST', '/dispensas', {
    militarId: alvo.militarId, dataInicio: inicio, dias: 3,
    motivo: 'Viagem na véspera', dispensaDiaAnterior: true,
  });
  ok(r.status === 201, 'retirada lançada com "dispensar do dia anterior"');
  ok(r.dados.dispensaDiaAnterior === true, 'e o campo fica gravado');

  // Ele não pode estar escalado na véspera.
  ok(
    !(await api('GET', `/escala/dia/${vespera}`)).dados
      .funcoes.flatMap((f) => f.escalados)
      .some((e) => e.militarId === alvo.militarId),
    'a véspera foi liberada: ele não tira serviço nela',
  );
  // Nem a geração o põe lá.
  await api('POST', '/escala/aplicar');
  ok(
    !(await api('GET', `/escala/dia/${vespera}`)).dados
      .funcoes.flatMap((f) => f.escalados)
      .some((e) => e.militarId === alvo.militarId),
    'e a geração também não o escala na véspera',
  );

  // A planilha mostra a véspera como dia verde, com o aviso.
  const visao = (await api('GET', `/visao-geral?mes=${mes}`)).dados;
  const linha = visao.funcoes
    .flatMap((f) => f.militares)
    .find((m) => m.militarId === alvo.militarId);
  const faixa = linha?.dispensas.find((d) => d.vespera === vespera);
  ok(!!faixa, `a faixa da retirada começa na véspera (${faixa?.de}) e marca vespera=${faixa?.vespera}`);
  ok(faixa?.de === vespera, 'o primeiro dia fora, para a planilha, é a véspera');

  // Desmarcando, a véspera volta a valer.
  ok(
    (await api('PUT', `/dispensas/${r.dados.id}`, {
      militarId: alvo.militarId, dataInicio: inicio, dataFim: r.dados.dataFim,
      motivo: 'Viagem', dispensaDiaAnterior: false,
    })).status === 200,
    'a retirada é editada sem a véspera',
  );
  const visao2 = (await api('GET', `/visao-geral?mes=${mes}`)).dados;
  const linha2 = visao2.funcoes
    .flatMap((f) => f.militares)
    .find((m) => m.militarId === alvo.militarId);
  ok(
    linha2?.dispensas.every((d) => !d.vespera),
    'e a planilha deixa de marcar a véspera',
  );
  await api('DELETE', `/dispensas/${r.dados.id}`);
}


// ═══════ antiguidade por arrasto com militar antigo no posto
secao('Antiguidade: reordenar continua valendo com militar fora da escala no posto');
{
  const sdEP = posto('Sd EP');
  const hojeStr = hoje();

  // Um soldado que já saiu da escala, no meio do posto: era ele que travava a
  // reordenação, porque a tela não o mostra e o servidor o exigia na lista.
  const saiu = (await api('POST', '/militares', {
    nomeGuerra: 'ZZORDEM', nomeCompleto: 'Antigo de teste', postoId: sdEP.id,
    companhia: '1ª Cia', ativo: true,
  })).dados;
  ok(
    (await api('PUT', `/militares/${saiu.id}/saida`, { dataSaida: hojeStr, limparFuturos: true })).status === 200,
    'ZZORDEM saiu da escala hoje',
  );

  const doPosto = (await api('GET', `/militares?postoId=${sdEP.id}`)).dados;
  const naEscala = doPosto.filter((m) => !m.dataSaida || m.dataSaida > hojeStr);
  ok(naEscala.length >= 3, `${naEscala.length} soldados na escala e 1 fora, no mesmo posto`);

  // A lista que a TELA mostra (sem quem saiu) é aceita, e a ordem é gravada.
  const ordenada = [...naEscala].sort((a, b) => a.ordemAntiguidade - b.ordemAntiguidade);
  const trocada = [ordenada[1], ordenada[0], ...ordenada.slice(2)];
  const r = await api('PUT', '/militares/ordem', {
    postoId: sdEP.id, ids: trocada.map((m) => m.id),
  });
  ok(r.status === 200, `a lista sem o militar antigo é aceita (${r.status})`);
  const depois = (await api('GET', `/militares?postoId=${sdEP.id}`)).dados;
  const posicao = (id) => depois.find((m) => m.id === id).ordemAntiguidade;
  ok(posicao(trocada[0].id) === 1 && posicao(trocada[1].id) === 2,
    `a troca foi gravada: ${trocada[0].nomeGuerra} agora é o 1º`);
  ok(
    posicao(saiu.id) > naEscala.length,
    `e quem saiu ficou no fim da numeração (${posicao(saiu.id)}º), sem disputar posição`,
  );
  const numeros = depois
    .filter((m) => !m.dataSaida || m.dataSaida > hojeStr)
    .map((m) => m.ordemAntiguidade)
    .sort((a, b) => a - b);
  ok(
    numeros.every((n, i) => n === i + 1),
    `a numeração de quem está na escala é 1..${numeros.length}, sem buraco nem repetição`,
  );

  // Lista incompleta continua sendo recusada, e a recusa diz quem faltou.
  const incompleta = await api('PUT', '/militares/ordem', {
    postoId: sdEP.id, ids: trocada.slice(1).map((m) => m.id),
  });
  ok(incompleta.status === 400, 'lista incompleta é recusada');
  ok(
    (incompleta.dados?.message ?? '').includes(trocada[0].nomeGuerra),
    `e a recusa diz quem faltou: "${(incompleta.dados?.message ?? '').slice(0, 90)}…"`,
  );

  // Promoção: o promovido entra como o mais moderno DA ESCALA, sem buraco.
  const sgt = posto('3º Sgt');
  const paraPromover = (await api('POST', '/militares', {
    nomeGuerra: 'ZZORDEM2', nomeCompleto: 'Promovido de teste', postoId: sdEP.id,
    companhia: '1ª Cia', ativo: true,
  })).dados;
  const sgtAntes = (await api('GET', `/militares?postoId=${sgt.id}`)).dados
    .filter((m) => !m.dataSaida || m.dataSaida > hojeStr);
  ok(
    (await api('POST', `/militares/${paraPromover.id}/promover`, {
      postoId: sgt.id, data: hojeStr, resetarFolga: true,
    })).status === 201,
    'ZZORDEM2 promovido a 3º Sgt',
  );
  const promovido = (await api('GET', `/militares?postoId=${sgt.id}`)).dados
    .find((m) => m.id === paraPromover.id);
  ok(promovido.ordemAntiguidade === sgtAntes.length + 1,
    `ele entra como o ${promovido.ordemAntiguidade}º, logo depois dos ${sgtAntes.length} do posto`);

  // E a reordenação do posto novo funciona com ele dentro.
  const sgtDepois = (await api('GET', `/militares?postoId=${sgt.id}`)).dados
    .filter((m) => !m.dataSaida || m.dataSaida > hojeStr)
    .sort((a, b) => a.ordemAntiguidade - b.ordemAntiguidade);
  const r2 = await api('PUT', '/militares/ordem', {
    postoId: sgt.id, ids: sgtDepois.map((m) => m.id).reverse(),
  });
  ok(r2.status === 200, 'o posto novo também reordena normalmente');

  // Limpeza
  for (const m of [saiu, paraPromover]) {
    for (let i = -1; i <= 40; i++) {
      const dia = (await api('GET', `/escala/dia/${addDias(hoje(), i)}`)).dados;
      for (const f of dia.funcoes ?? []) {
        for (const e of f.escalados ?? []) {
          if (e.militarId === m.id || e.militarFolgaId === m.id) {
            await api('DELETE', `/escala/escalacao/${e.id}`);
          }
        }
      }
    }
    await api('DELETE', `/militares/${m.id}`);
  }
  ok(
    !(await api('GET', '/militares')).dados.some((m) => m.nomeGuerra.startsWith('ZZORDEM')),
    'militares de teste apagados',
  );
}


// ═══════ varredura de ponta a ponta com militares de teste, e a limpeza deles
secao('Varredura: militares de teste em cada companhia, usados em tudo e apagados');
{
  const t1 = globalThis.__t1;              // sargenteante da 1ª Cia
  const t2 = globalThis.__t2;              // sargenteante da 2ª Cia
  const sentinelaId = globalThis.__sentinelaId;
  const sdEP = posto('Sd EP').id;
  const antesDoTeste = (await api('GET', '/militares')).dados.length;

  // --- cadastrar: dois por companhia, com folga inicial e tipo de escala
  const criados = [];
  for (const [i, cia] of ['1ª Cia', '1ª Cia', '2ª Cia', '2ª Cia'].entries()) {
    const r = await api('POST', '/militares', {
      nomeGuerra: `ZZTESTE${i + 1}`,
      nomeCompleto: `Militar de Teste ${i + 1}`,
      postoId: sdEP,
      companhia: cia,
      ativo: true,
    });
    ok(r.status === 201, `ZZTESTE${i + 1} cadastrado na ${cia}`);
    if (r.dados?.id) criados.push({ ...r.dados, companhia: cia });
  }
  ok(criados.length === 4, `${criados.length} militares de teste no efetivo`);
  ok(
    (await api('GET', '/militares')).dados.length === antesDoTeste + 4,
    'o efetivo cresceu exatamente o que foi cadastrado',
  );

  // folga inicial em lote e tipo de escala por militar
  const folgaLote = await api('PUT', '/militares/folgas-lote', {
    militarIds: criados.map((m) => m.id),
    aplicarPreta: true, dataZeroPreta: addDias(hoje(), -9),
    aplicarVermelha: true, dataZeroVermelha: addDias(hoje(), -9),
    aplicarCorrida: true, dataZeroCorrida: addDias(hoje(), -9),
  });
  ok(folgaLote.status === 200, 'folga inicial dos quatro definida de uma vez');
  ok(
    (await api('PUT', `/militares/${criados[0].id}/escala`, { sistemaEscala: 'CORRIDA' })).status === 200,
    'ZZTESTE1 passou para escala corrida',
  );

  // --- aparecem como candidatos e na planilha do mês
  const diaT = addDias(hoje(), 33);
  const doDia = (await api('GET', `/escala/dia/${diaT}`)).dados;
  ok(
    criados.every((m) => doDia.candidatos.some((c) => c.militarId === m.id)),
    'os quatro aparecem entre os candidatos do dia',
  );
  const visao = (await api('GET', `/visao-geral?mes=${diaT.slice(0, 7)}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinelaId);
  ok(
    criados.every((m) => visao.militares.some((x) => x.militarId === m.id)),
    'e na Visualização geral, no bloco da Sentinela',
  );

  // --- o recorte do sargenteante vale sobre eles
  const visao1 = (await api('GET', `/visao-geral?mes=${diaT.slice(0, 7)}`, null, t1)).dados
    .funcoes.find((f) => f.funcaoId === sentinelaId);
  const linha = (id) => visao1.militares.find((x) => x.militarId === id);
  ok(linha(criados[0].id)?.podeEditar === true, 'o sargenteante da 1ª Cia edita os da 1ª Cia');
  ok(!linha(criados[2].id), 'e os da 2ª Cia não aparecem na planilha dele');

  // --- escalar pela célula e pelo editor do dia
  const porCelula = await api('PUT', '/visao-geral/celula', {
    data: diaT, funcaoId: sentinelaId, militarId: criados[0].id, escalado: true,
  }, t1);
  ok(porCelula.status === 200, 'ZZTESTE1 escalado pela célula, pelo sargenteante dele');
  const emLote = await api('PUT', '/visao-geral/dia', {
    data: diaT, funcaoId: sentinelaId,
    linhas: [{ militarId: criados[1].id, escalar: true }],
  }, t1);
  ok(emLote.status === 200 && emLote.dados.escalados === 1, 'ZZTESTE2 escalado pelo editor do dia');
  const naEscala = (await api('GET', `/escala/dia/${diaT}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinelaId);
  ok(
    [criados[0].id, criados[1].id].every((id) => naEscala.escalados.some((e) => e.militarId === id)),
    'os dois aparecem na Escala do dia — as duas telas gravam no mesmo lugar',
  );

  // --- troca simples dentro da companhia: aplica na hora
  const alvoT = naEscala.escalados.find((e) => e.militarId === criados[0].id);
  const trocaDentro = await api('POST', '/trocas', {
    escalacaoAId: alvoT.id,
    militarEntraId: criados[1].id,
    justificativa: 'Varredura: troca dentro da companhia.',
  }, t1);
  ok(trocaDentro.status === 400, 'não troca com quem já está de serviço no mesmo dia');
  ok(
    (await api('GET', '/trocas')).dados.every((t) => t.justificativa !== 'Varredura: troca dentro da companhia.'),
    'e a troca recusada não fica pendurada como pendente',
  );

  // ZZTESTE3 é da 2ª Cia: pelo menu, o sargenteante da 1ª não pode escolhê-lo,
  // mas pelo pedido ele pode — e aí espera o aceite da 2ª Cia.
  const pedidoCruzado = await api('POST', '/trocas', {
    escalacaoAId: alvoT.id,
    militarEntraId: criados[2].id,
    justificativa: 'Varredura: pedido para militar de outra companhia.',
  }, t1);
  ok(pedidoCruzado.dados.status === 'PENDENTE', 'pedido para militar da 2ª Cia fica pendente');
  const paraT2 = (await api('GET', '/trocas', null, t2)).dados
    .find((t) => t.id === pedidoCruzado.dados.id);
  ok(paraT2?.aguardandoVoce === true, 'e chega ao sargenteante da 2ª Cia como pendente dele');
  const aceiteT2 = await api('PUT', `/trocas/${pedidoCruzado.dados.id}/responder`,
    { aceitar: true, resposta: 'Pode levar.' }, t2);
  ok(aceiteT2.dados.status === 'AGUARDANDO_GERENTE', 'com o aceite dele, sobe ao gerente');
  const confirmado = await api('PUT', `/trocas/${pedidoCruzado.dados.id}/responder`, { aceitar: true });
  ok(confirmado.dados.status === 'ACEITA', 'o gerente confirma');
  const depoisDaTroca = (await api('GET', `/escala/dia/${diaT}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinelaId)
    .escalados.find((e) => e.id === alvoT.id);
  ok(depoisDaTroca.militarId === criados[2].id, 'ZZTESTE3 assumiu o serviço');
  ok(depoisDaTroca.militarFolgaId === criados[0].id, 'e a folga ficou com ZZTESTE1, o titular');

  // --- desfazer a troca: a folga volta para quem aparece
  ok(
    (await api('DELETE', `/trocas/em-vigor/${alvoT.id}`)).status === 200,
    'a troca em vigor é desfeita',
  );
  ok(
    (await api('GET', '/trocas/em-vigor')).dados.every((t) => t.escalacaoId !== alvoT.id),
    'e sai da lista de trocas em vigor',
  );

  // --- rendição com militar de teste, e a folga de AMBOS
  const comRendicao = await api('PUT', `/escala/dia/${diaT}`, {
    funcoes: [{
      funcaoId: sentinelaId,
      companhia: alvoT.companhia || undefined,
      lancamentos: (await api('GET', `/escala/dia/${diaT}`)).dados
        .funcoes.find((f) => f.funcaoId === sentinelaId)
        .escalados.filter((e) => (e.companhia || '') === (alvoT.companhia || ''))
        .map((e) => ({
          militarId: e.militarId,
          textoLivre: e.textoLivre ?? null,
          militarFolgaId: e.militarFolgaId ?? null,
          zeraFolga: e.zeraFolga,
          ...(e.id === alvoT.id
            ? { militarRendicaoId: criados[3].id, folgaRendicao: 'AMBOS' }
            : {}),
        })),
    }],
  });
  ok(comRendicao.status === 200, 'rendição lançada com ZZTESTE4 e folga para AMBOS');

  // --- apagar militar com histórico é barrado, e a mensagem explica
  const barrado = await api('DELETE', `/militares/${criados[2].id}`);
  ok(barrado.status === 400, `militar com serviço não é apagado (${barrado.status})`);
  ok(
    (barrado.dados?.message ?? '').includes('serviço'),
    `a recusa explica por quê: "${(barrado.dados?.message ?? '').slice(0, 60)}…"`,
  );
  const barradoRendicao = await api('DELETE', `/militares/${criados[3].id}`);
  ok(barradoRendicao.status === 400,
    'quem só aparece como rendição também é barrado, com explicação e não erro de servidor');
  ok(
    (barradoRendicao.dados?.message ?? '').includes('rendi'),
    `e a mensagem cita a rendição: "${(barradoRendicao.dados?.message ?? '').slice(0, 70)}…"`,
  );

  // --- dispensa tira do serviço e libera a vaga
  const dispensa = await api('POST', '/dispensas', {
    militarId: criados[1].id,
    dataInicio: diaT,
    dataFim: addDias(diaT, 2),
    motivo: 'Varredura: dispensa de teste',
  });
  ok(dispensa.status === 201, 'ZZTESTE2 retirado da escala por três dias');
  const semEle = (await api('GET', `/escala/dia/${diaT}`)).dados
    .funcoes.find((f) => f.funcaoId === sentinelaId);
  ok(
    !semEle.escalados.some((e) => e.militarId === criados[1].id),
    'e ele saiu do serviço daquele dia',
  );

  // --- solicitação escrita: abrir, marcar lida, responder
  const solic = await api('POST', '/solicitacoes', {
    dataServico: diaT,
    descricao: 'Varredura: pedido escrito de teste.',
  }, t1);
  ok(solic.status === 201, 'o sargenteante abre solicitação escrita');
  ok((await api('GET', '/solicitacoes/pendencias')).dados.solicitacoes >= 1,
    'e ela entra na contagem de pendências do gerente');
  ok((await api('PUT', `/solicitacoes/${solic.dados.id}/lida`, { lida: true })).status === 200,
    'o gerente marca como lida');
  ok(
    (await api('PUT', `/solicitacoes/${solic.dados.id}/responder`,
      { status: 'ACEITA', resposta: 'Resolvido na varredura.' })).status === 200,
    'e responde',
  );

  // --- documentos e tela da tropa continuam saindo com eles na escala
  ok((await api('GET', `/escala/bi/${diaT}`)).status === 200, 'o BI do dia é gerado');
  const xlsx = await fetch(`${BASE}/escala/baixar?inicio=${diaT}&fim=${addDias(diaT, 3)}`,
    { headers: { Authorization: `Bearer ${token}` } });
  ok(xlsx.status === 200, 'a escala baixa em .xlsx');
  ok(
    (xlsx.headers.get('content-type') ?? '').includes('spreadsheet'),
    `com o tipo certo de arquivo: ${(xlsx.headers.get('content-type') ?? '').slice(0, 40)}`,
  );
  ok((await api('GET', '/publico/militares', null, null)).status === 200,
    'a tela da tropa lista os militares sem precisar de sessão');
  ok((await api('GET', `/publico/previsao/${criados[0].id}`, null, null)).status === 200,
    'e a previsão de um militar de teste também');

  // ─────────────────────────── limpeza: nada de teste fica para trás
  // Escalação primeiro (é ela que trava o apagamento), depois o militar.
  for (const t of (await api('GET', '/trocas')).dados) {
    if ((t.justificativa ?? '').startsWith('Varredura')) {
      await api('DELETE', `/trocas/${t.id}`);
    }
  }
  await api('DELETE', `/solicitacoes/${solic.dados.id}`);
  await api('DELETE', `/dispensas/${dispensa.dados.id}`);
  for (let i = -1; i <= 40; i++) {
    const d = addDias(hoje(), i);
    const dia = (await api('GET', `/escala/dia/${d}`)).dados;
    for (const f of dia.funcoes ?? []) {
      for (const e of f.escalados ?? []) {
        const toca = criados.some(
          (m) => m.id === e.militarId || m.id === e.militarFolgaId || m.id === e.militarRendicaoId,
        );
        if (toca) await api('DELETE', `/escala/escalacao/${e.id}`);
      }
    }
  }
  const apagados = [];
  for (const m of criados) {
    const r = await api('DELETE', `/militares/${m.id}`);
    apagados.push(r.status === 200);
  }
  ok(apagados.every(Boolean), 'os quatro militares de teste foram apagados');

  const efetivoFinal = (await api('GET', '/militares')).dados;
  ok(efetivoFinal.length === antesDoTeste,
    `o efetivo voltou a ${efetivoFinal.length} militares, como antes da varredura`);
  ok(
    !efetivoFinal.some((m) => m.nomeGuerra.startsWith('ZZTESTE')),
    'nenhum nome de teste sobrou no efetivo',
  );
  ok(
    (await api('GET', '/trocas')).dados.every((t) => !(t.justificativa ?? '').startsWith('Varredura')),
    'nenhum pedido de troca de teste sobrou',
  );
  ok(
    (await api('GET', '/solicitacoes')).dados.every((s) => !s.descricao.startsWith('Varredura')),
    'nenhuma solicitação de teste sobrou',
  );
  ok(
    (await api('GET', '/dispensas')).dados.every((d) => !(d.motivo ?? '').startsWith('Varredura')),
    'nenhuma retirada de teste sobrou',
  );
}

console.log(`\n\x1b[1m${total - falhas}/${total} verificações passaram\x1b[0m`);
if (falhas) { console.log(`\x1b[31m${falhas} falha(s)\x1b[0m`); process.exit(1); }
