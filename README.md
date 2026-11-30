# Escala de Serviço

Controle de escala de serviço para Organização Militar do Exército Brasileiro. O sistema
monta a escala sozinho pela folga de cada militar, o gerente ajusta o que quiser à mão, e a
tropa consulta numa tela aberta na rede do quartel.

Feito para substituir a planilha, e sobretudo para resolver o problema dela: **mexer num
dia não bagunça os outros**. A folga não é um contador que precisa ser recalculado — ela é
derivada da *data* do último serviço de cada um. Apagar, trocar ou remanejar um serviço faz
a contagem voltar sozinha para a data anterior.

![Escala publicada, como a tropa vê](docs/tela-da-tropa.png)

*As telas deste documento usam **dados de demonstração**: os nomes são fictícios, os mesmos
que o teste automatizado cria.*

---

## O que ele faz

- **Monta a escala automaticamente** — entra quem tem mais dias de folga, respeitando
  dispensas, intervalo mínimo entre serviços e habilitação para dirigir.
- **Três contas de folga separadas** — preta (dia com expediente), vermelha (sem
  expediente) e corrida. Tirar serviço numa não zera as outras.
- **Calendário editável** — feriados, quartas que viram vermelha, sábados com expediente.
- **Serviço eventual por dia marcado** — o serviço externo cai em poucos dias do mês; o
  brigada marca as datas no calendário em vez de escalar todo dia e apagar o resto.
- **Vagas flexíveis** — a quantidade é da função, não do posto: "9 sentinelas" é um número
  só, e os postos marcados dizem quem pode preenchê-las (Sd EV, Sd EP ou os dois). Quando a
  época do ano virar, troca-se a marcação sem mexer no número.
- **Divisão por companhia** — "2 sentinelas a cargo da 2ª Cia e 3 a cargo da 1ª Cia", cada
  uma editável só pelo sargenteante dela.
- **Trocas entre companhias** com aceite dos dois responsáveis, mantendo ou movendo a folga.
- **Rendição** — o militar sai no meio do serviço e outro assume: os dois aparecem na escala, e
  a folga conta para um, para o outro ou **para os dois**, como o brigada decidir.
- **Edição manual** que sobrevive a qualquer regeração, inclusive vagas preenchidas com
  texto livre ("A Cargo da 3ª Cia").
- **Importação do efetivo por CSV**, com as datas de início de contagem de folga.
- **Conferência automática** que acusa militar escalado durante a dispensa, militar inativo
  ainda na escala, vaga sem ninguém e intervalo curto.
- **PDF de qualquer semana**, direto da tela da tropa, sem login.
- **Previsão de Escala pronta para assinar** — o documento semanal no formato da OM
  (cabeçalho do EB, coluna EFETIVO, bloco de assinatura), em paisagem, com o nome de quem
  assina e a numeração configuráveis.
- **Copiar para o BI** — um clique monta o texto do Boletim Interno do dia, no formato da
  OM e já com o negrito, a partir do painel ou da tela da tropa.
- **Feriados nacionais automáticos**, inclusive os móveis (Carnaval, Sexta-feira Santa,
  Corpus Christi); municipais o brigada cadastra, e qualquer um pode ser cancelado.
- **Militar transferido sai da escala por data**, sem apagar o histórico que sustenta a
  contagem de folga dos demais.
- **Alerta de pendências no menu** — solicitação esperando resposta aparece contada no menu, e
  um lembrete fixo avisa quando há **alterações pendentes** de publicação.
- **Caixas de solicitação** — pendentes, lidas e resolvidas, para o que chegou agora não se
  perder no meio do que já foi visto.
- **Backup e restauração pelo painel** — gera o `.sql` completo e baixa no computador do
  brigada; restaurar devolve o banco ao retrato, com confirmação.
- **Visualização geral** — a planilha do mês, um bloco por serviço: cada militar numa
  linha, cada dia numa coluna, a folga em cada cruzamento e um **X** azul onde ele está de
  serviço. Dá para mudar a folga e tirar ou pôr alguém de serviço ali mesmo, sincronizado
  com a Escala do dia.
- **Baixar escala em .xlsx** — o período que o brigada escolher, formatado em três abas,
  para consultar com a rede fora do ar.
- **Sentinelas e Plantões** — uma matriz companhia × dia da semana para dizer quantos cada
  companhia põe em cada dia, com exceção por data para o dia que fugiu do padrão. É o que o
  sargenteante passa a poder editar e o que os soldados daquela companhia passam a preencher.
- **Permissão por funcionalidade** — o brigada escolhe, usuário por usuário, quais telas ele
  usa; o que não estiver marcado sai do menu dele e é recusado pelo servidor.
- **Cadastro de companhias** — a lista a que o militar é designado, que reparte as
  vagas e que define por quem o sargenteante responde. Renomear arrasta o nome para o efetivo,
  as vagas e os usuários.
- **Escala por militar** — dentro da mesma companhia, um soldado em rodízio corrido e outro
  concorrendo só em dia de expediente. Quem define é o sargenteante da companhia dele.
- **Hierarquia entre serviços** — o Sargento de Dia é mais antigo que o Comandante da Guarda e
  o Cabo de Dia que o Cabo da Guarda; a geração respeita e a conferência avisa quando uma
  troca inverte.
- **Retirada da escala tira do serviço na hora** — lançou a dispensa, o militar sai dos dias
  cobertos (mesmo lançado à mão) e a vaga é repreenchida pelo próximo da folga.
- **Tutorial embutido** com o passo a passo de cada tela.

## Duas interfaces

Tudo na **porta 80**, porque o acesso por VPN costuma liberar só 80 e 443:

| Endereço | Quem usa | Login |
|---|---|---|
| `http://servidor/` | a tropa consulta a escala | não |
| `http://servidor/admin` | o brigada edita | sim |

> O painel já teve porta própria (8080) e ela foi removida: a VPN não a liberava,
> então ela não servia a quem precisava, e manter o painel publicado duas vezes
> era superfície a mais pelo mesmo resultado. A separação é pelo **login**: toda
> rota de gestão exige JWT e confere o papel e as funcionalidades liberadas ao
> usuário; `/api/publico/` é a única aberta.


## Instalação

Em máquina nova com Ubuntu ou Debian, um comando resolve tudo — instala o Docker, prepara
as senhas, constrói e sobe:

```bash
git clone https://github.com/<usuario>/<repositorio>.git escala
cd escala
sudo ./instalar.sh
```

O script pergunta **a sigla e o nome da OM**, o nome do banco, os usuários, as senhas, as
portas e o fuso horário, sugerindo um padrão para cada um. Ele sorteia a senha de root do banco e a chave de sessão,
grava tudo em `.env` (fora do git, com permissão só para o dono), espera os três containers
ficarem de pé e confere os endereços no fim.

