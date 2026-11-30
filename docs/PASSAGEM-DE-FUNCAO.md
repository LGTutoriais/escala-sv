# Passagem de função — Escala de Serviço

Para quem vai assumir a manutenção desta aplicação, com ou sem ajuda de IA.

A primeira seção é um **prompt pronto para colar** no assistente. O resto é o
contexto que você mesmo precisa ter: o que a aplicação faz, por que ela é
assim, onde mexer e o que não quebrar.

---

## 1. Prompt inicial para colar no assistente

Copie daqui até o fim do bloco e cole como primeira mensagem. Depois descreva o
que você quer mudar.

```text
Você vai me ajudar a manter a "Escala de Serviço", aplicação web que monta a
escala de serviço de uma Organização Militar do Exército Brasileiro. Ela está
em produção e substituiu uma planilha.

CONTEXTO DE USO
- Usuários: o sargenteante ("brigada"), que edita, e a tropa, que consulta.
- Vocabulário é militar e está no código em português: posto/graduação, escala
  preta (dia de expediente) e vermelha (sem expediente), folga, dispensa,
  vaga, Boletim Interno (BI), Previsão de Escala.
- Erro aqui tem custo real: militar escalado de folga, ou dois serviços
  seguidos, viram problema de pessoal no quartel.

PILHA
- api/  NestJS 12 + TypeORM 0.3 + MySQL 8.4, TypeScript. Porta interna 3000.
- web/  Workspace Angular 22 com DUAS aplicações e uma pasta compartilhada:
        projects/viewer (tela da tropa), projects/admin (painel do brigada),
        projects/shared (tipos, formatação e componentes comuns).
        Componentes standalone, signals, @if/@for. Sem NgModules.
- Docker Compose com três serviços: escala-db, escala-api, escala-web (nginx).
- nginx na porta 80 serve a tela da tropa em / e o painel em /admin, e
  encaminha /api/. Uma porta só: a VPN libera apenas 80 e 443.

REGRA CENTRAL, QUE NÃO PODE SER QUEBRADA
A folga de um militar é a DATA do último serviço dele em cada escala, nunca um
contador de quantos serviços tirou. Há três contas independentes: preta,
vermelha e corrida. Apagar um serviço faz a folga voltar sozinha, porque ela é
derivada da data. Qualquer mudança que introduza contagem acumulada está errada.

COMO EU QUERO QUE VOCÊ TRABALHE
1. Leia docs/PASSAGEM-DE-FUNCAO.md e README.md antes de propor qualquer coisa.
   O README tem as regras de negócio; este documento tem a arquitetura e as
   armadilhas conhecidas.
2. Toda regra de escala nova entra em api/src/escala/planejador.ts, que é uma
   função pura, e ganha teste em api/src/test/planejador.spec.ts. Teste primeiro
   quando der: é mais rápido que subir a aplicação para conferir.
3. Rode a suíte antes de dizer que terminou:
      cd api && npx tsc -p tsconfig.json && \
        for f in planejador csv boletim feriados folga escopo \
                 permissoes rendicao sql-dump; do \
          node dist/test/$f.spec.js; done
      # integração (exige a pilha no ar e o banco VAZIO):
      ./test/reset-banco.sh && docker compose up -d --force-recreate api
      API=http://127.0.0.1/api node test/integracao.mjs
4. Comentários explicam POR QUE, não o que o código já diz. Em português, no
   mesmo tom dos que já existem.
5. Não invente dado de militar, de escala ou de folga para "testar".
6. Mudança de esquema: o synchronize do TypeORM cuida do caso comum. Quando ele
   não consegue, o acerto vai em api/src/common/pre-sync.ts, que roda ANTES da
   comparação. Nunca apague tabela com conteúdo sem me perguntar.
7. Antes de qualquer alteração em produção, gere backup pelo painel
   (aba Backup e restauração) ou pela API, e me diga que gerou.

Confirme que leu os dois documentos e me diga o que entendeu da regra de folga
antes de começar.
```

---

## 2. O que a aplicação faz

Monta a escala de serviço diária escolhendo, para cada vaga de cada dia, quem
está com mais folga — respeitando dispensa, intervalo mínimo entre serviços,
habilitação para dirigir e o posto que a vaga prevê.

| | |
|---|---|
| Efetivo em produção | ~179 militares, de Cabo a Major |
| Serviços cadastrados | 18 funções |
| Horizonte gerado | 30 dias à frente, configurável |
| Testes | 225 unitários + 392 de integração |

Duas interfaces, ambas na porta 80:

- `http://servidor/` — a tropa consulta, sem login.
- `http://servidor/admin` — o brigada edita, com login.

---

## 3. Decisões de arquitetura e o motivo de cada uma

Estas não são preferências de estilo. Cada uma resolve um problema que apareceu
na prática; mudar sem entender o motivo reintroduz o problema.

