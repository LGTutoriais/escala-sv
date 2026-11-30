import { dataComFolgaDeEscala, diasDeFolgaNaEscala, tipoDoDia } from '../escala/planejador';

let f = 0, t = 0;
const ok = (c: boolean, m: string) => { t++; console.log(c ? `  ✓ ${m}` : `  ✗ FALHOU: ${m}`); if (!c) f++; };

// 2026-01-05 é segunda. Semana: seg..sex preta, sáb/dom vermelha.
console.log('\nFolga contada em dias da escala');
ok(tipoDoDia('2026-01-05', {}) === 'PRETA', 'segunda 05/01 é preta');
ok(tipoDoDia('2026-01-10', {}) === 'VERMELHA', 'sábado 10/01 é vermelha');

// Serviço na quinta 08/01. Na sexta 09/01: 1 dia de folga preta.
ok(diasDeFolgaNaEscala('2026-01-08', '2026-01-09', 'PRETA', {}) === 1, 'serviço na quinta, sexta = 1 dia de folga preta');
// Na segunda 12/01: passaram sex(1), seg(2) — sábado e domingo não contam.
ok(diasDeFolgaNaEscala('2026-01-08', '2026-01-12', 'PRETA', {}) === 2, 'na segunda seguinte = 2 (sáb e dom não contam na preta)');
// Calendário diria 4.
ok(diasDeFolgaNaEscala('2026-01-08', '2026-01-12', 'CORRIDA', {}) === 4, 'em corrida, o mesmo intervalo = 4 dias');
// Vermelha: serviço no sábado 10/01, no domingo 11/01 = 1.
ok(diasDeFolgaNaEscala('2026-01-10', '2026-01-11', 'VERMELHA', {}) === 1, 'serviço no sábado, domingo = 1 de folga vermelha');
// Até o sábado seguinte 17/01 = dom(1) + sáb(2).
ok(diasDeFolgaNaEscala('2026-01-10', '2026-01-17', 'VERMELHA', {}) === 2, 'até o sábado seguinte = 2 na vermelha');
// Feriado no meio da semana entra na vermelha e sai da preta.
const comFeriado = { '2026-01-07': 'VERMELHA' as const };
ok(diasDeFolgaNaEscala('2026-01-05', '2026-01-09', 'PRETA', comFeriado) === 3, 'quarta virada vermelha sai da conta preta (3, não 4)');
ok(diasDeFolgaNaEscala('2026-01-05', '2026-01-09', 'VERMELHA', comFeriado) === 1, 'e entra na conta vermelha');
// O dia do próprio serviço não conta.
ok(diasDeFolgaNaEscala('2026-01-05', '2026-01-05', 'PRETA', {}) === 0, 'no próprio dia do serviço, folga 0');
// Data futura não dá negativo.
ok(diasDeFolgaNaEscala('2026-01-10', '2026-01-05', 'PRETA', {}) === 0, 'zero posterior à referência não dá negativo');

console.log('\nA correção à mão é o inverso exato da conta da tela');
{
  // Quinta 08/01. Pedir "2 de folga preta" tem de cair na terça 06/01, não no
  // dia 06 por subtração de calendário com fim de semana no meio.
  const d = dataComFolgaDeEscala(2, '2026-01-08', 'PRETA', {});
  ok(d === '2026-01-06', `2 de folga preta em 08/01 vem de ${d} (terça)`);
  ok(diasDeFolgaNaEscala(d, '2026-01-08', 'PRETA', {}) === 2, 'e a volta confere: 2');
}
{
  // Segunda 12/01: 2 de folga preta vem da quinta 08/01, pulando o fim de semana.
  const d = dataComFolgaDeEscala(2, '2026-01-12', 'PRETA', {});
  ok(d === '2026-01-08', `2 de folga preta na segunda vem de ${d}, pulando o fim de semana`);
  ok(diasDeFolgaNaEscala(d, '2026-01-12', 'PRETA', {}) === 2, 'e a volta confere: 2');
}
{
  // Vermelha: 2 de folga no sábado 17/01 — contando o próprio sábado e o
  // domingo 11, a data que fecha a conta é 10/01.
  const d = dataComFolgaDeEscala(2, '2026-01-17', 'VERMELHA', {});
  ok(d === '2026-01-10', `2 de folga vermelha no sábado vem de ${d}`);
  ok(diasDeFolgaNaEscala(d, '2026-01-17', 'VERMELHA', {}) === 2, 'e a volta confere: 2');
}
{
  const d = dataComFolgaDeEscala(4, '2026-01-12', 'CORRIDA', {});
  ok(d === '2026-01-08', 'em corrida é a diferença de calendário mesmo');
}
ok(dataComFolgaDeEscala(0, '2026-01-08', 'PRETA', {}) === '2026-01-08',
  'folga 0 é o próprio dia');
{
  // Ida e volta em qualquer dia e qualquer escala: é o contrato.
  let erros = 0;
  for (const tipo of ['PRETA', 'VERMELHA', 'CORRIDA'] as const) {
    for (let dia = 1; dia <= 28; dia++) {
      const ate = `2026-01-${String(dia).padStart(2, '0')}`;
      for (const n of [0, 1, 3, 7, 15]) {
        const d = dataComFolgaDeEscala(n, ate, tipo, {});
        if (diasDeFolgaNaEscala(d, ate, tipo, {}) !== n) erros++;
      }
    }
  }
  ok(erros === 0, `ida e volta fecham em 420 combinações (${erros} erro(s))`);
}

console.log(`\n${t - f}/${t} verificações passaram`);
process.exit(f ? 1 : 0);