Pode ser rodado de novo sem medo: o `.env` existente nunca é sobrescrito.

```bash
sudo ./instalar.sh --sem-perguntas    # aceita todos os padrões, sem interação
sudo ./instalar.sh --atualizar        # git pull, reconstrói e sobe de novo
./instalar.sh --ajuda

# instalação automatizada com valores próprios
PORTA_PUBLICA=8080 ADMIN_SENHA='...' sudo -E ./instalar.sh --sem-perguntas
```

> **Proxmox:** em container LXC o Docker precisa de container **privilegiado** (ou com
> *nesting* e *keyctl* liberados). O script avisa se for esse o caso.

### A sua OM

Três valores no `.env` dizem de quem é a escala:

| Variável | Para que serve | Exemplo |
|---|---|---|
| `OM_SIGLA` | rótulos do Boletim Interno (`Of Dia` + sigla, `Gd` + sigla) e título da aplicação | `1º B Log` |
| `OM_NOME` | cabeçalho da Previsão de Escala | `1º BATALHÃO LOGÍSTICO` |
| `OM_SUBTITULO` | linha de baixo do cabeçalho, se a OM tiver nome histórico | `(BATALHÃO TENENTE X)` |

Eles valem **na primeira subida**, com o banco vazio: entram nos parâmetros e nos rótulos
das funções que nascem com o sistema. Dali em diante quem manda é o que está gravado, e
tudo é editável nas telas — *Parâmetros* para o título e o cabeçalho, *Funções de serviço*
para o nome e o rótulo de cada serviço. Trocar a variável depois não mexe em instalação que
já rodou.

As funções que o sistema cria sozinho são um **ponto de partida** — Oficial de Dia,
Comandante da Guarda, Sentinela e afins: renomeie, desative ou acrescente o que a sua OM
usa. As quantidades por posto nascem zeradas de propósito — é a OM que define quantos
entram por dia em cada serviço.

### Instalação à mão

Com o Docker já instalado:

```bash
cp .env.example .env
nano .env          # troque TODAS as senhas; gere a chave com: openssl rand -hex 32
docker compose up -d --build
```

### Portas ocupadas

Mude no `.env` e suba de novo:

```env
PORTA_PUBLICA=8081
```

### Acesso inicial

No primeiro boot, com o banco vazio, o sistema cria o usuário gerente a partir do `.env`
(`ADMIN_LOGIN` / `ADMIN_SENHA`) e já cadastra os postos e graduações, de Sd EV a Major, e um
punhado de funções de serviço de exemplo (Oficial de Dia, Comandante da Guarda, Cabo da
Guarda, Sentinela e afins). **Troque a senha no primeiro acesso**, em Parâmetros.

Tudo isso é só ponto de partida: em *Postos e graduações* e *Funções de serviço* você
renomeia, desativa ou acrescenta o que a sua OM usa — nada aqui é fixo no código. As funções
começam **sem vagas**: é você quem define quantos militares de cada posto entram em cada
uma.

---

## Pondo a escala no ar

Há um **Tutorial** dentro do próprio painel, com o passo a passo de cada tela, as regras
explicadas e uma seção de problemas comuns. O resumo:

1. **Postos e graduações** — arraste para a hierarquia ficar certa. O primeiro é o mais
   alto. A *sigla* é o que sai na tabela da tropa.
2. **Efetivo** — importe o CSV ou cadastre à mão. Informe a data em que cada militar zerou
   a escala preta e a vermelha, quem tem habilitação para dirigir e a que serviços cada um
   concorre. Depois arraste dentro de cada posto para acertar a antiguidade.
3. **Funções de serviço** — defina o sistema (preta/vermelha ou corrida), a preferência de
   antiguidade e, em *Vagas*, quantos militares entram por dia em cada escala e quais postos
   podem preenchê-las.
4. **Calendário** — marque feriados e os dias em que a escala troca.
5. **Retirar da escala** — lance quem está fora, individualmente ou por companhia inteira. Dá
   para lançar também pela célula da Visualização geral, que é o mesmo lançamento.
   Quem já tinha serviço marcado nos dias cobertos sai dele na hora, mesmo lançado à mão, e
   a vaga é repreenchida pelo próximo da folga. Dia que já passou não é reescrito.
6. **Painel → Aplicar atualização da escala** — gera de hoje até 30 dias à frente e publica.

Nada do que você faz aparece para a tropa até clicar em **Aplicar atualização da escala**.

### Onde se define quem entra de serviço

Em dois lugares, e **só neles**: a geração automática e a **Visualização geral**
— clicando na célula do militar, ou no lápis do dia para preencher a coluna
inteira. A **Escala do dia** passou a ser consulta: ela mostra quem está em cada
função, as vagas em aberto e o Boletim, e nela se fazem as duas coisas que são
do próprio dia — o **texto** de vaga sem militar nomeado e a **rendição**.

A troca de quem tira o serviço tem caminho próprio, com registro e aceite: as
páginas de **troca simples** e **troca direta**.

### Visualização geral

A aba **Visualização geral** mostra o mês inteiro no formato da planilha antiga: um bloco
por serviço, um militar por linha, um dia por coluna. Em cada cruzamento vai a **folga** do
militar naquele dia — na escala dele: preta, vermelha ou corrida — ou uma **letra**, quando
há serviço:

| Letra | Cor | O que diz |
|---|---|---|
| **X** | azul | **a folga deste serviço é dele**. Numa troca o X fica com o *titular*, mesmo que quem tenha ido ao serviço seja outro — é o que o X sempre quis dizer na planilha de papel |
| **T** | azul-claro | ele **tirou o serviço no lugar de outro**: passando o mouse aparece para quem, e que a folga conta para o titular |
| **R** | azul (o mesmo do X) | **rendição**: assumiu o serviço no meio do dia, e o aviso diz de quem. No X do titular o aviso avisa que houve rendição |

Assim a coluna de um dia responde duas perguntas que não são a mesma: quem **gasta folga**
(os X e R) e quem **está no serviço** (os T e os X sem marca de troca). A linha de
*escalados / previsto* conta quem vai ao serviço, não o titular da folga. As mesmas letras,
cores e avisos saem no `.xlsx`, onde o aviso vira comentário da célula. Amarelo é quem está fora da escala — passando o mouse aparece
o motivo e um lápis que abre o lançamento para editar; verde é o dia em que ele se
apresenta; vermelho claro é dia de escala vermelha, para achar a coluna de longe. As
primeiras colunas ficam fixas e o mês rola na horizontal.

Os nomes seguem a **ordem da relação**: hierarquia primeiro e, dentro de cada posto, a
antiguidade cadastrada — a mesma ordem do Efetivo, do Boletim e da escala da tropa. A coluna
**Qtde SV** traz quantos serviços o militar tirou no ano, de qualquer função.

