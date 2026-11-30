import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, IsNull, LessThan, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { UsuarioAtual } from '../auth/usuario-atual';
import {
  addDays,
  diaDaSemana,
  intervaloDatas,
  isYmd,
  primeiroDiaDoMes,
  ultimoDiaDoMes,
} from '../common/date-utils';
import { TIPOS_ESCALA, TipoEscala } from '../common/enums';
import { podeEditarMilitar } from '../common/escopo';
import { mesmaCompanhia } from '../common/texto';
import { DiasService } from '../crud/dias';
import {
  AlteracaoExcepcional,
  Dispensa,
  Escalacao,
  Funcao,
  FuncaoVaga,
  Militar,
  VagaExcecao,
} from '../entities';
import {
  avaliarAlteracoes,
  fimDaIndisponibilidade,
  inicioDaIndisponibilidade,
  ocorreNoDia,
  VagaInfo,
  cotaDaVaga,
  dataComFolgaDeEscala,
  diasDeFolgaNaEscala,
  donosDaFolga,
  indexarExcecoesVaga,
  tipoEscalaDaFuncao,
  tipoEscalaDoMilitar,
  tipoDoDia,
} from './planejador';

/** AAAA-MM com mês de verdade: `2026-13` passava e virava data inválida. */
const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

/** A vaga do banco no formato de `cotaDaVaga`, a regra única de cota. */
function paraCota(v: FuncaoVaga): VagaInfo {
  return {
    funcaoId: v.funcaoId,
    postoIds: (v.postos ?? []).map((p) => p.id),
    qtdPreta: v.qtdPreta,
    qtdVermelha: v.qtdVermelha,
    qtdCorrida: v.qtdCorrida,
    companhia: v.companhia ?? '',
    diasSemana: v.diasSemana,
    qtd: v.qtd,
  };
}


/**
 * Uma célula da planilha. Só o que não é o caso comum vai no objeto — o caso
 * comum é "tem tanto de folga" —, por isso tudo aqui é opcional: a resposta do
 * mês inteiro são milhares de células.
 */
export interface CelulaDaVisao {
  folga: number | null;
  /**
   * O "X": este serviço **conta a folga dele**.
   *
   * É o X da planilha de papel, e por isso ele fica com quem gasta a folga —
   * numa troca, o titular, mesmo que quem tenha ido ao serviço seja outro.
   */
  escalado?: boolean;
  /** Ele entrou neste serviço **rendendo** outro militar no meio do dia ("R"). */
  rendeu?: boolean;
  /**
   * Ele está **fisicamente** de serviço neste dia.
   *
   * Separado do X de propósito: numa troca, o X fica com o titular, que não vai
   * ao serviço. Quem edita precisa saber quem está lançado de fato — é por isso
   * que os botões de escalar e tirar olham este campo, e não o X.
   */
  deServico?: boolean;
  /**
   * O "T": ele está tirando o serviço, mas a folga é de outro — a troca.
   * Traz o nome de quem conta a folga, para o aviso ao passar o mouse.
   */
  cobrindoPara?: string;
  /** No X do titular: quem foi ao serviço no lugar dele. */
  cobertoPor?: string;
  /** No R: o militar cujo serviço ele rendeu. */
  rendicaoDe?: string;
  /** No X de quem foi rendido: quem assumiu no meio do serviço. */
  rendidoPor?: string;
  outraFuncao?: string;
  proibido?: boolean;
  naoOcorre?: boolean;
}

/**
 * A planilha de visão geral: um bloco por função de serviço, um militar por
 * linha, um dia por coluna.
 *
 * É a vista que a planilha antiga dava e que as telas por dia não davam: com o
 * mês inteiro à frente, dá para ver de relance quem está acumulando folga, onde
 * a escala pesa sempre nos mesmos e qual semana vai ficar descoberta.
 *
 * O cálculo de folga precisa ser feito uma vez para o mês, caminhando dia a dia
 * — fazer por dia, como a tela da Escala do dia faz, seria reler o histórico
 * trinta vezes.
 */
@Injectable()
export class VisaoGeralService {
  constructor(
    @InjectRepository(Militar) private readonly militares: Repository<Militar>,
    @InjectRepository(Funcao) private readonly funcoes: Repository<Funcao>,
    @InjectRepository(Escalacao) private readonly escalacoes: Repository<Escalacao>,
    @InjectRepository(Dispensa) private readonly dispensas: Repository<Dispensa>,
    @InjectRepository(AlteracaoExcepcional)
    private readonly alteracoes: Repository<AlteracaoExcepcional>,
    @InjectRepository(VagaExcecao) private readonly excecoesVaga: Repository<VagaExcecao>,
    private readonly dias: DiasService,
  ) {}

