import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissoesGuard } from '../auth/guards';
import {
  DESCRICAO_PERMISSOES,
  PADRAO_OPERADOR,
  PERMISSOES,
  Permissao,
  permissoesDe,
  podeUsar,
} from '../common/permissoes';
import { PERMISSAO_METADATA, UsuarioAtual } from '../auth/usuario-atual';

let falhas = 0;
let total = 0;
const ok = (c: boolean, m: string) => {
  total++;
  console.log(c ? `  \x1b[32m✓\x1b[0m ${m}` : `  \x1b[31m✗ FALHOU:\x1b[0m ${m}`);
  if (!c) falhas++;
};
const secao = (t: string) => console.log(`\n\x1b[1m${t}\x1b[0m`);

secao('Catálogo');
ok(PERMISSOES.length === 17, `${PERMISSOES.length} funcionalidades`);
ok(new Set(PERMISSOES).size === PERMISSOES.length, 'sem chave repetida');
ok(
  PERMISSOES.every((p) => !!DESCRICAO_PERMISSOES[p]?.rotulo && !!DESCRICAO_PERMISSOES[p]?.ajuda),
  'toda funcionalidade tem rótulo e explicação para a tela',
);
ok(
  PADRAO_OPERADOR.every((p) => (PERMISSOES as readonly string[]).includes(p)),
  'o padrão do operador só cita funcionalidades que existem',
);

secao('Quem pode o quê');
ok(
  permissoesDe({ papel: 'ADMIN', permissoes: [] }).length === PERMISSOES.length,
  'o gerente usa tudo, mesmo com a lista vazia no banco',
);
ok(
  permissoesDe({ papel: 'ADMIN', permissoes: ['ESCALA_DIA'] }).length === PERMISSOES.length,
  'lista guardada não diminui o gerente',
);
{
  // O ponto principal: a atualização não pode tirar acesso de quem já trabalhava.
  const antigo = permissoesDe({ papel: 'OPERADOR', permissoes: null });
  ok(antigo.join() === PADRAO_OPERADOR.join(), 'operador sem lista recebe o padrão histórico');
  ok(podeUsar({ papel: 'OPERADOR', permissoes: null }, 'ESCALA_DIA'), 'e com ele lança a escala do dia');
  ok(
    !podeUsar({ papel: 'OPERADOR', permissoes: null }, 'BACKUP'),
    'mas não cai no backup por acidente',
  );
}
{
  const so = { papel: 'OPERADOR', permissoes: ['BAIXAR_ESCALA'] as Permissao[] };
  ok(podeUsar(so, 'BAIXAR_ESCALA'), 'lista explícita de um item libera aquele item');
  ok(!podeUsar(so, 'ESCALA_DIA'), 'e fecha o resto, inclusive o que era padrão');
}

secao('O guarda da rota');
const guarda = new PermissoesGuard(new Reflector());
const contexto = (exigida: Permissao | undefined, usuario?: Partial<UsuarioAtual>) =>
  ({
    getHandler: () => {
      const h = () => undefined;
      if (exigida) Reflect.defineMetadata(PERMISSAO_METADATA, exigida, h);
      return h;
    },
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => ({ user: usuario }) }),
  }) as unknown as ExecutionContext;

ok(guarda.canActivate(contexto(undefined, { permissoes: [] })) === true, 'rota sem @Permite passa');
ok(
  guarda.canActivate(contexto('EFETIVO', { permissoes: ['EFETIVO'] })) === true,
  'rota liberada passa',
);
{
  let erro: unknown;
  try {
    guarda.canActivate(contexto('BACKUP', { permissoes: ['ESCALA_DIA'] }));
  } catch (e) {
    erro = e;
  }
  ok(erro instanceof ForbiddenException, 'rota não liberada é recusada com 403');
  const msg = (erro as ForbiddenException)?.message ?? '';
  ok(
    msg.includes(DESCRICAO_PERMISSOES.BACKUP.rotulo),
    `a mensagem diz o que falta pelo nome da tela: "${msg}"`,
  );
}
{
  // Sem sessão o JwtAuthGuard já barraria, mas o guarda não pode confiar nisso.
  let erro: unknown;
  try {
    guarda.canActivate(contexto('EFETIVO', undefined));
  } catch (e) {
    erro = e;
  }
  ok(erro instanceof ForbiddenException, 'requisição sem usuário é recusada');
}

console.log(`\n${total - falhas}/${total} verificações passaram`);
process.exit(falhas ? 1 : 0);