O **sargenteante** vê aqui a planilha **dele**: os soldados da companhia dele, nos serviços
que eles tiram. Serviço em que nenhum soldado dele concorre não aparece, e toda linha que
aparece é editável — nada na tela dele dá recusa depois. O gerente continua vendo o batalhão
inteiro, e o `.xlsx` da aba *Baixar escala* também sai completo para os dois.

O **lápis** no alto de cada dia abre a coluna inteira para edição rápida: os campos já vêm
com a folga de cada um, `0` põe de serviço e um número maior grava aquela folga (tirando-o do
serviço, se estava). Quando o número pedido **não cabe** — porque há serviço mais recente
mandando na conta, e folga é a data do último serviço — a janela fica aberta e marca a linha
dizendo o que vai aparecer e qual serviço está no caminho; o gerente pode então mandar
**apagar esses serviços e aplicar os números**, que é o atalho da transcrição da planilha
antiga. Lançamento com troca ou rendição não entra no atalho: envolve outro militar e se
resolve na Escala do dia.

Ela não é só leitura. Clicando numa célula, a janela mostra:

- **quem está naquele serviço naquele dia**, com o previsto ao lado, e um botão para tirar
  cada um — é por aqui que se troca quem tira o serviço sem abrir a Escala do dia;
- **pôr ou tirar** o militar da célula;
- **retirar da escala** — o mesmo lançamento da aba *Retirar da escala*, já com o militar e o
  dia preenchidos: período por dias ou até uma data, motivo e aguardar apresentação;
- **corrigir a folga**, escolhendo qual das três contas (preta, vermelha ou corrida).

O **lápis no cabeçalho de cada dia** abre a coluna inteira: um militar por linha, com a folga
daquele dia já preenchida. Digite o que precisar e salve de uma vez — é o caminho para
transcrever a planilha antiga sem clicar célula por célula. Ali, **0 põe de serviço**; um
número maior grava a folga e, se ele estava de serviço, também o tira de lá; campo deixado
como estava não mexe em nada. Cada linha mostra em texto o que vai acontecer.

As duas telas mexem no mesmo lançamento: o que muda aqui aparece na Escala do dia e
vice-versa.

A folga corrigida à mão aparece **exatamente** como foi pedida. A conta é guardada como a
*data do último serviço* e contada em dias da própria escala, então informar "5" grava a data
que dá 5 naquele dia. Se houver um serviço lançado depois dessa data, ele é mais recente e
continua mandando: a tela avisa **qual serviço** e **que número vai aparecer**, e diz que para
chegar ao pedido é preciso apagar aquele serviço.

### Baixar escala

A aba **Baixar escala** gera um `.xlsx` do período escolhido, em três abas:

| Aba | O que tem |
|---|---|
| Escala | um dia por linha, um serviço por coluna; linhas de escala vermelha em rosa, feriado nomeado |
| uma por serviço | a Visualização geral daquele serviço: militar na linha, dia na coluna, a folga na célula e um X onde ele está de serviço, com as mesmas cores da tela |
| Retirados da escala | quem ficou fora, com motivo e período |

É para **consultar sem rede** — imprimir, levar no pen drive, abrir no computador de casa.
Não é backup do sistema: o que restaura a aplicação é o `.sql` da aba *Backup e
restauração*.

### Importação de CSV

Colunas obrigatórias (ordem, acentuação e caixa não importam):

```csv
Posto/Graduação;Nome de Guerra;Companhia
Capitão;ANDRADE;Cmdo
3º Sgt;MOREIRA;1ª Cia
Sd EP;ALVES;2ª Cia
```

Três colunas **opcionais** trazem o dia em que o militar zerou cada escala pela última vez,
para ninguém começar do zero:

```csv
Posto/Graduação;Nome de Guerra;Companhia;Última Escala Preta;Última Escala Vermelha;Última Escala Corrida
3º Sgt;MOREIRA;1ª Cia;10/11/2026;02/11/2026;
```

- Baixe o **modelo.csv** na janela de importação: vem com o cabeçalho certo e abre no Excel
  sem bagunçar os acentos.
- Datas em `31/12/2026` ou `2026-12-31`; célula vazia é ignorada.
- Posto que não existe na hierarquia faz a linha ser **recusada** — cadastre e importe de novo.
- Reimportar não duplica ninguém. Em quem já existe, a planilha atualiza a companhia e
  preenche datas em branco, mas **nunca sobrescreve** antiguidade, habilitação ou datas que
  você já informou.
- Quem foi importado sem as datas entra como quem nunca tirou serviço. Use **Folga inicial
  em lote**, filtre por posto ou companhia e marque *só os sem data*.

---

## Como a escala é decidida

Para cada vaga de cada dia, em ordem:

1. **Quem está disponível** — de algum dos postos marcados na vaga, ativo, fora de
   dispensa, que concorre àquela função e ainda não está escalado no dia.
2. **Quem tem mais folga** naquela escala. Preta, vermelha e corrida têm contas separadas.
3. **Intervalo** — quem tirou serviço há menos de 2 dias fica de fora. Essa regra só cede
   quando não há mais ninguém daquela escala disponível, e o painel avisa toda vez.
4. **Empate** — vai para o mais moderno, salvo nas funções que declaram preferir os mais
   antigos. Quando a vaga aceita mais de um posto, a hierarquia pesa antes da antiguidade
   dentro do posto.
5. **Em qual função cada um fica** — decidido depois, entre os que já estão escalados no
   dia, pela habilitação e pela antiguidade. O Sd mais antigo habilitado assume o volante
   nos dias em que está escalado; nos dias em que ele folga, outro habilitado dirige.

> A folga vem da **data** do último serviço, não da contagem. Quantos serviços o militar
> tirou no mês ou no ano não importa.

### Como a folga é contada

**Folga é a data do último serviço**, nunca um contador — é isso que sobrevive a importação,
restauração e correção à mão. Mas o número que aparece na tela é contado **em dias da própria
escala**, que é como a tropa conta e como a planilha de parede contava:

| Serviu | Hoje | Folga preta | Calendário diria |
|---|---|---|---|
| quinta | sexta | 1 | 1 |
| quinta | segunda | 2 (sábado e domingo não contam) | 4 |

Dia sem expediente não acumula folga preta; dia de expediente não acumula folga vermelha; na
escala corrida todo dia conta, e aí a conta coincide com o calendário. Um feriado no meio da
semana sai da conta da preta e entra na da vermelha, porque virou dia sem expediente.

A fila continua sendo ordenada pela data do último serviço — quem serviu mais cedo tem mais
dias acumulados em qualquer das duas unidades, então a ordem é a mesma. A mudança é de
apresentação, não de regra.

### Aguardar apresentação