**A folga é data, não contador.** Pedido explícito do brigada: "independe de
quantos serviços ele tirou no mês ou no ano". Cada militar tem
`dataZeroPreta`, `dataZeroVermelha` e `dataZeroCorrida`; o histórico de
escalações atualiza essas datas. Assim, corrigir um lançamento antigo não exige
recalcular nada.

**O planejador é função pura.** `api/src/escala/planejador.ts` recebe tudo o que
precisa por parâmetro e devolve o resultado — sem banco, sem relógio, sem I/O.
É o que permite 126 verificações de regra rodando em menos de um segundo. Toda
regra nova deve caber lá.

**Duas fases por dia.** Primeiro o sistema decide QUEM serve (pela folga),
depois QUAL FUNÇÃO cada um assume (pela habilitação e pela antiguidade). Sem
essa separação, o único motorista habilitado era consumido por uma sentinela e
a vaga de motorista ficava aberta.

**A quantidade da vaga é da função, não do posto.** "Sentinela são 9" é um
número só; os postos marcados dizem quem pode preencher. Isso existe porque a
composição muda com a época do ano sem o número mudar.

**O intervalo mínimo cede apenas quando não há mais ninguém.** Decisão do
brigada, contra a minha proposta inicial de uma margem configurável. O knob
`margemFolga` ficou, com padrão 0 (desligado).

**Exceções têm prazo.** Três mecanismos, propositalmente separados:
- `funcao_periodo` — liga e desliga o serviço (SUSPENSO / SOMENTE).
- `funcao_dia` — serviço que cai em datas soltas (o externo).
- `alteracao_excepcional` — quem concorre: PROIBE/PERMITE, por militar ou por
  posto inteiro, com filtro de serviço, escala e dia da semana.

O padrão é sempre "concorre a tudo, nas duas escalas, todo dia". Nada disso
altera o padrão: tudo volta sozinho quando o período passa.

**Datas são strings `AAAA-MM-DD`, com aritmética em UTC.** Não há `Date` local
em regra de negócio. Isso já causou um teste que falhava toda noite depois das
21h; o `dataTransformer` em `common/date-utils.ts` cuida das colunas DATE.

---

## 4. Onde mexer

```
api/src/
  escala/planejador.ts     REGRA DE ESCALA — 813 linhas, função pura. Comece aqui.
  escala/escala.service.ts Orquestra: lê o banco, chama o planejador, grava.
  escala/publico.service.ts O que a tropa vê, mais a Previsão de Escala.
  escala/boletim.ts        Texto do Boletim Interno (puro).
  escala/trocas.service.ts Pedido e aceite de troca entre militares.
  escala/visao-geral.service.ts A planilha do mês (folga por dia, X de serviço).
  escala/planilha.service.ts   O .xlsx que o brigada baixa (exceljs, 3 abas).
  common/permissoes.ts     As 17 funcionalidades e quem pode usar cada uma.
  crud/companhias.ts       Cadastro de companhias; renomear propaga pelo nome.
  crud/                    Um arquivo por tela de cadastro.
  crud/sql-dump.ts         Backup/restauração em SQL, pela própria conexão.
  common/pre-sync.ts       Acertos de esquema que o synchronize não faz sozinho.
  common/feriados.ts       Feriados nacionais, inclusive os móveis.
  seed/seed.service.ts     Dados iniciais e migrações de uma vez só.
  entities/               14 entidades; o nome do arquivo é o da tabela.

web/projects/
  shared/                  Tipos, formatação, seletor com busca, modal do BI.
  viewer/                  Tela da tropa e a Previsão para assinatura.
  admin/app/paginas/       Uma pasta por tela do painel.
```

**O que quebra com mais facilidade**, por experiência:

- `salvarDia` em `escala.service.ts`: todos os DELETE vêm antes de qualquer
  INSERT. Intercalar quebra quando se move um militar de função no mesmo dia,
  por causa da unique `(data, militarId)`.
- Companhia é ligada **pelo nome**, não por id, em `militar`, `funcao_vaga` e
  `usuario.companhias`. Renomear propaga nos três (`CompanhiasService`);
  comparar é sempre com `mesmaCompanhia`, nunca `===`.
- `militar.sistemaEscala` manda sobre o da função: ele decide qual conta de folga
  é lida e zerada (`tipoEscalaDoMilitar`), enquanto a função continua decidindo
  quantas vagas o dia tem. São perguntas diferentes.
- Lançar dispensa **apaga** as escalações cobertas de hoje em diante e regera o
  período. Dia que passou não é tocado — ver a página 13 do material do wiki.
- `usuario.permissoes` vazio ou nulo significa **o padrão**, não "nada
  liberado" — `permissoesDe()` em `common/permissoes.ts`. Trocar isso por
  "vazio = sem acesso" trancaria fora todo usuário criado antes da coluna.
- Colunas `simple-array` do TypeORM voltam **sempre** como `string[]`. Sem
  transformer, comparar com número dá sempre falso — a restrição grava, aparece
  na tela e não tem efeito. Aconteceu com `diasSemana`.