  async doMes(mesPedido: string | undefined, usuario: UsuarioAtual) {
    // Mês malformado é erro de quem chamou, não "mostra o mês corrente": a
    // tela nunca manda isso, e cair no silêncio esconderia um link errado.
    if (mesPedido && !RE_MES.test(mesPedido)) {
      throw new BadRequestException('Mês inválido (use AAAA-MM)');
    }
    const mes = mesPedido ?? new Date().toISOString().slice(0, 7);
    // Na TELA o sargenteante vê só quem ele edita: a planilha dele é a dos
    // soldados da companhia dele, nos serviços que eles tiram. O `.xlsx`
    // continua inteiro — é documento de consulta, não de edição.
    return {
      mes,
      ...(await this.montar(primeiroDiaDoMes(mes), ultimoDiaDoMes(mes), usuario, true)),
    };
  }

  /**
   * A planilha de um período qualquer.
   *
   * Separado de `doMes` porque o `.xlsx` que o brigada baixa é esta mesma
   * planilha de um período escolhido por ele. Montar duas vezes a mesma conta
   * de folga, uma para a tela e outra para o arquivo, é como as duas acabariam
   * divergindo.
   */
  async montar(
    inicio: string,
    fim: string,
    usuario: UsuarioAtual,
    /**
     * Mostrar só os militares que este usuário edita.
     *
     * Ligado pela tela: o sargenteante abre a planilha para trabalhar, e linha
     * que ele não pode tocar só atrapalha — some o bloco inteiro quando nenhum
     * militar dele concorre àquele serviço. Desligado pelo `.xlsx`, que é a
     * escala do batalhão para consulta.
     */
    apenasEditaveis = false,
  ) {
    const ano = fim.slice(0, 4);

    const [
      militares,
      funcoes,
      doMes,
      anteriores,
      noAno,
      dispensas,
      alteracoes,
      excecoes,
      cotasDoMes,
      feriados,
    ] =
      await Promise.all([
        this.militares.find({
          where: { ativo: true },
          relations: { posto: true, funcoesBloqueadas: true },
          // Hierarquia primeiro, antiguidade dentro do posto depois — é a ordem
          // da planilha e de qualquer relação de militares. `ordemAntiguidade`
          // sozinha não serve: ela é numerada **dentro de cada posto**, então
          // ordenar só por ela intercala os postos (todos os "1º da fila" de
          // cada graduação, depois todos os "2º"…), e os nomes apareciam fora
          // da hierarquia.
          order: { posto: { ordem: 'ASC' }, ordemAntiguidade: 'ASC', id: 'ASC' },
        }),
        this.funcoes.find({
          where: { ativo: true },
          relations: { vagas: { postos: true }, dias: true, periodos: true },
          order: { ordem: 'ASC' },
        }),
        // O que está lançado no mês: é o "X" de cada célula.
        this.escalacoes.find({ where: { data: Between(inicio, fim) } }),
        // Histórico anterior ao mês: semeia a folga do primeiro dia.
        this.escalacoes.find({ where: { data: LessThan(inicio) }, order: { data: 'ASC' } }),
        // Contagem do ano, para as duas colunas de quantidade.
        this.escalacoes.find({
          where: { data: Between(`${ano}-01-01`, `${ano}-12-31`) },
          select: {
            militarId: true,
            militarFolgaId: true,
            militarRendicaoId: true,
            folgaRendicao: true,
            funcaoId: true,
          },
        }),
        this.dispensas.find(),
        this.alteracoes.find({
          where: [
            { dataInicio: LessThanOrEqual(fim), dataFim: MoreThanOrEqual(inicio) },
            { dataInicio: LessThanOrEqual(fim), dataFim: IsNull() },
          ],
        }),
        this.dias.mapaDeExcecoes(inicio, addDays(fim, 40)),
        this.excecoesVaga.find({ where: { data: Between(inicio, fim) } }),
        this.dias.feriadosDoPeriodo(inicio, fim),
      ]);

    const cotasTrocadas = indexarExcecoesVaga(cotasDoMes);
    const datas = intervaloDatas(inicio, fim);
    const foraDaFolga = new Set(funcoes.filter((f) => !f.contaFolga).map((f) => f.id));

    // --- folga de cada militar, dia a dia, calculada uma vez para o mês
    const zero = new Map<number, Record<TipoEscala, string | null>>();
    for (const m of militares) {
      zero.set(m.id, {
        PRETA: m.dataZeroPreta,
        VERMELHA: m.dataZeroVermelha,
        CORRIDA: m.dataZeroCorrida,
      });
    }
    const marcoDaFolga = new Map(militares.map((m) => [m.id, m.folgaDesde ?? null]));
    const aplicar = (e: Escalacao) => {
      if (!e.zeraFolga || foraDaFolga.has(e.funcaoId)) return;
      // Pode ser mais de um: numa rendição a folga vai para o titular, para
      // quem rendeu, ou para os dois.
      for (const dono of donosDaFolga(e)) {
        // Serviço anterior ao marco de recontagem não conta para a folga dele:
        // é o que a promoção com folga resetada grava.
        const marco = marcoDaFolga.get(dono) ?? null;
        if (marco && e.data < marco) continue;
        const atual = zero.get(dono);
        if (!atual) continue;
        const anterior = atual[e.tipoEscala];
        if (!anterior || e.data > anterior) atual[e.tipoEscala] = e.data;
      }
    };
    for (const e of anteriores) aplicar(e);

    /**
     * Folga em dias DA ESCALA, não de calendário — é como a tropa conta e como
     * a planilha de parede contava: sábado não acumula folga preta.
     *
     * A conta é feita por acumulado: `acumulado[tipo][data]` é quantos dias
     * daquele tipo passaram desde uma base, então a folga de uma célula é uma
     * subtração. Contar dia a dia dentro da célula seria varrer o calendário
     * de novo para cada militar em cada dia do mês.
     */
    const acumulado: Record<TipoEscala, Map<string, number>> = {
      PRETA: new Map(),
      VERMELHA: new Map(),
      CORRIDA: new Map(),
    };
    {
      const zerosConhecidos = [...zero.values()]
        .flatMap((z) => TIPOS_ESCALA.map((t) => z[t]))
        .filter((d): d is string => !!d);
      const base = [inicio, ...zerosConhecidos].sort()[0];
      // A conta começa na base, que pode ser **meses** antes do mês mostrado —
      // e as exceções do calendário precisam cobrir esse trecho. Com o mapa
      // começando no mês, feriado anterior a ele era contado como dia comum e a
      // planilha mostrava um número de folga diferente do que o Efetivo e a
      // previsão mostram para o mesmo dia.
      const excecoesDaFolga =
        base < inicio ? await this.dias.mapaDeExcecoes(base, fim) : excecoes;
      const contagem: Record<TipoEscala, number> = { PRETA: 0, VERMELHA: 0, CORRIDA: 0 };
      for (const d of intervaloDatas(base, fim)) {
        const doDia = tipoDoDia(d, excecoesDaFolga);
        contagem.CORRIDA++;
        contagem[doDia]++;
        for (const t of TIPOS_ESCALA) acumulado[t].set(d, contagem[t]);
      }
      // Dia anterior à base: nenhum dia acumulado ainda.
      for (const t of TIPOS_ESCALA) acumulado[t].set(addDays(base, -1), 0);
    }
    const folgaDe = (zeroDoTipo: string | null, data: string, tipo: TipoEscala) => {
      if (!zeroDoTipo) return null;
      const ate = acumulado[tipo].get(data);
      const desde = acumulado[tipo].get(zeroDoTipo);
      if (ate === undefined || desde === undefined) return null;
      return Math.max(0, ate - desde);
    };

    // folgaPorDia[militarId][data] = { PRETA, VERMELHA, CORRIDA }
    const folgaPorDia = new Map<number, Map<string, Record<TipoEscala, number | null>>>();
    const porData = new Map<string, Escalacao[]>();
    for (const e of doMes) {
      const lista = porData.get(e.data) ?? [];
      lista.push(e);
      porData.set(e.data, lista);
    }
    for (const data of datas) {
      for (const m of militares) {
        const z = zero.get(m.id)!;
        const linha = folgaPorDia.get(m.id) ?? new Map();
        const valores = {} as Record<TipoEscala, number | null>;
        for (const t of TIPOS_ESCALA) {
          // A folga só existe a partir do último serviço. A data de zeramento
          // cadastrada pode ser posterior ao começo do mês que está na tela
          // (o efetivo foi importado com a data do último serviço de cada um),
          // e aí não há contagem a mostrar: a célula fica vazia em vez de
          // mostrar um número negativo, que não quer dizer nada.
          valores[t] = z[t] && z[t]! <= data ? folgaDe(z[t], data, t) : null;
        }
        linha.set(data, valores);
        folgaPorDia.set(m.id, linha);
      }
      // Os serviços do dia só afetam a folga dos dias seguintes.
      for (const e of porData.get(data) ?? []) aplicar(e);
    }

    // --- contagem do ano
    //
    // Só o total. A contagem por função existiu e saiu: o brigada conta serviço
    // para medir carga, e carga é a soma — uma coluna por função dizia pouco e
    // apertava a parte da planilha que importa, que são os dias.
    const contaTotal = new Map<number, number>();
    for (const e of noAno) {
      for (const dono of donosDaFolga(e)) {
        contaTotal.set(dono, (contaTotal.get(dono) ?? 0) + 1);
      }
    }

    // --- índices auxiliares
    const nomeDe = (id: number | null | undefined) => {
      if (id == null) return '';
      const m = militares.find((x) => x.id === id);
      return m ? `${m.posto?.abreviacao ?? ''} ${m.nomeGuerra}`.trim() : 'outro militar';
    };

    /**
     * O papel de cada militar em cada dia — é ele que decide a letra da célula.
     *
     * Um serviço envolve até três pessoas: quem vai (`militarId`), de quem é a
     * folga (`donosDaFolga`, que numa rendição pode ser dois) e quem rendeu. A
     * planilha marca **X em quem gasta a folga**, porque é isso que o X sempre
     * quis dizer; quem foi no lugar de outro leva "T", e quem rendeu leva "R".
     *
     * Ninguém tem dois papéis no mesmo dia: a gravação já barra quem apareceria
     * duas vezes, inclusive como titular de folga.
     */
    const papelNoDia = new Map<
      string,
      {
        funcaoId: number;
        contaFolga: boolean;
        deServico: boolean;
        rendeu: boolean;
        donos: number[];
        militarId: number | null;
        militarRendicaoId: number | null;
      }
    >();
    for (const e of doMes) {
      const donos = donosDaFolga(e);
      const envolvidos = new Set<number>([
        ...(e.militarId !== null ? [e.militarId] : []),
        ...(e.militarRendicaoId !== null ? [e.militarRendicaoId] : []),
        ...donos,
      ]);
      for (const id of envolvidos) {
        papelNoDia.set(`${id}:${e.data}`, {
          funcaoId: e.funcaoId,
          contaFolga: donos.includes(id),
          deServico: e.militarId === id || e.militarRendicaoId === id,
          rendeu: e.militarRendicaoId === id,
          donos,
          militarId: e.militarId,
          militarRendicaoId: e.militarRendicaoId,
        });
      }
    }
    const nomePorFuncao = new Map(funcoes.map((f) => [f.id, f.nome]));
    const alteracoesDe = (m: Militar) =>
      alteracoes
        .filter((a) => a.militarId === m.id || a.postoId === m.postoId)
        .map((a) => ({
          tipo: a.tipo,
          nominal: a.militarId != null,
          funcaoId: a.funcaoId,
          escalas: a.escalas,
          diasSemana: a.diasSemana,
          dataInicio: a.dataInicio,
          dataFim: a.dataFim,
        }));

    const infoDias = datas.map((data) => ({
      data,
      diaSemana: diaDaSemana(data),
      tipo: tipoDoDia(data, excecoes),
      feriado: feriados.get(data) ?? null,
    }));

    // --- um bloco por função
    const blocos = funcoes.map((f) => {
      const postosDaFuncao = new Set(
        (f.vagas ?? []).flatMap((v) => (v.postos ?? []).map((p) => p.id)),
      );
      const companhiasDaFuncao = (f.vagas ?? []).map((v) => v.companhia ?? '').filter(Boolean);
      const infoFuncao = {
        id: f.id,
        nome: f.nome,
        sistema: f.sistema,
        ordem: f.ordem,
        exigeHabilitacao: f.exigeHabilitacao,
        preferenciaAntiguidade: f.preferenciaAntiguidade,
        diasMarcados: f.somenteDiasMarcados ? (f.dias ?? []).map((d) => d.data) : null,
        periodos: (f.periodos ?? []).map((p) => ({
          tipo: p.tipo,
          dataInicio: p.dataInicio,
          dataFim: p.dataFim,
        })),
      };

      // Quem aparece no bloco: o posto previsto na vaga, quem alguma alteração
      // libera, e quem está lançado nela (para um lançamento fora do previsto
      // não desaparecer da vista).
      const lancadosNaFuncao = new Set(
        doMes.filter((e) => e.funcaoId === f.id && e.militarId !== null).map((e) => e.militarId!),
      );
      const doBloco = militares
        // A planilha de trabalho do sargenteante: só os militares dele. O
        // recorte é o mesmo de editar a célula, então nada que apareça aqui
        // dá 403 depois — e bloco em que nenhum militar dele concorre sai de
        // vista mais abaixo, em vez de ficar como uma tabela só de leitura.
        .filter((m) => !apenasEditaveis || this.podeEditar(usuario, f.id, m))
        .filter((m) => {
          if (lancadosNaFuncao.has(m.id)) return true;
          if ((m.funcoesBloqueadas ?? []).some((b) => b.id === f.id)) return false;
          if (f.exigeHabilitacao && !m.habilitadoMotorista) return false;
          if (postosDaFuncao.has(m.postoId)) return true;
          return alteracoesDe(m).some(
            (a) => a.tipo === 'PERMITE' && a.funcaoId === f.id,
          );
        });

      return {
        funcaoId: f.id,
        nome: f.nome,
        sistema: f.sistema,
        contaFolga: f.contaFolga,
        /** `true` faz todo dia valer como escala corrida, qualquer que seja. */
        escalaCorrida: f.sistema === 'CORRIDA',
        /** Postos previstos, para o cabeçalho do bloco. */
        postos: [
          ...new Set(
            (f.vagas ?? []).flatMap((v) => (v.postos ?? []).map((p) => p.abreviacao)),
          ),
        ],
        /** Previsto por dia, para o brigada conferir a conta de relance. */
        previsto: infoDias.map((d) => {
          if (!ocorreNoDia(infoFuncao, d.data)) return 0;
          const tipo = tipoEscalaDaFuncao(infoFuncao, d.data, excecoes);
          return (f.vagas ?? []).reduce(
            (t, v) => t + cotaDaVaga(paraCota(v), tipo, d.data, cotasTrocadas),
            0,
          );
        }),
        militares: doBloco.map((m) => {
          const alts = alteracoesDe(m);
          // A dispensa vai como FAIXA, uma vez por militar, em vez de repetida
          // em cada célula: o motivo é a mesma string em até 31 dias, e a
          // resposta do mês inteiro já é grande.
          const minhasDispensas = dispensas
            .filter((x) => x.militarId === m.id)
            .map((x) => ({
              id: x.id,
              // A faixa começa na véspera quando ela foi pedida: é dia em que
              // ele já não tira serviço, e a planilha pinta igual.
              de: inicioDaIndisponibilidade(x),
              ate: fimDaIndisponibilidade(x, excecoes),
              motivo: x.motivo,
              /** Dia em que se apresenta; nulo quando não precisa. */
              apresentacao: x.aguardaApresentacao
                ? fimDaIndisponibilidade(x, excecoes)
                : null,
              /**
               * Véspera liberada; nulo quando não foi pedida. Verde na
               * planilha, como o dia da apresentação: nos dois ele está fora
               * sem estar de licença.
               */
              vespera: x.dispensaDiaAnterior ? inicioDaIndisponibilidade(x) : null,
            }))
            .filter((x) => x.de <= fim && x.ate >= inicio);

          return {
            militarId: m.id,
            postoId: m.postoId,
            postoAbrev: m.posto?.abreviacao ?? '',
            nomeGuerra: m.nomeGuerra,
            companhia: m.companhia ?? '',
            /** Nulo = segue a escala do serviço; é o padrão. */
            sistemaEscala: m.sistemaEscala ?? null,
            svNoAno: contaTotal.get(m.id) ?? 0,
            /** Não depende do dia, então vem uma vez por militar. */
            podeEditar: this.podeEditar(usuario, f.id, m),
            dispensas: minhasDispensas,
            // Célula enxuta: só o que não é o caso comum. O tipo de escala do
            // dia sai de `dias`, e da escala corrida do próprio bloco.
            celulas: infoDias.map((d) => {
              // A escala do militar, não a do serviço: é a conta de folga dele
              // que a célula mostra e que o serviço dele zera.
              const tipo = tipoEscalaDoMilitar(
                m,
                tipoEscalaDaFuncao(infoFuncao, d.data, excecoes),
                d.data,
                excecoes,
              );
              const papel = papelNoDia.get(`${m.id}:${d.data}`);
              const funcaoNoDia = papel?.funcaoId;
              const { proibido } = avaliarAlteracoes(
                { ...m, alteracoes: alts } as never,
                f.id,
                tipo,
                d.data,
              );
              const celula: CelulaDaVisao = {
                folga: folgaPorDia.get(m.id)?.get(d.data)?.[tipo] ?? null,
              };
              if (funcaoNoDia === f.id && papel) {
                if (papel.deServico) celula.deServico = true;
                if (papel.rendeu) {
                  // "R": assumiu no meio do serviço de outro.
                  celula.rendeu = true;
                  celula.rendicaoDe = nomeDe(papel.militarId);
                } else if (papel.contaFolga) {
                  // "X": é a folga dele que este serviço gasta.
                  celula.escalado = true;
                  if (papel.militarId !== null && papel.militarId !== m.id) {
                    celula.cobertoPor = nomeDe(papel.militarId);
                  }
                  if (papel.militarRendicaoId !== null) {
                    celula.rendidoPor = nomeDe(papel.militarRendicaoId);
                  }
                } else {
                  // "T": foi ao serviço, mas a folga é de outro.
                  celula.cobrindoPara = papel.donos
                    .filter((id) => id !== m.id)
                    .map((id) => nomeDe(id))
                    .filter(Boolean)
                    .join(' e ');
                }
              }
              else if (funcaoNoDia !== undefined) {
                celula.outraFuncao = nomePorFuncao.get(funcaoNoDia) ?? '';
              }
              if (proibido) celula.proibido = true;
              if (!ocorreNoDia(infoFuncao, d.data)) celula.naoOcorre = true;
              return celula;
            }),
          };
        }),
      };
    });

    return {
      inicio,
      fim,
      dias: infoDias,
      // Bloco sem nenhum militar dele é bloco que não é dele: fora da vista.
      // O gerente continua vendo tudo, inclusive serviço sem ninguém, que é
      // justamente o que ele precisa enxergar para preencher.
      funcoes:
        apenasEditaveis && usuario.papel !== 'ADMIN'
          ? blocos.filter((b) => b.militares.length > 0)
          : blocos,
    };
  }