Ao retirar alguém da escala, o brigada pode marcar **Aguardar apresentação do militar**. Aí
ele se apresenta no primeiro dia de **expediente** depois do período e só volta a concorrer
**no dia seguinte** ao da apresentação.

Folga de terça a sexta: sábado e domingo não têm expediente, ele se apresenta na segunda e
entra em escala a partir de terça. Feriado na segunda empurra tudo um dia. A regra vale na
geração, na lista de candidatos e na conferência — quem for lançado à mão no dia da
apresentação aparece no painel como *escalado durante a retirada*.

### Dispensar do dia anterior

O par de *Aguardar apresentação*: um cobre a volta, o outro a saída. Marcando
**Dispensar do dia anterior** ao retirar alguém da escala, ele também não tira
serviço na **véspera** — é o caso de quem viaja ou sai de madrugada.

A véspera entra na faixa da retirada: a geração não o escala nela, o que já
estava lançado é liberado, e na Visualização geral o dia aparece em **verde**
com um **V**, como o dia da apresentação. Nos dois casos ele está fora da escala
sem estar de licença.

### Alterações excepcionais

O padrão é: todo militar ativo concorre a tudo o que o posto dele prevê, na preta e na
vermelha, em qualquer dia da semana. A tela **Alterações excepcionais** é o lugar das
exceções, todas com prazo.

| Caso | Como se lança |
|---|---|
| Só concorre na preta | *Não pode tirar* + escalas `vermelha` e `corrida` |
| Curso de segunda a quinta | *Não pode tirar* + dias `seg ter qua qui` + período |
| Parou de tirar um serviço | *Não pode tirar* + o serviço |
| Falta cabo no Natal, soldados passam a tirar Cabo de Dia | *Passa a poder tirar* **por posto inteiro** |
| Um militar nominado cobre um serviço | *Passa a poder tirar* nominal |

O alcance por **posto** é o que resolve a falta de efetivo de verdade: vale para todos os
militares daquele posto no período, não para um nomeado. Dá para lançar a mesma alteração
para **vários militares de uma vez**, marcando-os na tabela do efetivo.

A geração respeita as restrições, mas não apaga lançamento manual: o que o brigada travou à
mão contra uma restrição aparece no painel como *serviço com militar impedido*.

Quem decide **quais postos** tiram cada serviço é a vaga da função, não o militar. No
cadastro do militar aparecem só os serviços do grupo do posto dele; os demais ficam
recolhidos, com a explicação de onde mudar. A lista por militar existe para a exceção
individual — "este militar não tira sentinela" —, e uma permissão **nominal** vence esse
bloqueio, enquanto uma permissão de posto inteiro não: quem foi tirado nome por nome
continua fora.

### Previsão de Escala (documento assinado)

Na tela da tropa, **📄 Previsão para assinatura** monta o documento semanal no formato da
OM e manda para a impressora em paisagem — o navegador salva em PDF.

- A semana da previsão é a da OM (quinta a quarta por padrão), **não** a grade domingo–sábado
  da tela. O dia inicial fica em *Parâmetros*.
- O cabeçalho, a observação, o nome de quem assina e a função saem de *Parâmetros →
  Previsão de Escala*.
- A numeração (`NR 47`) é informada **uma vez**, junto da semana a que pertence; as demais
  saem por contagem, para frente e para trás.
- Cada função tem rótulo e ordem próprios no documento (`Gd Qtl` na previsão é
  `Gd` + a sigla da OM no boletim), e pode ser tirada dele sem sair da escala.
- Numa troca, o documento mostra o **titular** da folga e, entre parênteses, quem de fato
  tira o serviço — como o modelo em papel.

### Quando cada serviço ocorre

Em *Funções de serviço* → **📅 Quando ocorre**, três formas de dizer em que dias um serviço
acontece, combináveis:

| Forma | Para que serve |
|---|---|
| Todo dia | o padrão |
| Dias marcados | serviço que cai em datas soltas (o externo) |
| Período **Suspenso** | existe mas não acontece de tal dia a tal dia (operação, reforma) |
| Período **Só neste período** | existe apenas em certas épocas — um serviço de época de curso |

Suspensão sempre ganha. Em dia que não ocorre, ninguém é escalado, a conferência não cobra
vaga em aberto e o serviço **não aparece** na coluna *serviços que pode tirar* de ninguém —
anunciar um serviço desligado daria a entender que o militar entra nele.

O serviço desligado continua saindo na Previsão com o efetivo previsto e as células em
branco, como no documento em papel: `Motorista de Dia | 01 | - | - | …`

### Serviço eventual: só nos dias marcados

Serviço externo — o que a OM presta fora do quartel — cai em poucos dias do mês. Em *Funções de serviço* → **📅 Dias**, marque *“Este serviço acontece só em dias
marcados”* e clique nas datas no calendário: o sistema escala só nelas.

- Os três serviços externos já vêm assim configurados.
- Mês sem nenhum dia marcado = o serviço não ocorre naquele mês. É como se desliga um
  serviço por um período sem apagar as vagas dele.
- Nos dias em que não ocorre, a função sai da Escala do dia e não é cobrada na conferência.
- A folga de quem tira serviço externo conta igual à dos outros.

### A quantidade é da função, não do posto

Cada linha de *Vagas* tem uma quantidade e uma **lista de postos elegíveis**. Sentinela são
9, e os postos marcados dizem quem pode preencher esses 9: marcando Sd EV e Sd EP na mesma
linha, os dois concorrem às mesmas vagas e o sistema escolhe pela folga — pode sair 9 de um,
9 do outro ou uma mistura.

Isso existe porque o número de vagas de um serviço muda com a época do ano e **não está
preso a um posto**. Quando a época virar, marque ou desmarque um posto: o número não se
mexe. Linha sem posto marcado, ou com tudo zerado, é descartada ao salvar.

Cada linha aceita ainda um nome livre ("Guarda do quartel"), só para o brigada se orientar
quando a mesma função tem mais de uma linha.

### Vagas por companhia

A aba **Sentinelas e Plantões** é o lugar de configurar isso. Ela mostra **uma semana de cada
vez, com as datas de verdade**: escolhe-se o serviço, navega-se entre as semanas (abre sempre
na semana corrente) e, em cada dia, digita-se quantos cada companhia põe. O total do dia fica
no pé, para conferir contra o efetivo previsto, e a linha *Qualquer companhia* é a parte não
repartida.

A cota é **do dia**, não de um padrão que se repete: segunda pode ter 5 da 2ª Cia e terça 3, sem
nenhuma regra semanal no meio. Célula com borda azul tem cota própria daquele dia; as demais
vêm do padrão do serviço. Voltar uma célula ao valor do padrão **apaga** a cota do dia, em vez
de guardar uma exceção que não excetua nada.