- `restaurar` em `crud/manutencao.ts` devolve `sql_mode` e as checagens ao
  estado anterior num `finally`. Sem isso, a conexão volta ao pool envenenada e
  todo INSERT seguinte grava `id 0`.
- Índice de FK: o MySQL apoia a chave estrangeira na unique composta quando a
  primeira coluna serve. Derrubar essa unique depois dá `ER_DROP_INDEX_FK`. Por
  isso as entidades novas declaram índice próprio na coluna da FK.

---

## 5. Configuração

### `.env` na raiz (não vai para o git)

Chaves: `DB_NOME`, `DB_USUARIO`, `DB_SENHA`, `DB_SENHA_ROOT`, `ADMIN_LOGIN`,
`ADMIN_SENHA`, `JWT_SECRET`, `JWT_EXPIRA_SEGUNDOS`, `PORTA_PUBLICA`,
`TZ`.

O `instalar.sh` cria o arquivo e sorteia a senha de root do banco e a chave de
sessão. **Nunca** comite valores: já houve limpeza de histórico por senha
versionada.

> O MySQL só lê `MYSQL_USER`/`MYSQL_PASSWORD` quando inicializa o volume vazio.
> Trocar a senha no `.env` depois disso não muda o banco, e a API entra em laço
> de reinício. O `instalar.sh` detecta e acerta pelo root.

### Parâmetros editáveis no painel

Guardados na tabela `config`, em *Parâmetros*: título, intervalo mínimo,
horizonte, margem de folga, permitir trocas, feriados nacionais, visibilidade
pública, e o bloco da Previsão (quatro linhas do cabeçalho, observação, dia
inicial da semana, numeração, nome e função de quem assina).

### Arquivos de infraestrutura

| Arquivo | O que define |
|---|---|
| `docker-compose.yml` | três serviços, volume `dados-mysql`, portas |
| `api/Dockerfile` | Node 22 Alpine, build em dois estágios, healthcheck |
| `web/Dockerfile` | build das duas aplicações Angular e nginx |
| `web/nginx.conf` | roteamento de `/`, `/admin` e `/api/` |
| `instalar.sh` | instalação completa em Ubuntu/Debian, com diagnóstico |

---

## 6. Operação

```bash
# atualizar depois de um git pull
sudo ./instalar.sh --atualizar          # ou: docker compose up -d --build

# acompanhar
docker compose logs -f api

# backup e restauração: pelo painel, em Parâmetros, ou:
curl -H "Authorization: Bearer $TOKEN" http://servidor/api/manutencao/backup -o escala.sql
```

> `docker compose logs` quer o nome do **serviço** (`api`, `db`, `web`), não o
> do container (`escala-api`). E `docker compose restart` **reusa a imagem
> antiga** — depois de `build`, use `up -d --force-recreate`.

O esquema do banco é conferido contra as entidades a cada subida, e também
depois de restaurar um backup — então um arquivo de versão anterior se conserta
sozinho.

---

## 7. O que nasce deliberadamente em aberto

Instalação nova sobe com o esqueleto da escala de guarda e **tudo em branco no
que depende da OM**. Não são defeitos:

- **Quantidades por posto em cada vaga** nascem zeradas. É a OM que decide
  quantos militares de cada posto entram por dia em cada serviço.
- **Sentinela e plantões de subunidade** podem ficar por texto ("A cargo das
  Subunidades") enquanto os Soldados não estiverem todos cadastrados. Quando
  estiverem, religar *contar folga* na função devolve o rodízio automático.
- **Funções de época de curso** (um auxiliar de Cabo da Guarda, por exemplo)
  ficam desligadas: para ligar, marcar o posto na vaga e acrescentar um período
  "só neste período".
- **Conflito entre fontes** de dado do efetivo (uma planilha diz férias, um PDF
  diz serviço) não é resolvido pelo sistema: o painel acusa e o gerente da
  escala decide.

Vale também para a carga inicial: importar o efetivo com a data em que cada
militar zerou cada escala é o que faz a primeira geração sair justa. Sem isso o
sistema distribui como se todos estivessem com a mesma folga.

---

## 8. Antes de considerar uma mudança pronta

- [ ] `npx tsc -p tsconfig.json` limpo na API e nas duas aplicações web
- [ ] os specs unitários de `api/src/test/` passando
- [ ] integração passando contra banco **vazio**
- [ ] regra nova coberta por teste no `planejador.spec.ts`
- [ ] backup da produção gerado antes de aplicar
- [ ] README e o tutorial dentro do painel atualizados, se a mudança é visível
      para o brigada

O tutorial embutido (aba *Tutorial* no painel) é a documentação que o brigada
realmente lê. Mudança de tela que não aparece lá vira dúvida depois.

---

Desenvolvido por Ten Luis Gustavo (LGTutoriais) e Sgt Jokobson, no 9º Batalhão
de Comunicações e Guerra Eletrônica.