  /**
   * Liga ou desliga o "X" de uma célula, sem mexer no resto do dia.
   *
   * A tela da Escala do dia manda o escopo inteiro de uma função; aqui o
   * brigada clica numa célula só, e reconstruir o dia no navegador para enviar
   * de volta seria pedir para perder lançamento alheio no caminho.
   */
  async alternarCelula(
    dto: { data: string; funcaoId: number; militarId: number; escalado: boolean },
    usuario: UsuarioAtual,
  ) {
    if (!isYmd(dto.data)) throw new BadRequestException('Data inválida (use AAAA-MM-DD)');
    const funcao = await this.funcoes.findOne({
      where: { id: dto.funcaoId },
      relations: { vagas: { postos: true } },
    });
    if (!funcao) throw new NotFoundException('Função não encontrada');
    const militar = await this.militares.findOne({
      where: { id: dto.militarId },
      relations: { posto: true },
    });
    if (!militar) throw new NotFoundException('Militar não encontrado');

    if (!this.podeEditar(usuario, funcao.id, militar)) {
      throw new ForbiddenException(
        `${militar.nomeGuerra} não está entre os militares que você pode editar: ` +
          'confira a função liberada, a companhia e a graduação dele — de cabo para cima, ' +
          'a alteração é do gerente da escala.',
      );
    }

    const existente = await this.escalacoes.findOne({
      where: { data: dto.data, funcaoId: dto.funcaoId, militarId: dto.militarId },
    });

    if (!dto.escalado) {
      if (existente) await this.escalacoes.delete(existente.id);
      return { ok: true, escalado: false };
    }
    if (existente) return { ok: true, escalado: true };

    // Ninguém tira dois serviços no mesmo dia; a unique do banco também barra,
    // mas aqui a mensagem diz onde ele já está.
    const noDia = await this.escalacoes.findOne({
      where: { data: dto.data, militarId: dto.militarId },
      relations: { funcao: true },
    });
    if (noDia) {
      throw new BadRequestException(
        `${militar.nomeGuerra} já está em "${noDia.funcao?.nome}" neste dia.`,
      );
    }

    const excecoes = await this.dias.mapaDeExcecoes(dto.data, dto.data);
    const tipo = tipoEscalaDaFuncao(
      {
        id: funcao.id,
        nome: funcao.nome,
        sistema: funcao.sistema,
        ordem: funcao.ordem,
        exigeHabilitacao: funcao.exigeHabilitacao,
        preferenciaAntiguidade: funcao.preferenciaAntiguidade,
      },
      dto.data,
      excecoes,
    );
    const companhiaDaVaga =
      (funcao.vagas ?? []).find((v) =>
        mesmaCompanhia(v.companhia ?? '', militar.companhia ?? ''),
      )?.companhia ?? '';

    // "Militar da companhia dele, dentro das vagas designadas": se a função tem
    // as vagas repartidas por companhia e nenhuma delas é da companhia do
    // militar, aquela vaga não é do sargenteante para preencher. O caminho dele
    // aí é a solicitação, não a planilha.
    if (usuario.papel !== 'ADMIN' && !companhiaDaVaga) {
      const repartida = (funcao.vagas ?? []).some((v) => (v.companhia ?? '').trim() !== '');
      if (repartida) {
        throw new ForbiddenException(
          `Em "${funcao.nome}" não há vaga a cargo da companhia de ${militar.nomeGuerra}. ` +
            'Peça a alteração pela página de solicitações.',
        );
      }
    }

    await this.escalacoes.insert({
      data: dto.data,
      funcaoId: funcao.id,
      militarId: militar.id,
      postoId: militar.postoId,
      companhia: companhiaDaVaga,
      tipoEscala: tipo,
      zeraFolga: funcao.contaFolga,
      origem: 'MANUAL',
      travado: true,
      observacao: '',
    });
    return { ok: true, escalado: true };
  }