O botão **Serviços desta tela** escolhe quais serviços ela edita — na prática só a sentinela e
os plantões são repartidos, e listar os dezoito era procurar os três que importam. A escolha
fica nos parâmetros e já vem marcada com os serviços cujo nome é de sentinela ou plantão.

A mesma função pode ser repartida — 2 sentinelas a cargo da 2ª Cia e 3 a cargo da 1ª Cia. Com
a vaga marcada *a cargo de* uma companhia: só militares dela entram, só o sargenteante que
responde por ela pode mexer, e se a companhia não tiver ninguém disponível a vaga **fica em
aberto** e entra na conferência — o sistema não puxa militar de outra companhia.

A companhia da vaga vem do cadastro de **Companhias**, e o mesmo militar concorre às
vagas da companhia dele em **vários serviços** ao mesmo tempo: a divisão é por vaga, não por
militar.

Cada linha tem a sua quantidade e os seus postos elegíveis, então "2 sentinelas da 2ª Cia,
que podem ser Sd EV ou Sd EP" e "3 da 1ª Cia, só Sd EV" convivem na mesma função.

### Rendição

O militar passa mal, sai no meio do serviço, e outro assume. Na **Escala do dia**, cada militar
escalado tem um botão **Rendição**: escolha quem assumiu e para quem a folga conta —
*o titular*, *quem rendeu* ou **os dois**.

Os dois nomes aparecem na escala (a tropa vê o segundo com o sinal ⇌) e **nenhum dos dois pode
pegar outro serviço naquele dia**. Na Visualização geral quem rendeu aparece com **R** em vez
de X. O padrão, quando nada é escolhido, é a folga ficar com o titular.

Com a retirada da escala, as trocas e a rendição, a escala cobre o que acontece na prática:
quem não vai tirar, quem tirou no lugar de quem, e quem assumiu no meio.

### Trocas de serviço

São **dois tipos**, com página própria cada um, porque o que se preenche é
diferente:

| Tipo | O que é | O que se escolhe |
|---|---|---|
| **Troca simples** | um militar assume o serviço de outro | um serviço e quem assume |
| **Troca direta** | dois militares de dias diferentes trocam de lugar | os dois serviços |

Nos dois, **a folga fica com o titular**: quem era o dono do serviço continua
gastando a folga dele, e só os nomes mudam de lugar na tabela. Não há o que
escolher — era uma decisão a mais em cada pedido e dava margem a erro.

#### O gerente lança; a companhia pede

As duas páginas de troca são a mesma tela com dois papéis. Para o **gerente**, o
botão é **Nova Troca**: o que ele lança **entra na escala na hora**, não é pedido
e não espera aceite de ninguém — o motivo fica opcional, como observação do
registro. Para o **sargenteante**, o botão é *Pedir troca*, e o motivo é
obrigatório: alguém vai decidir com base nele.

Na troca simples, quem pode assumir são os militares de **qualquer posto previsto
na função** — é o caso do Adjunto, em que 1º e 2º Sgt tiram o mesmo serviço e um
pode assumir o do outro. (Antes a lista oferecia só o mesmo posto de quem estava
escalado, e isso impedia essa troca.)

#### Quem aceita

Depende de **quem são os dois lados**. O que é da companhia do operador é
trabalho dele, e não há o que pedir a ninguém:

1. **Os dois lados são dele** — função liberada, vaga a cargo da companhia dele
   e militares dela: a troca **entra na escala na hora**.
2. **O outro lado é de outra companhia** — o responsável por ela aceita, e o
   pedido sobe para o gerente **com os dois aceites**; o gerente confirma e é aí
   que a escala muda.
3. **Nem o lado dele é dele** — função que ele não edita, ou militar de outra
   companhia nas duas pontas: o caminho é **Solicitações**.

Quem responde por um militar é quem tem **a função liberada** e responde pela
**companhia do militar** — não pela da vaga. As duas coisas divergem quando a
vaga é "a cargo" de uma companhia e o militar é de outra.

Em cada pedido, a aplicação **confere e avisa** o que não fecha: quem entra já
está de serviço no dia, está fora da escala, não é de um posto previsto para a
função, está marcado para não concorrer a ela, ou ficaria com menos que o
intervalo mínimo. O aviso não impede — o comando pode ter razão para aceitar de
todo jeito —, mas quem confirma decide sabendo. A conferência roda duas vezes:
ao pedir e ao confirmar, porque entre as duas coisas a escala pode ter mudado.

#### Trocas em vigor

A página de troca direta tem, embaixo, a lista das **trocas em vigor**: os
serviços em que quem aparece na escala não é o dono da folga. Serve para
conferir o que foi acertado e para **desfazer** uma troca lançada por engano —
desfazer devolve a folga a quem aparece na tabela, sem mexer em quem tira o
serviço.

O sistema recusa troca que deixaria alguém com dois serviços no mesmo dia, e
troca de serviço que já passou.

#### Acertar a escala de dias passados

Dia que já passou é **histórico de folga**: mexer nele muda a conta de quem já
tirou serviço. Por isso a troca retroativa vem **bloqueada**. Para o acerto do
começo de uso há o parâmetro **"Permitir troca em dia que já passou"**, em
*Parâmetros*: ligue, arrume o que ficou errado e **desligue**. Enquanto estiver
ligado, o Painel e as duas páginas de troca mostram um aviso, para não ficar
aberto por esquecimento.

### Boletim Interno

O botão **🗒️ Copiar para BI** monta o texto do dia no formato da OM:

```
PARA O DIA 19 DE NOVEMBRO DE 2026 (quinta-feira)

EXTERNA:
- Serviço externo: Cap SANTOS

INTERNA:
- Of Dia 1º B Log: 1º Ten SILVA
- Cmt Gd 1º B Log: 2º Sgt DE SOUZA
- Gd 1º B Log: Sd EP ALVES, BRITO, Sd EV CARDOSO, DUARTE e ESTEVES
```

Tudo sai em negrito menos o posto e o nome dos militares, e a formatação vai junto ao
colar. Cada função define, no cadastro, **como sai no boletim** (o rótulo, que raramente é
o nome usado na escala), a **seção** (externa, interna ou não publicar), a **ordem** e se a
linha deve sair **mesmo sem ninguém** — o caso dos serviços de sobreaviso.

Quando vários militares ocupam a mesma função, a sigla do posto aparece uma vez e vale para
os nomes seguintes, com o último ligado por "e".

### Feriados

Os feriados nacionais entram sozinhos, todo ano, como dia sem expediente — inclusive os
móveis, calculados a partir da Páscoa. Feriados municipais e estaduais são cadastrados no
Calendário, e qualquer feriado pode ser **cancelado** marcando o dia como escala preta: o
sistema continua sabendo que é feriado, mas passa a tratá-lo como dia de expediente.

### Promoção

Promover é mexer em três coisas de uma vez, e por isso tem botão próprio no
**Efetivo**: escolha a **graduação nova** e o **dia** em que ela vale.

