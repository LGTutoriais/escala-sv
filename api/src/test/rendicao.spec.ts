import { donosDaFolga, ocupadosPor, folgaAtual } from '../escala/planejador';

let f = 0, t = 0;
const ok = (c: boolean, m: string) => { t++; console.log(c ? `  ✓ ${m}` : `  ✗ FALHOU: ${m}`); if (!c) f++; };

console.log('\nQuem gasta a folga do serviço');
ok(donosDaFolga({ militarId: 1 }).join() === '1', 'serviço comum: o próprio militar');
ok(donosDaFolga({ militarId: null }).join() === '', 'vaga de texto livre: ninguém');
ok(
  donosDaFolga({ militarId: 2, militarFolgaId: 1 }).join() === '1',
  'troca: a folga é do titular, não de quem aparece',
);

console.log('\nRendição');
ok(
  donosDaFolga({ militarId: 1, militarRendicaoId: 2 }).join() === '1',
  'sem política declarada, a folga fica com o titular (padrão conservador)',
);
ok(
  donosDaFolga({ militarId: 1, militarRendicaoId: 2, folgaRendicao: 'TITULAR' }).join() === '1',
  'TITULAR: só o titular',
);
ok(
  donosDaFolga({ militarId: 1, militarRendicaoId: 2, folgaRendicao: 'RENDICAO' }).join() === '2',
  'RENDICAO: só quem rendeu',
);
ok(
  donosDaFolga({ militarId: 1, militarRendicaoId: 2, folgaRendicao: 'AMBOS' }).join() === '1,2',
  'AMBOS: os dois zeram a folga',
);
ok(
  donosDaFolga({ militarId: 2, militarFolgaId: 1, militarRendicaoId: 3, folgaRendicao: 'AMBOS' })
    .join() === '1,3',
  'troca com rendição: o titular da troca e quem rendeu, não quem aparece',
);
ok(
  donosDaFolga({ militarId: 1, militarRendicaoId: 1, folgaRendicao: 'AMBOS' }).join() === '1',
  'render a si mesmo não duplica a folga',
);

console.log('\nQuem fica ocupado no dia');
ok(ocupadosPor({ militarId: 1 }).join() === '1', 'serviço comum ocupa um');
ok(
  ocupadosPor({ militarId: 2, militarFolgaId: 1, militarRendicaoId: 3 }).sort().join() === '1,2,3',
  'troca com rendição ocupa os três: ninguém pega outro serviço no mesmo dia',
);
ok(ocupadosPor({ militarId: null }).join() === '', 'vaga de texto livre não ocupa ninguém');

console.log('\nA folga de quem rendeu realmente zera');
{
  const militar = {
    id: 2, nomeGuerra: 'B', postoId: 3, ordemAntiguidade: 2,
    dataZeroPreta: '2026-01-01', dataZeroVermelha: null, dataZeroCorrida: null,
    habilitadoMotorista: false, companhia: '', funcoesBloqueadas: [],
  };
  const servico = {
    data: '2026-01-15', funcaoId: 10, militarId: 1, militarRendicaoId: 2,
    folgaRendicao: 'AMBOS' as const, postoId: 3, tipoEscala: 'PRETA' as const, zeraFolga: true,
  };
  const comRendicao = folgaAtual([servico], militar, '2026-01-20');
  ok(comRendicao.PRETA.ultimoZero === '2026-01-15',
    'com folga para AMBOS, a conta de quem rendeu passa a correr do dia do serviço');

  const soTitular = folgaAtual([{ ...servico, folgaRendicao: 'TITULAR' as const }], militar, '2026-01-20');
  ok(soTitular.PRETA.ultimoZero === '2026-01-01',
    'com folga para o titular, a de quem rendeu não é mexida');
}

console.log(`\n${t - f}/${t} verificações passaram`);
process.exit(f ? 1 : 0);