  /** A função no formato que o planejador espera, para as regras puras. */
  private infoDaFuncao(f: Funcao) {
    return {
      id: f.id,
      nome: f.nome,
      sistema: f.sistema,
      ordem: f.ordem,
      exigeHabilitacao: f.exigeHabilitacao,
      preferenciaAntiguidade: f.preferenciaAntiguidade,
      contaFolga: f.contaFolga,
    };
  }

  /**
   * Grava a coluna de um dia de uma vez: folga de vários militares e quem entra
   * de serviço.
   *
   * Existe porque corrigir o começo de uso célula por célula é inviável — são
   * dezenas de militares por serviço, e o brigada tem a planilha antiga na mão
   * para transcrever. Aqui ele vê a coluna inteira, digita e salva uma vez.
   *
   * Cada linha diz o que fazer: `escalar` põe no serviço daquele dia, `folga`
   * grava a contagem. As duas coisas não convivem na mesma linha — quem está de
   * serviço tem folga zero por consequência, não por informação.
   */
  async salvarColunaDoDia(
    dto: {
      data: string;
      funcaoId: number;
      linhas: { militarId: number; folga?: number | null; escalar?: boolean }[];
      /** Apagar o serviço que impede o número pedido — ver `definirFolga`. */
      limparNoCaminho?: boolean;
    },
    usuario: UsuarioAtual,
  ) {
    if (!isYmd(dto.data)) throw new BadRequestException('Data inválida (use AAAA-MM-DD)');
    const funcao = await this.funcoes.findOne({
      where: { id: dto.funcaoId },
      relations: { vagas: { postos: true } },
    });
    if (!funcao) throw new NotFoundException('Função não encontrada');

    // As exceções do dia valem para saber de que escala é a folga que está
    // sendo corrigida. Vinha um mapa vazio na conta da função, e aí dia de
    // feriado (ou virado à mão) era tratado como preta: o número ia para a
    // semente errada e a planilha, que mostra a vermelha, não mudava. Era o
    // "não salva" que o brigada relatou.
    const excecoesDoDia = await this.dias.mapaDeExcecoes(dto.data, dto.data);

    let folgasGravadas = 0;
    let escalados = 0;
    let retirados = 0;
    const avisos: string[] = [];
    /**
     * O que aconteceu em cada linha de folga.
     *
     * A tela compara `pedido` com `aplicado`: igual, gravou; diferente, há
     * serviço mais recente mandando na folga, e é isso que ela precisa mostrar
     * na própria linha em vez de fechar como se tivesse dado certo.
     */
    const resultados: {
      militarId: number;
      nomeGuerra: string;
      pedido: number;
      aplicado: number;
      apagados: number;
      conflito: { data: string; funcaoId: number; funcao: string; compartilhado: boolean } | null;
    }[] = [];

    for (const linha of dto.linhas) {
      const militar = await this.militares.findOne({ where: { id: linha.militarId } });
      if (!militar) continue;

      if (linha.escalar === true) {
        try {
          await this.alternarCelula(
            { data: dto.data, funcaoId: dto.funcaoId, militarId: linha.militarId, escalado: true },
            usuario,
          );
          escalados++;
        } catch (e) {
          // Uma linha recusada não derruba as outras: o brigada corrigiu vinte
          // e uma não cabia. O aviso diz qual e por quê.
          avisos.push(`${militar.nomeGuerra}: ${(e as Error).message}`);
        }
        continue;
      }

      if (linha.escalar === false) {
        await this.alternarCelula(
          { data: dto.data, funcaoId: dto.funcaoId, militarId: linha.militarId, escalado: false },
          usuario,
        );
        retirados++;
      }

      if (linha.folga !== undefined && linha.folga !== null) {
        // Folga é correção de contagem: só o gerente. Em vez de derrubar o
        // lote inteiro, a linha é pulada com aviso — as outras valem.
        if (usuario.papel !== 'ADMIN') {
          avisos.push(`${militar.nomeGuerra}: só o gerente altera folga.`);
          continue;
        }
        const tipo = tipoEscalaDoMilitar(
          militar,
          tipoEscalaDaFuncao(this.infoDaFuncao(funcao), dto.data, excecoesDoDia),
          dto.data,
          excecoesDoDia,
        );
        const r = await this.definirFolga(
          {
            militarId: linha.militarId,
            data: dto.data,
            tipoEscala: tipo,
            dias: linha.folga,
            limparNoCaminho: dto.limparNoCaminho,
          },
          usuario,
        );
        folgasGravadas++;
        resultados.push({
          militarId: r.militarId,
          nomeGuerra: r.nomeGuerra,
          pedido: r.pedido,
          aplicado: r.aplicado,
          apagados: r.apagados,
          conflito: r.conflito,
        });
        if (r.aviso) avisos.push(r.aviso);
      }
    }

    return {
      folgasGravadas,
      escalados,
      retirados,
      /** Quantas folgas não chegaram ao número pedido. */
      naoAplicadas: resultados.filter((r) => r.aplicado !== r.pedido).length,
      servicosApagados: resultados.reduce((t, r) => t + r.apagados, 0),
      resultados,
      avisos,
    };
  }