A partir desse dia o militar **sai da escala da graduação antiga** — o que
estava lançado dali para frente é apagado, porque era vaga do posto de antes — e
passa a concorrer na nova:

- entra como o **mais moderno** do novo posto, que é o que a hierarquia manda;
- com **Resetar a folga** marcado (o padrão), entra com **900 dias de folga** na
  preta e na vermelha — número alto de propósito, para ficar à frente de todos —
  contados cada um no seu dia: o da promoção para a escala daquele dia, e o dia
  mais próximo da outra escala para ela;
- o **intervalo mínimo** continua valendo — se ele tirou serviço ontem no posto
  antigo, a geração só o escala depois dos dias livres.

O que faz o 900 valer de verdade é o **marco de recontagem**: do dia da promoção
em diante, o serviço que ele tirou no posto antigo deixa de contar para a folga
*dele*. Sem isso, mexer na contagem não resolvia nada — folga é a data do último
serviço, e o serviço de ontem vencia qualquer número que se gravasse. O serviço
continua no histórico, continua no total do ano e continua valendo para o
intervalo mínimo.

Desmarcando *Resetar a folga*, a folga dele fica exatamente como está.

Promovidos no mesmo dia entram com a **mesma** folga, e aí o desempate da
geração resolve o resto: o **mais moderno tira primeiro**. O histórico fica
intacto — cada serviço guarda o posto com que o militar o tirou, e a folga dos
outros continua saindo dele. Data de boletim anterior a hoje é aceita: o
cadastro muda igual, mas a escala só é refeita de hoje para frente.

> Quem **já foi promovido** e ficou com a folga do posto antigo se acerta pelo
> mesmo botão: escolha a graduação **atual** na lista e marque *Resetar a folga*.
> A contagem recomeça naquele dia, sem inventar uma segunda promoção.

### Militar que sai da escala

Quem já tirou serviço **não pode ser apagado** — o histórico dele é a base da
contagem de folga de todo mundo. O caminho é um só, **Remover da Escala**,
informando a partir de que dia ele sai: o passado fica intacto (e não vira aviso
na conferência), o futuro abre para outra pessoa, e trocas em que ele era titular
apenas perdem o vínculo. Saída marcada para a frente não o tira das listas antes
da hora: ele continua escalando até a véspera.

Ele passa então para a aba **Antigos militares**, dentro do Efetivo, que é onde
se consulta quem saiu e de onde se faz o caminho de volta: **Trazer de volta**
pede o **dia** a partir do qual ele volta a concorrer — até lá fica lançado como
fora da escala. Para cadastro errado, que nunca tirou serviço, essa mesma aba tem
**Apagar do cadastro**.

### Vagas sem militar nomeado

Quando o serviço não é de um militar específico, escreva o texto que deve sair na tabela —
"A Cargo da 3ª Cia". A vaga fica ocupada, sai em itálico para a tropa e não zera folga.

### Funções fora do sistema de folga

Desmarcando *Esta função entra no sistema de folga*, ela sai da automação. É o caso de um
**anotador**, que já vem assim: não é preenchido automaticamente, não zera a folga de
ninguém e não conta para o intervalo. Mesmo assim ninguém acumula dois serviços no dia.

### Parâmetros ajustáveis

- **Dias livres entre serviços** — 2 de fábrica.
- **Dias à frente** — o horizonte do botão de aplicar. 30 de fábrica.
- **Intervalo próprio por função** — para a função que precisa rodar com 1 dia sem afrouxar
  as demais.
- **Destravar quem está preso num dia da semana** — 0 (desligado). Existe um efeito conhecido
  da combinação "folga separada por escala + intervalo contado entre escalas": quem cai
  sempre na sexta fica barrado no fim de semana e pode passar muito tempo sem pegar escala
  vermelha. Um valor positivo força o rodízio ao custo de furar o intervalo mais vezes.
- **Permitir troca de serviço** — liga a coluna de troca na edição do dia.
- **Feriados nacionais** — liga ou desliga o reconhecimento automático.
- **Janela da tela pública** — até onde a tropa pode navegar: três meses (padrão), só o mês
  corrente, só a semana corrente, ou um período definido. Fora dela, nenhum nome é
  entregue. A tela sempre abre na semana corrente.

---

## Companhias

A aba **Companhias** guarda a lista oficial. É ela que amarra as três pontas da
escala por companhia: o **militar** pertence a uma, a **vaga** é *a cargo de* uma e o
**sargenteante** responde por uma ou mais.

Antes o nome era digitado em cada tela e a lista das escolhas saía dos militares já
cadastrados — o que dava um laço (a companhia só existia depois de alguém estar nela) e
deixava um acento trocado criar uma companhia paralela, com a vaga sem ninguém elegível e o
sargenteante sem acesso, sem erro nenhum aparecer. Agora:

- no **Efetivo**, Companhia/seção é uma escolha, não texto livre;
- a **vaga** só aceita companhia cadastrada;
- **renomear** arrasta o nome para os militares, as vagas e os usuários, numa transação;
- **remover** só vale quando nada aponta para ela; o caminho para "não uso mais" é desativar;
- a **importação de CSV** cadastra as companhias que vierem na planilha (na gravação, não na
  prévia).

## Escala de cada militar

Normalmente a escala é do serviço: a função diz se roda em *preta/vermelha* ou em *corrida*.
Mas dentro da mesma companhia há soldado em rodízio corrido e soldado que concorre só em dia
de expediente — e isso é característica do militar, não do serviço.

Na aba **Tipo de escala**, cada sargenteante define, para os militares **da companhia
dele**, se concorrem em *escala corrida*, em *preta e vermelha*, ou se *seguem o serviço* (o
padrão). O brigada vê o efetivo todo; o operador vê e edita apenas as companhias por que
responde, e tentar mexer em outro militar é recusado pelo servidor dizendo de quem se trata.

A escolha decide **qual das três contas de folga** do militar é consultada quando ele disputa
uma vaga e qual delas o serviço dele zera. Mudar não zera nem transfere folga: as três
contagens continuam onde estão.

## Hierarquia entre serviços

Em **Funções de serviço** cada função pode exigir que seu escalado seja **mais antigo** que o
de outra, no mesmo dia. Dois pares já vêm ligados como exemplo: *Sargento de Dia à
Subunidade* sobre *Comandante da Guarda*, e *Cabo de Dia* sobre *Cabo da Guarda*.

A geração respeita trocando os dois de lugar quando o arranjo sai invertido — o que não muda
quem está de serviço nem a folga de ninguém, só qual posto cada um ocupa. **Troca de serviço
pode inverter**, e aí é decisão de quem trocou: a conferência do Painel aponta, marcando as
linhas que vieram de troca, em vez de impedir.

