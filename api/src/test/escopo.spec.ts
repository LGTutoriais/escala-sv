import { podeEditarMilitar, podeEditarVaga, podeGerenciarMilitar } from '../common/escopo';
import { UsuarioAtual } from '../auth/usuario-atual';

let f = 0, t = 0;
const ok = (c: boolean, m: string) => { t++; console.log(c ? `  ✓ ${m}` : `  ✗ FALHOU: ${m}`); if (!c) f++; };

const op = (over: Partial<UsuarioAtual> = {}): UsuarioAtual => ({
  id: 2, login: 'sgt', nome: 'Sargenteante', papel: 'OPERADOR',
  funcoesPermitidas: [], companhias: [], permissoes: ['ESCALA_DIA', 'VISAO_GERAL'],
  ...over,
});

console.log('\nEscopo do operador: função e companhia');
{
  const gerente = op({ papel: 'ADMIN' });
  ok(podeEditarVaga(gerente, 99, '2ª Cia'), 'o gerente edita qualquer vaga');
}
{
  // O bug relatado: sem função marcada, a Visualização geral deixava editar tudo.
  const semNada = op({ funcoesPermitidas: [] });
  ok(!podeEditarVaga(semNada, 1, ''), 'sem função marcada, não edita nada');
  ok(!podeEditarVaga(semNada, 1, '2ª Cia'), 'nem com companhia');
}
{
  const soPlantoes = op({ funcoesPermitidas: [7, 8] });
  ok(podeEditarVaga(soPlantoes, 7, ''), 'edita a função liberada');
  ok(podeEditarVaga(soPlantoes, 8, '2ª Cia'), 'e a outra');
  ok(!podeEditarVaga(soPlantoes, 1, ''), 'mas não o Oficial de Dia, que não foi liberado');
  ok(!podeEditarVaga(soPlantoes, 1, '2ª Cia'), 'nem a vaga da companhia dele nessa função');
}
{
  const daSegunda = op({ funcoesPermitidas: [7], companhias: ['2ª Cia'] });
  ok(podeEditarVaga(daSegunda, 7, '2ª Cia'), 'edita a vaga da companhia dele');
  ok(podeEditarVaga(daSegunda, 7, '2ª cia'), 'comparando sem caixa');
  ok(!podeEditarVaga(daSegunda, 7, '1ª Cia'), 'não edita a vaga de outra companhia');
  ok(podeEditarVaga(daSegunda, 7, ''), 'vaga sem dono é de quem tem a função');
}
{
  const semRecorte = op({ funcoesPermitidas: [7], companhias: [] });
  ok(podeEditarVaga(semRecorte, 7, '1ª Cia'), 'usuário sem recorte mexe em qualquer vaga da função');
}

console.log('\nMexer num militar dentro de uma função (a planilha do mês)');
/** Soldado: graduação que o sargenteante edita. */
const sd = (companhia: string) => ({ nomeGuerra: 'SILVA', companhia, posto: { soGerenteEdita: false } });
/** Cabo para cima: graduação que só o gerente edita. */
const cb = (companhia: string) => ({ nomeGuerra: 'SOUZA', companhia, posto: { soGerenteEdita: true } });
{
  const daSegunda = op({ funcoesPermitidas: [7], companhias: ['2ª Cia'] });
  ok(podeEditarMilitar(daSegunda, 7, sd('2ª Cia')), 'mexe em soldado da companhia dele');
  ok(podeEditarMilitar(daSegunda, 7, sd('2ª cia')), 'comparando sem caixa');
  // O furo: militar de companhia que não é dona de vaga naquela função caía na
  // "vaga sem dono" e ficava liberado para qualquer um com a função.
  ok(!podeEditarMilitar(daSegunda, 7, sd('1ª Cia')), 'NÃO mexe em militar de outra companhia');
  ok(!podeEditarMilitar(daSegunda, 7, sd('')), 'nem em militar sem companhia cadastrada');
  ok(!podeEditarMilitar(daSegunda, 1, sd('2ª Cia')), 'nem na função que não foi liberada');

  const semRecorte = op({ funcoesPermitidas: [7], companhias: [] });
  ok(
    podeEditarMilitar(semRecorte, 7, sd('1ª Cia')),
    'operador sem recorte de companhia mexe em qualquer soldado das funções dele',
  );
  ok(podeEditarMilitar(op({ papel: 'ADMIN' }), 99, cb('qualquer')), 'o gerente mexe em todos');
}

console.log('\nDe cabo para cima é do gerente (o segundo furo relatado)');
{
  const daSegunda = op({ funcoesPermitidas: [7], companhias: ['2ª Cia'] });
  ok(!podeEditarMilitar(daSegunda, 7, cb('2ª Cia')),
    'o sargenteante NÃO mexe em cabo da própria companhia dentro da função dele');
  ok(!podeGerenciarMilitar(daSegunda, cb('2ª Cia')),
    'nem fora de função: retirar da escala, tipo de escala, nada');
  ok(podeGerenciarMilitar(daSegunda, sd('2ª Cia')), 'mas mexe no soldado da companhia dele');
  ok(!podeGerenciarMilitar(daSegunda, sd('1ª Cia')), 'e não no soldado de outra companhia');

  const semRecorte = op({ funcoesPermitidas: [7], companhias: [] });
  ok(!podeGerenciarMilitar(semRecorte, cb('1ª Cia')),
    'operador sem recorte de companhia também para no cabo: a graduação vale sempre');
  ok(podeGerenciarMilitar(op({ papel: 'ADMIN' }), cb('1ª Cia')),
    'só o gerente mexe de cabo para cima');
  // Graduação sem o campo preenchido (cadastro antigo, antes da coluna) não
  // deve travar o sargenteante por acidente.
  ok(podeGerenciarMilitar(daSegunda, { companhia: '2ª Cia', posto: null }),
    'militar sem graduação carregada cai na regra da companhia, sem travar');
}

console.log(`\n${t - f}/${t} verificações passaram`);
process.exit(f ? 1 : 0);