  /**
   * Define a folga de um militar pela própria planilha.
   *
   * O brigada informa "N dias de folga no dia tal", e a aplicação converte na
   * data em que ele zerou — que é como a folga é guardada. Se houver serviço
   * lançado depois dessa data, ele é mais recente e a folga vai continuar
   * contando dele: nesse caso devolvemos um aviso em vez de fingir que gravou.
   */
  async definirFolga(
    dto: {
      militarId: number;
      data: string;
      tipoEscala: TipoEscala;
      dias: number;
      /**
       * Apagar o serviço que impede o número pedido.
       *
       * Folga é a data do último serviço: se houver serviço mais recente que a
       * data calculada, ele manda e o número pedido não acontece. Durante a
       * transcrição da planilha antiga é comum o serviço lançado estar errado,
       * e mandar o brigada caçar o dia em outra tela era o que fazia a correção
       * parecer que "não salva". Só apaga serviço que é **só dele**: linha com
       * troca ou rendição envolve outro militar e fica para a tela do dia.
       */
      limparNoCaminho?: boolean;
    },
    usuario: UsuarioAtual,
  ) {
    if (usuario.papel !== 'ADMIN') {
      throw new BadRequestException('Só o gerente altera folga.');
    }
    if (!isYmd(dto.data)) throw new BadRequestException('Data inválida (use AAAA-MM-DD)');
    if (!TIPOS_ESCALA.includes(dto.tipoEscala)) {
      throw new BadRequestException('Escala inválida');
    }
    if (!Number.isInteger(dto.dias) || dto.dias < 0 || dto.dias > 3650) {
      throw new BadRequestException('A folga deve ser um número de 0 a 3650 dias');
    }
    const militar = await this.militares.findOne({ where: { id: dto.militarId } });
    if (!militar) throw new NotFoundException('Militar não encontrado');

    // A data é calculada na MESMA unidade em que a tela conta: dias da escala.
    // Antes era diferença de calendário, e aí a tela mostrava outro número —
    // era por isso que a correção à mão "não atualizava".
    const excecoes = await this.dias.mapaDeExcecoes(addDays(dto.data, -400), dto.data);
    const novaData = dataComFolgaDeEscala(dto.dias, dto.data, dto.tipoEscala, excecoes);
    const campo = (
      {
        PRETA: 'dataZeroPreta',
        VERMELHA: 'dataZeroVermelha',
        CORRIDA: 'dataZeroCorrida',
      } as const
    )[dto.tipoEscala];
    await this.militares.update(militar.id, { [campo]: novaData });

    // Serviço lançado depois manda na folga, porque ela é a data mais recente.
    //
    // Só conta serviço **até o dia que está sendo corrigido**: serviço futuro
    // não afeta a folga daquele dia, e citá-lo no aviso só confundia — o
    // brigada via uma data de dezembro ao corrigir novembro.
    // Procura por QUEM GASTA a folga, não por quem aparece: numa troca o dono
    // é o titular, e numa rendição pode ser quem rendeu ou os dois. Olhar só
    // `militarId` deixava passar justamente esses casos, e aí a correção era
    // vencida por um serviço que o aviso não citava.
    const candidatos = await this.escalacoes.find({
      where: [
        {
          militarId: militar.id,
          tipoEscala: dto.tipoEscala,
          zeraFolga: true,
          data: Between(addDays(novaData, 1), dto.data),
        },
        {
          militarFolgaId: militar.id,
          tipoEscala: dto.tipoEscala,
          zeraFolga: true,
          data: Between(addDays(novaData, 1), dto.data),
        },
        {
          militarRendicaoId: militar.id,
          tipoEscala: dto.tipoEscala,
          zeraFolga: true,
          data: Between(addDays(novaData, 1), dto.data),
        },
      ],
      order: { data: 'DESC' },
    });
    const doMilitar = candidatos
      .filter((e) => donosDaFolga(e).includes(militar.id))
      // Serviço anterior ao marco de recontagem já não manda na folga dele, e
      // portanto também não é obstáculo para a correção à mão.
      .filter((e) => !militar.folgaDesde || e.data >= militar.folgaDesde);

    /** A linha é só dele? Com troca ou rendição, há outro militar nela. */
    const soDele = (e: Escalacao) =>
      e.militarId === militar.id && !e.militarRendicaoId &&
      (!e.militarFolgaId || e.militarFolgaId === militar.id);

    let apagados = 0;
    let restantes = doMilitar;
    if (dto.limparNoCaminho) {
      for (const e of doMilitar.filter(soDele)) {
        await this.escalacoes.delete(e.id);
        apagados++;
      }
      restantes = doMilitar.filter((e) => !soDele(e));
    }

    const maisRecente = restantes[0] ?? null;
    const nomesDeFuncao = new Map(
      (await this.funcoes.find({ select: { id: true, nome: true } })).map((f) => [f.id, f.nome]),
    );

    let aviso: string | null = null;
    // O número que a tela vai mostrar de fato. Devolver isto é o que deixa a
    // tela dizer "pediu 9, vai mostrar 5" em vez de fingir que gravou.
    const aplicado = maisRecente
      ? diasDeFolgaNaEscala(maisRecente.data, dto.data, dto.tipoEscala, excecoes)
      : dto.dias;
    if (maisRecente) {
      aviso =
        `Gravado, mas ${militar.nomeGuerra} tirou serviço em ${maisRecente.data} ` +
        `(${nomesDeFuncao.get(maisRecente.funcaoId) ?? 'serviço'}), que é mais recente que a ` +
        `data calculada — a tela vai mostrar ${aplicado} dia(s), não ${dto.dias}.` +
        (soDele(maisRecente)
          ? ' Para chegar ao número pedido, apague esse serviço.'
          : ' Esse lançamento tem troca ou rendição, então envolve outro militar: resolva na Escala do dia.');
    }
    return {
      ok: true,
      dataZero: novaData,
      militarId: militar.id,
      nomeGuerra: militar.nomeGuerra,
      pedido: dto.dias,
      aplicado,
      apagados,
      conflito: maisRecente
        ? {
            data: maisRecente.data,
            funcaoId: maisRecente.funcaoId,
            funcao: nomesDeFuncao.get(maisRecente.funcaoId) ?? '',
            /** Linha com troca ou rendição: não é só dele, e o atalho não vale. */
            compartilhado: !soDele(maisRecente),
          }
        : null,
      aviso,
    };
  }

  /** Mesma regra de recorte da Escala do dia. */
  /**
   * Delega à regra única de escopo.
   *
   * Esta tela edita pelo par militar × dia, então quem manda é a companhia **do
   * militar**. Já teve duas versões erradas: uma que só conferia a função
   * quando o usuário tinha alguma marcada, e outra que resolvia a vaga que o
   * militar ocuparia — e caía na vaga sem dono quando ele não era de companhia
   * dona de vaga, liberando militar de qualquer companhia. Ver
   * `common/escopo.ts`.
   */
  private podeEditar(usuario: UsuarioAtual, funcaoId: number, militar: Militar): boolean {
    return podeEditarMilitar(usuario, funcaoId, militar);
  }
}