## Permissões

São três recortes independentes, todos na aba **Usuários**.

### Por funcionalidade (que telas ele usa)

Cada item da lista é uma tela do menu — Escala do dia, Visualização geral, Efetivo, Funções,
Companhias, Tipo de escala, Retirar da escala, Calendário, Backup, e assim por
diante. O que ficar desmarcado **sai do
menu** do usuário e é **recusado pelo servidor**, mesmo que ele digite o endereço na barra.
A recusa diz qual tela falta, para ele saber o que pedir.

O **gerente** usa tudo, sempre — não há como se trancar fora. Quem nunca teve lista marcada
continua com o conjunto de antes: escala do dia, escala dos militares, visualização geral,
baixar escala, trocas e solicitações. Tirar ou dar funcionalidade vale na **requisição seguinte**, sem o usuário
precisar sair e entrar de novo.

Um operador com **Usuários** liberado administra os outros operadores, mas não vira gerente
por esse caminho: ele não cria nem edita gerente, e não consegue liberar para ninguém o que
ele mesmo não usa.

### Por função, por companhia e por graduação (em quem ele mexe)

São **três** recortes empilhados, e os três valem ao mesmo tempo:

| Recorte | Onde se define | O que faz |
|---|---|---|
| **função de serviço** | Usuários | só as funções marcadas; nenhuma marcada é *nenhuma*, não "todas" |
| **companhia** | Usuários | só as companhias por que ele responde; nenhuma marcada = sem recorte |
| **graduação** | Postos e graduações | **de cabo para cima é só o gerente** |

A graduação é a regra que o batalhão pediu: o sargenteante resolve a escala dos
**soldados** da companhia dele — escala, retira da escala, troca, define o tipo
de escala. De cabo para cima (cabo, sargento, oficial) ele **vê, mas não
altera**: o caminho é a aba de Solicitações, e quem muda é o gerente. Cada
graduação diz isso de si na tela *Postos e graduações*, e graduação nova nasce
restrita ao gerente.

A regra vale em **toda** porta que altera militar, e não só nas telas de escala:
Escala do dia, Visualização geral, Retirar da escala, Trocas, Tipo de escala,
**Alterações excepcionais**, quem concorre a cada serviço, apagar um serviço
avulso e o próprio cadastro do militar (inclusive a importação de CSV). Não
adianta contornar por outro caminho.

Três coisas, por valerem para o batalhão inteiro, são **sempre do gerente**,
ainda que a funcionalidade esteja liberada para o sargenteante: alteração
excepcional **de uma graduação inteira**, a **antiguidade** dentro do posto e a
caixa que define **quais graduações o sargenteante altera**. E um operador com
*Usuários* liberado só cria usuário para a **própria** companhia, com as funções
e as funcionalidades que ele mesmo usa — senão criava um acesso para outra
companhia e entrava por ele.

Na aba **Efetivo**, o sargenteante continua **vendo** o batalhão inteiro (é
consulta, e ele precisa dela), mas só *Editar* e *Remover* o que é dele; nas
outras linhas aparece "do gerente". E **"Tirar da escala" não é dele em nenhuma
linha**: saída da OM é transferência, baixa ou desligamento — não é
movimentação de escala —, então só o gerente faz, e o sargenteante pede pela aba
de solicitações.

O que ele não pode editar, ele pede. A aba **Solicitações** separa as três
espécies de pedido:

| Aba | O que é | Como se resolve |
|---|---|---|
| **Troca simples** | alguém assume o serviço de outro | aceite de quem responde pelo militar + confirmação do gerente, e a escala muda sozinha |
| **Troca direta** | dois serviços trocam de lugar | idem, com os dois serviços |
| **Personalizada** | pedido escrito, para o que não é troca | o gerente responde aceitando ou recusando |

Nas duas primeiras, **a escolha aqui é livre**: qualquer serviço, qualquer
militar, de qualquer companhia e de qualquer graduação. É a diferença entre esta
aba e as páginas de troca do menu — lá a alteração entra na escala na hora, e por
isso a lista só oferece o que é dele; aqui nada é aplicado sem o aceite de quem
tem os militares, então limitar a escolha seria impedir o sargenteante de
**pedir**, que é justamente para isso que a aba existe. A aba mostra o que está
esperando **você** em destaque, com os botões de aceitar e recusar.

A terceira é a caixa de texto, com **três caixas** — *pendentes* (chegou e
ninguém viu), *lidas* (visto, em andamento) e *resolvidas* —, e o contador do
menu conta só as pendentes, para o número baixar quando ele realmente trata a
fila.

---

## Manutenção

### Refazer um serviço a partir de um dia

O botão **Aplicar atualização** refaz tudo, de hoje até o fim do horizonte. O
ajuste fino é outro: depois de corrigir folga e lançamento à mão, o que se quer
é que **um serviço** se redistribua **de uma data em diante**, com as folgas de
agora, sem encostar nos dias já acertados nem nos outros serviços.

É o que faz **↻ Refazer um serviço a partir de um dia**, no Painel, e o botão
**↻ Regerar Escala** no cabeçalho de cada bloco da Visualização geral — este já
vem com o serviço em que você está trabalhando.

- **A partir de**: este dia e os seguintes são refeitos **até o fim da escala**;
  os anteriores ficam intactos. Dia que já passou é recusado — o passado é o
  histórico de folga de todo mundo. Não há data final a informar: "daqui para
  frente" alcança o horizonte de geração e, se houver lançamento mais adiante,
  vai até ele.
- **Refazer também o que foi lançado à mão**: desmarcado (o normal), o
  lançamento manual, a troca e a rendição do período **sobrevivem** e o resto se
  arruma em volta deles; marcado, o período é limpo e redistribuído do zero.

Os outros serviços entram na conta como ocupação: ninguém é escalado duas vezes
no mesmo dia. O **gerente** refaz o serviço inteiro; o **sargenteante** também
regera, mas só as **vagas a cargo da companhia dele** e de graduação que ele
altera — as vagas das outras companhias não são tocadas, cada escala fica
segregada, e para ele o lançamento à mão sempre sobrevive. Depois de refazer,
**Aplicar atualização** publica para a tropa. Se o serviço tiver par de antiguidade com outro, vale conferir a
conferência do Painel: a correção de antiguidade entre funções só acontece
quando as duas são planejadas juntas.

### Conferência da escala

O Painel confere a escala gravada e aponta, sem precisar gerar nada:

- militar escalado durante a própria dispensa (hoje só em dia que já passou: dispensa nova
  tira o militar do serviço na hora);
- militar inativo que continua na escala;
- vaga sem ninguém;
- intervalo menor que o configurado;
- antiguidade invertida entre dois serviços — o moderno no serviço que comanda o do antigo.

Ele também avisa quando a escala de trabalho mudou e a tropa ainda não viu.

