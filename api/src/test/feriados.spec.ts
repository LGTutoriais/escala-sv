import { feriadosNacionais, feriadosNoPeriodo, pascoa } from '../common/feriados';

let falhas = 0;
let total = 0;
const ok = (c: boolean, m: string) => {
  total++;
  console.log(c ? `  \x1b[32m✓\x1b[0m ${m}` : `  \x1b[31m✗ FALHOU:\x1b[0m ${m}`);
  if (!c) falhas++;
};
const secao = (t: string) => console.log(`\n\x1b[1m${t}\x1b[0m`);

secao('Páscoa, de onde saem os feriados móveis');
// Datas conferidas contra o calendário gregoriano.
const PASCOAS: Record<number, string> = {
  2024: '2024-03-31',
  2025: '2025-04-20',
  2026: '2026-04-05',
  2027: '2027-03-28',
  2030: '2030-04-21',
  2038: '2038-04-25',
};
for (const [ano, esperado] of Object.entries(PASCOAS)) {
  ok(pascoa(Number(ano)) === esperado, `Páscoa de ${ano}: ${pascoa(Number(ano))}`);
}

secao('Feriados nacionais fixos');
{
  const f2026 = feriadosNacionais(2026);
  const tem = (data: string, nome: string) =>
    f2026.some((x) => x.data === data && x.nome === nome);
  ok(tem('2026-01-01', 'Confraternização Universal'), '1º de janeiro');
  ok(tem('2026-04-21', 'Tiradentes'), 'Tiradentes');
  ok(tem('2026-05-01', 'Dia do Trabalho'), '1º de maio');
  ok(tem('2026-09-07', 'Independência do Brasil'), 'Sete de Setembro');
  ok(tem('2026-10-12', 'Nossa Senhora Aparecida'), 'Padroeira');
  ok(tem('2026-11-02', 'Finados'), 'Finados');
  ok(tem('2026-11-15', 'Proclamação da República'), 'Proclamação da República');
  ok(tem('2026-12-25', 'Natal'), 'Natal');
}

secao('Feriados móveis acompanham a Páscoa');
{
  const f = feriadosNacionais(2026);
  const data = (nome: string) => f.filter((x) => x.nome === nome).map((x) => x.data);
  ok(JSON.stringify(data('Carnaval')) === '["2026-02-16","2026-02-17"]', 'Carnaval cai na segunda e na terça');
  ok(data('Sexta-feira Santa')[0] === '2026-04-03', 'Sexta-feira Santa dois dias antes da Páscoa');
  ok(data('Corpus Christi')[0] === '2026-06-04', 'Corpus Christi 60 dias depois');
  ok(f.filter((x) => x.movel).length === 4, 'quatro datas móveis ao todo');
}

secao('Consciência Negra: nacional só a partir de 2024');
{
  const em2023 = feriadosNacionais(2023).some((x) => x.nome === 'Consciência Negra');
  const em2024 = feriadosNacionais(2024).some((x) => x.nome === 'Consciência Negra');
  ok(!em2023, 'não aparece em 2023');
  ok(em2024, 'aparece de 2024 em diante');
}

secao('Repetição automática em qualquer ano');
{
  for (const ano of [2025, 2026, 2027, 2030, 2040]) {
    const f = feriadosNacionais(ano);
    ok(
      f.some((x) => x.data === `${ano}-12-25`) && f.length >= 12,
      `${ano}: ${f.length} feriados, Natal incluído`,
    );
  }
}

secao('Busca por período');
{
  const nov = feriadosNoPeriodo('2026-11-01', '2026-11-30');
  ok(nov.size === 3, `novembro de 2026 tem 3 feriados (${[...nov.keys()].join(', ')})`);
  const virada = feriadosNoPeriodo('2026-12-20', '2027-01-10');
  ok(
    virada.has('2026-12-25') && virada.has('2027-01-01'),
    'um período que atravessa o ano traz os feriados dos dois',
  );
  ok(feriadosNoPeriodo('2026-03-10', '2026-03-20').size === 0, 'período sem feriado volta vazio');
}

console.log(`\n\x1b[1m${total - falhas}/${total} verificações passaram\x1b[0m`);
if (falhas > 0) process.exit(1);