### Cópia de segurança

Pelo painel, sem tocar no servidor: aba **Backup e restauração**, no menu.

- **Gerar e baixar backup** monta um `.sql` com tudo — efetivo, postos, funções e vagas,
  dispensas, calendário, escala de trabalho e escala publicada — e baixa no computador do
  brigada, já nomeado com a data.
- **Restaurar** sobe um `.sql` e substitui o banco inteiro. É destrutivo e pede confirmação;
  gere um backup do estado atual antes.

Quem vê esses botões é o **gerente** e quem ele tiver marcado com a funcionalidade
*Backup e restauração*. O arquivo é gerado pela própria conexão da API
(`api/src/crud/sql-dump.ts`), não pelo `mysqldump`: o cliente que vem no Alpine é o do
MariaDB e não fala o `caching_sha2_password` do MySQL 8 — gerando aqui, o backup usa as
mesmas credenciais da aplicação e a imagem não carrega pacote extra.

Pela linha de comando, com a senha de root do banco:

```bash
# salvar
docker exec escala-db mysqldump -u root -p"$DB_SENHA_ROOT" escala_db > escala-$(date +%F).sql

# restaurar
docker exec -i escala-db mysql -u root -p"$DB_SENHA_ROOT" escala_db < escala-2026-11-18.sql
```

O banco vive no volume `dados-mysql`; `docker compose down` não apaga os dados
(`docker compose down -v` apaga — cuidado). Guarde o `.sql` **fora do servidor**.

### Registros e atualização

```bash
docker compose logs -f api
sudo ./instalar.sh --atualizar     # ou: docker compose up -d --build
```

O esquema do banco é conferido e ajustado sozinho na subida da API.

> `docker compose logs` quer o nome do **serviço** (`api`, `db`, `web`), não o do
> container (`escala-api`). Com o nome do container ele responde
> `no such service`. Para usar o nome do container: `docker logs escala-api`.

### Quando a API sobe e cai em laço

Sintoma: `escala-db` saudável, `escala-web` no ar, e `docker ps` mostra
`escala-api` com um "Up" bem menor que a idade do container — ele reinicia a
cada ~60s.

```bash
docker compose logs --tail 40 api
```

Se aparecer `Access denied for user 'brigada'`, a causa é esta: o MySQL só lê
`MYSQL_USER`/`MYSQL_PASSWORD` quando **inicializa o volume vazio**. Se houve uma
tentativa de instalação antes, o volume `dados-mysql` guardou a senha antiga e o
`.env` novo traz outra — a API tenta entrar por 60 s (20 tentativas de 3 s),
desiste, sai, e o `restart: unless-stopped` recomeça o ciclo.

O `instalar.sh` detecta e conserta isso sozinho antes de esperar pela API. À mão:

```bash
# acerta a senha do usuário da aplicação usando o root do banco
docker exec -i -e MYSQL_PWD="$DB_SENHA_ROOT" escala-db mysql -u root <<SQL
ALTER USER 'brigada'@'%' IDENTIFIED BY '$DB_SENHA';
GRANT ALL PRIVILEGES ON \`escala_db\`.* TO 'brigada'@'%';
FLUSH PRIVILEGES;
SQL
docker compose restart api
```

Se nem o root entrar, o `.env` inteiro é de outra instalação: recupere o `.env`
antigo, ou — **só se não houver dado nenhum a perder** — `docker compose down -v`
e instale de novo.

Outro erro que produz o mesmo laço, mas por motivo diferente, é o `synchronize`
não conseguir migrar o esquema — por exemplo
`Cannot drop index 'uq_funcao_posto_companhia': needed in a foreign key constraint`.
O MySQL usa a unique composta como índice de apoio da chave estrangeira e não
deixa derrubá-la enquanto a FK existir. Esses acertos ficam em
`api/src/common/pre-sync.ts`, que roda **antes** da comparação do `synchronize`;
se aparecer um caso novo, é lá que se acrescenta.

---

## Desenvolvimento

```
api/     API em NestJS 12 + TypeORM + MySQL 8
web/     Workspace Angular 22 com duas aplicações (viewer e admin) e código comum
docs/    Imagens do README
```

```bash
# API
cd api && npm install && npm run build && npm start

# Interfaces
cd web && npm install
npx ng serve viewer --port 4200   # tropa
npx ng serve admin  --port 4300   # brigada
```

### Testes

```bash
cd api
npx tsc -p tsconfig.json              # compila também os .spec
node dist/test/planejador.spec.js     # 150 verificações das regras, sem banco
node dist/test/csv.spec.js            # 30 verificações do leitor de CSV
node dist/test/boletim.spec.js        # 18 verificações do formato do Boletim Interno
node dist/test/feriados.spec.js       # 28 verificações dos feriados nacionais
node dist/test/sql-dump.spec.js       # 23 verificações do backup SQL
node dist/test/permissoes.spec.js     # 16 verificações das permissões por usuário
node dist/test/folga.spec.js          # 20 verificações da folga em dias da escala
node dist/test/escopo.spec.js         # 15 verificações de quem edita qual vaga
node dist/test/rendicao.spec.js       # 14 verificações da rendição e da folga de dois donos

# Integração: exige a pilha no ar e o banco VAZIO
./test/reset-banco.sh
docker compose restart api
API=http://127.0.0.1/api node test/integracao.mjs       # 549 verificações
```

O `planejador.spec.js` é o que importa mais: cada bloco verifica uma regra da escala —
folga, intervalo, dispensa, desempate, escala corrida, escala por militar, hierarquia entre
serviços, troca de serviço, vaga por companhia, cota por dia da semana, exceção de cota num
dia, vaga com mais de um posto elegível, serviço eventual por dia marcado — isoladamente, sem
precisar de banco.

### Visual

O tema é de Guerra Eletrônica e Cibernética: radar, espectro, forma de onda e trilhas de
circuito. O papel de parede é um SVG próprio
(`web/projects/shared/src/arte/fundo-gee.svg`, copiado para a pasta `public/` de cada
aplicação) e aparece no cabeçalho da tela da tropa, na entrada e no menu lateral.

A tabela da escala fica deliberadamente em fundo claro e sólido: ela é lida de longe, às
vezes impressa, e arte atrás de nome de militar atrapalha. Cores, raios e sombras estão em
variáveis CSS no topo de `web/projects/shared/src/estilos/base.scss` — mexer ali muda as
duas interfaces de uma vez.

---

## Licença

MIT — veja [LICENSE](LICENSE). Em resumo: qualquer OM (ou qualquer pessoa) pode usar,
alterar e redistribuir, mantendo o aviso de direitos autorais.

Desenvolvido por Ten Luis Gustavo (LGTutoriais) e Sgt Jokobson, no 9º Batalhão de
Comunicações e Guerra Eletrônica.
