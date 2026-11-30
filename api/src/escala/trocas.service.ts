import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  DataSource,
  In,
  IsNull,
  LessThanOrEqual,
  MoreThanOrEqual,
  Not,
  Repository,
} from 'typeorm';
import { UsuarioAtual } from '../auth/usuario-atual';
import { addDays, hojeYmd, isYmd } from '../common/date-utils';
import { podeEditarMilitar, podeEditarVaga } from '../common/escopo';
import { ConfigService } from '../crud/configuracao';
import {
  Dispensa,
  Escalacao,
  FuncaoVaga,
  Militar,
  StatusTroca,
  TipoTroca,
  TrocaServico,
} from '../entities';

export interface PedirTrocaDto {
  /** Serviço de quem propõe — o titular, que mantém a folga. */
  escalacaoAId: number;
  /** Troca direta: o serviço do outro militar, noutro dia. */
  escalacaoBId?: number | null;
  /** Troca simples: quem assume o serviço de A. */
  militarEntraId?: number | null;
  /** Motivo do pedido; o gerente pode lançar sem. */
  justificativa?: string;
}

@Injectable()
export class TrocasService {
  constructor(
    @InjectRepository(TrocaServico) private readonly repo: Repository<TrocaServico>,
    @InjectRepository(Escalacao) private readonly escalacoes: Repository<Escalacao>,
    @InjectRepository(Militar) private readonly militares: Repository<Militar>,
    @InjectRepository(Dispensa) private readonly dispensas: Repository<Dispensa>,
    @InjectRepository(FuncaoVaga) private readonly vagas: Repository<FuncaoVaga>,
    private readonly config: ConfigService,
    private readonly ds: DataSource,
  ) {}

  /**
   * Mesma regra da edição do dia e da planilha do mês, do mesmo lugar: função
   * liberada e companhia sob sua responsabilidade. Ter uma segunda cópia desta
   * regra já abriu um furo uma vez — ver `common/escopo.ts`.
   */
  private podeMexer(usuario: UsuarioAtual, e: Escalacao): boolean {
    return podeEditarVaga(usuario, e.funcaoId, e.companhia ?? '');
  }

  /**
   * O militar é da companhia dele, naquela função?
   *
   * Quem responde por um militar é quem tem a função liberada e responde pela
   * companhia **dele** — não pela da vaga. As duas coisas divergem quando a
   * vaga é "a cargo" de uma companhia e o militar é de outra, e confundir isso
   * já abriu um furo na visualização geral.
   */
  private militarEhMeu(
    usuario: UsuarioAtual,
    funcaoId: number,
    militar: { companhia?: string | null; posto?: { soGerenteEdita?: boolean } | null } | null,
  ): boolean {
    return podeEditarMilitar(usuario, funcaoId, militar ?? {});
  }

  /** O lado é dele? A **vaga** é dele e o **militar** dela também. */
  private async ladoEhMeu(
    usuario: UsuarioAtual,
    vaga: Escalacao,
    militarId: number | null,
  ): Promise<boolean> {
    if (usuario.papel === 'ADMIN') return true;
    if (!this.podeMexer(usuario, vaga)) return false;
    if (militarId === null) return true;
    const militar = await this.militares.findOne({
      where: { id: militarId },
      relations: { posto: true },
    });
    return this.militarEhMeu(usuario, vaga.funcaoId, militar);
  }

  /**
   * O outro lado do pedido é dele?
   *
   * Na troca **direta** o outro lado é um serviço: vaga e militar do dia B. Na
   * **simples** é só o militar que assume — a vaga é a mesma, então exigir a
   * vaga aqui trancaria o sargenteante do militar que entra fora do pedido que
   * é justamente dele para aceitar.
   */
  private async meuOutroLado(
    usuario: UsuarioAtual,
    tipo: TipoTroca,
    a: Escalacao,
    b: Escalacao | null,
    militarEntraId: number | null,
  ): Promise<boolean> {
    if (usuario.papel === 'ADMIN') return true;
    if (tipo === 'DIRETA') return this.ladoEhMeu(usuario, b!, b!.militarId);
    const entra = await this.militares.findOne({
      where: { id: militarEntraId! },
      relations: { posto: true },
    });
    return this.militarEhMeu(usuario, a.funcaoId, entra);
  }

  private async carregar(id: number): Promise<Escalacao> {
    const e = await this.escalacoes.findOne({
      where: { id },
      relations: { militar: { posto: true }, funcao: true },
    });
    if (!e) throw new NotFoundException('Serviço não encontrado na escala');
    return e;
  }

  private rotulo(e: Escalacao): string {
    const posto = e.militar?.posto?.abreviacao ?? '';
    return `${posto} ${e.militar?.nomeGuerra ?? '—'} (${e.funcao?.nome ?? ''} em ${e.data})`.trim();
  }

  /**
   * Confere o pedido e devolve o que não fecha.
   *
   * Não barra: o brigada pode ter razão para aceitar de todo jeito — falta de
   * efetivo, decisão do comando. Mas ele decide sabendo, e é isso que a lista
   * de avisos existe para dar. A conferência roda ao propor e ao aceitar,
   * porque entre as duas coisas a escala pode ter mudado.
   */
  private async conferir(
    tipo: TipoTroca,
    a: Escalacao,
    b: Escalacao | null,
    militarEntraId: number | null,
  ): Promise<string[]> {
    const avisos: string[] = [];
    const intervaloMinimo = await this.config.numero('intervaloMinimo', 2);

    /** Quem vai passar a tirar serviço em qual dia. */
    const movimentos: { militarId: number; data: string; funcaoId: number; vaga: Escalacao }[] =
      tipo === 'SIMPLES'
        ? [{ militarId: militarEntraId!, data: a.data, funcaoId: a.funcaoId, vaga: a }]
        : [
            { militarId: b!.militarId!, data: a.data, funcaoId: a.funcaoId, vaga: a },
            { militarId: a.militarId!, data: b!.data, funcaoId: b!.funcaoId, vaga: b! },
          ];

    for (const mov of movimentos) {
      const militar = await this.militares.findOne({
        where: { id: mov.militarId },
        relations: { posto: true, funcoesBloqueadas: true },
      });
      if (!militar) {
        avisos.push('Um dos militares do pedido não existe mais no efetivo.');
        continue;
      }
      const quem = `${militar.posto?.abreviacao ?? ''} ${militar.nomeGuerra}`.trim();

      if (!militar.ativo) avisos.push(`${quem} está inativo no efetivo.`);
      if (militar.dataSaida && mov.data >= militar.dataSaida) {
        avisos.push(`${quem} sai da OM em ${militar.dataSaida}.`);
      }

      // Já de serviço naquele dia, fora dos serviços que a troca move.
      const idsDaTroca = [a.id, ...(b ? [b.id] : [])];
      const jaNoDia = await this.escalacoes.findOne({
        where: { data: mov.data, militarId: mov.militarId, id: Not(In(idsDaTroca)) },
        relations: { funcao: true },
      });
      if (jaNoDia) {
        avisos.push(`${quem} já está em "${jaNoDia.funcao?.nome}" em ${mov.data}.`);
      }

      // Fora da escala naquele dia.
      const dispensa = await this.dispensas.findOne({
        where: {
          militarId: mov.militarId,
          dataInicio: LessThanOrEqual(mov.data),
          dataFim: MoreThanOrEqual(mov.data),
        },
      });
      if (dispensa) {
        avisos.push(
          `${quem} está fora da escala em ${mov.data}` +
            (dispensa.motivo ? ` (${dispensa.motivo})` : '') +
            '.',
        );
      }

      // O posto da vaga: a vaga pode aceitar vários, mas não qualquer um.
      const vagas = await this.vagas.find({
        where: { funcaoId: mov.funcaoId },
        relations: { postos: true },
      });
      const postosDaFuncao = new Set(
        vagas.flatMap((v) => (v.postos ?? []).map((pp) => pp.id)),
      );
      if (postosDaFuncao.size && !postosDaFuncao.has(militar.postoId)) {
        avisos.push(
          `${quem} não é de um posto previsto para "${mov.vaga.funcao?.nome}".`,
        );
      }
      if ((militar.funcoesBloqueadas ?? []).some((f) => f.id === mov.funcaoId)) {
        avisos.push(`${quem} está marcado para não concorrer a "${mov.vaga.funcao?.nome}".`);
      }

      // Intervalo: o serviço mais perto, antes ou depois, fora da própria troca.
      const vizinhos = await this.escalacoes.find({
        where: {
          militarId: mov.militarId,
          data: Between(addDays(mov.data, -intervaloMinimo), addDays(mov.data, intervaloMinimo)),
          id: Not(In(idsDaTroca)),
        },
        order: { data: 'ASC' },
      });
      const perto = vizinhos.find((v) => v.data !== mov.data);
      if (perto) {
        avisos.push(
          `${quem} tem serviço em ${perto.data}, a menos de ${intervaloMinimo + 1} dia(s) de ${mov.data}.`,
        );
      }
    }

    return [...new Set(avisos)];
  }

  /**
   * Abre o pedido de troca, simples ou direta.
   *
   * Quem propõe responde por um lado. Se também responde pelo outro, a troca é
   * aplicada na hora. Senão, o responsável pelo outro lado aceita e o pedido
   * **sobe para o gerente com os dois aceites** — é ele que confirma a
   * alteração na escala. Função que o operador não edita vai direto ao gerente.
   */
  async pedir(usuario: UsuarioAtual, dto: PedirTrocaDto) {
    const tipo: TipoTroca = dto.militarEntraId ? 'SIMPLES' : 'DIRETA';
    const a = await this.carregar(dto.escalacaoAId);
    if (!a.militarId) {
      throw new BadRequestException('Só dá para trocar serviço que tem militar escalado');
    }
    const hoje = hojeYmd();
    // Dia que já passou é histórico de folga: mexer nele muda a conta de quem
    // já tirou o serviço. O brigada pode liberar isso em Parâmetros para
    // acertar o começo de uso — e é ele que fecha de novo depois.
    const retroativa = await this.config.ligado('trocaRetroativa', false);
    const passou = (data: string) =>
      !retroativa && data < hoje
        ? new BadRequestException(
            `O serviço de ${data} já passou. Para acertar a escala de dias passados, ligue ` +
              '"Permitir troca em dia que já passou" em Parâmetros — e desligue quando acabar.',
          )
        : null;
    const erroA = passou(a.data);
    if (erroA) throw erroA;

    let b: Escalacao | null = null;
    let militarEntraId: number | null = null;

    if (tipo === 'DIRETA') {
      if (!dto.escalacaoBId) {
        throw new BadRequestException('Na troca direta, escolha o serviço do outro militar');
      }
      if (dto.escalacaoAId === dto.escalacaoBId) {
        throw new BadRequestException('Escolha dois serviços diferentes');
      }
      b = await this.carregar(dto.escalacaoBId);
      if (!b.militarId) {
        throw new BadRequestException('Só dá para trocar serviços que têm militar escalado');
      }
      if (a.militarId === b.militarId) {
        throw new BadRequestException('Os dois serviços são do mesmo militar');
      }
      const erroB = passou(b.data);
      if (erroB) throw erroB;
    } else {
      militarEntraId = dto.militarEntraId!;
      if (militarEntraId === a.militarId) {
        throw new BadRequestException('O militar que assume é o mesmo que já está escalado');
      }
      const entra = await this.militares.findOne({ where: { id: militarEntraId } });
      if (!entra) throw new NotFoundException('Militar que assume não encontrado');
    }

    // O motivo é do **pedido**: quem vai decidir precisa dele. O gerente não
    // pede — ele lança —, então para ele o campo é opcional, e o registro
    // guarda de onde a troca veio.
    const justificativa =
      (dto.justificativa ?? '').trim() ||
      (usuario.papel === 'ADMIN' ? 'Troca lançada pelo gerente da escala' : '');
    if (!justificativa || justificativa.length < 3) {
      throw new BadRequestException('Escreva o motivo do pedido de troca.');
    }

    // **Pedir é sempre permitido**; o que depende de escopo é aplicar.
    //
    // Era 403 quando nenhum lado era dele, e isso tratava um pedido como se
    // fosse uma alteração: o sargenteante não conseguia nem pedir troca de
    // serviço de outra companhia. Pedido não muda escala nenhuma — ele espera
    // aceite. Quem decide se entra na escala agora é só o `responder`.
    const meuLadoA = await this.ladoEhMeu(usuario, a, a.militarId);
    const donoDoOutroLado = await this.meuOutroLado(usuario, tipo, a, b, militarEntraId);

    const pendentes: StatusTroca[] = ['PENDENTE', 'AGUARDANDO_GERENTE'];
    const ids = [a.id, ...(b ? [b.id] : [])];
    const pendente = await this.repo.findOne({
      where: [
        { escalacaoAId: In(ids), status: In(pendentes) },
        { escalacaoBId: In(ids), status: In(pendentes) },
      ],
    });
    if (pendente) {
      throw new BadRequestException('Já existe um pedido de troca em andamento para um destes serviços');
    }

    const avisos = await this.conferir(tipo, a, b, militarEntraId);
    const resumo =
      tipo === 'SIMPLES'
        ? `${this.rotulo(a)} → assume ${await this.nomeDoMilitar(militarEntraId!)}`
        : `${this.rotulo(a)} ⇄ ${this.rotulo(b!)}`;

    const troca = await this.repo.save(
      this.repo.create({
        tipo,
        escalacaoAId: a.id,
        escalacaoBId: b?.id ?? null,
        militarEntraId,
        // Na troca a folga fica sempre com o titular: é a regra dos dois tipos.
        manterFolga: true,
        justificativa,
        solicitanteId: usuario.id,
        status: 'PENDENTE',
        resumo,
      }),
    );

    // Dono dos **dois** lados aplica na hora, seja o gerente ou o sargenteante.
    //
    // Dentro da companhia dele, nas vagas dele, a troca é trabalho dele: não há
    // o que pedir a ninguém. Fazer esse caso esperar o gerente era burocracia
    // sem dono — o que precisa de aceite é o que atravessa companhia, e isso
    // vira pedido logo abaixo.
    if (meuLadoA && donoDoOutroLado) {
      try {
        const aplicada = await this.responder(
          troca.id,
          usuario,
          true,
          usuario.papel === 'ADMIN'
            ? 'Aplicada pelo gerente'
            : 'Aplicada por quem responde pelos dois lados',
        );
        return { ...aplicada, avisos };
      } catch (e) {
        // Recusa na aplicação (dois serviços no mesmo dia, por exemplo): o
        // pedido não fica pendurado como pendente. Ele nasceu para valer
        // agora, e o erro já diz ao sargenteante o que desfazer primeiro.
        await this.repo.delete(troca.id);
        throw e;
      }
    }

    const completa = await this.repo.findOne({
      where: { id: troca.id },
      relations: {
        escalacaoA: { militar: { posto: true }, funcao: true },
        escalacaoB: { militar: { posto: true }, funcao: true },
        militarEntra: { posto: true },
        solicitante: true,
      },
    });
    return { ...completa, avisos };
  }

  private async nomeDoMilitar(id: number): Promise<string> {
    const m = await this.militares.findOne({ where: { id }, relations: { posto: true } });
    return `${m?.posto?.abreviacao ?? ''} ${m?.nomeGuerra ?? '—'}`.trim();
  }

  /** O brigada vê tudo; o sargenteante vê o que toca a responsabilidade dele. */
  /**
   * Trocas que estão valendo na escala, venham de onde vierem.
   *
   * A lista de pedidos acima só mostra o que passou pelo fluxo de solicitação.
   * Uma troca lançada direto na edição do dia não cria pedido nenhum — e era o
   * caso de não aparecer em lugar algum para o brigada conferir. Aqui sai tudo
   * o que tem titular de folga diferente de quem aparece na tabela.
   */
  async emVigor(usuario: UsuarioAtual, de?: string, ate?: string) {
    const inicio = de && isYmd(de) ? de : hojeYmd();
    const fim = ate && isYmd(ate) ? ate : addDays(inicio, 60);
    const linhas = await this.escalacoes.find({
      where: { data: Between(inicio, fim), militarFolgaId: Not(IsNull()) },
      relations: { militar: { posto: true }, militarTitular: { posto: true }, funcao: true },
      order: { data: 'ASC' },
    });
    const visiveis =
      usuario.papel === 'ADMIN' ? linhas : linhas.filter((e) => this.podeMexer(usuario, e));
    return visiveis.map((e) => ({
      escalacaoId: e.id,
      data: e.data,
      funcao: e.funcao?.nome ?? '',
      companhia: e.companhia ?? '',
      /** Quem aparece na tabela e de fato tira o serviço. */
      quemTira: `${e.militar?.posto?.abreviacao ?? ''} ${e.militar?.nomeGuerra ?? ''}`.trim(),
      quemTiraId: e.militarId,
      /** De quem é a folga — o titular do serviço. */
      titular: `${e.militarTitular?.posto?.abreviacao ?? ''} ${e.militarTitular?.nomeGuerra ?? ''}`.trim(),
      titularId: e.militarFolgaId,
      origem: e.origem,
      podeEditar: usuario.papel === 'ADMIN' || this.podeMexer(usuario, e),
    }));
  }

  /**
   * Desfaz uma troca sem mexer em quem está escalado: a folga volta para quem
   * aparece na tabela. É o caminho para corrigir uma troca lançada por engano.
   */
  async desfazer(id: number, usuario: UsuarioAtual) {
    const e = await this.escalacoes.findOne({
      where: { id },
      relations: { militar: true, funcao: true },
    });
    if (!e) throw new NotFoundException('Escalação não encontrada');
    // Vaga **e** militar: desfazer a troca muda de quem é a folga, e isso é
    // alteração sobre os militares envolvidos, não só sobre a vaga.
    if (!(await this.ladoEhMeu(usuario, e, e.militarId))) {
      throw new ForbiddenException(
        'Este serviço não está entre os que você pode editar: confira a função, a companhia e ' +
          'a graduação — de cabo para cima, quem altera é o gerente da escala.',
      );
    }
    if (
      e.militarFolgaId &&
      !(await this.ladoEhMeu(usuario, e, e.militarFolgaId))
    ) {
      throw new ForbiddenException(
        'O titular da folga deste serviço não está entre os militares que você pode alterar. ' +
          'Peça pela aba de solicitações.',
      );
    }
    if (!e.militarFolgaId) throw new BadRequestException('Este serviço não tem troca registrada.');
    await this.escalacoes.update(id, { militarFolgaId: null });
    return { ok: true };
  }

  async listar(usuario: UsuarioAtual) {
    const todas = await this.repo.find({
      relations: {
        escalacaoA: { militar: { posto: true }, funcao: true },
        escalacaoB: { militar: { posto: true }, funcao: true },
        militarEntra: { posto: true },
        solicitante: true,
        respondidoPor: true,
      },
      order: { status: 'ASC', criadoEm: 'DESC' },
      take: 200,
    });
    if (usuario.papel === 'ADMIN') return todas.map((t) => this.comContexto(t, usuario));
    return todas
      .filter(
        (t) =>
          t.solicitanteId === usuario.id ||
          (t.escalacaoA && this.podeMexer(usuario, t.escalacaoA)) ||
          (t.escalacaoB && this.podeMexer(usuario, t.escalacaoB)) ||
          this.respondePorAlgumLado(t, usuario),
      )
      .map((t) => this.comContexto(t, usuario));
  }

  /**
   * Mesma pergunta do `ladoEhMeu`/`meuOutroLado`, mas com o que a listagem já
   * carregou — sem ida ao banco por linha. As duas têm de andar juntas: a tela
   * diz "é sua vez" e o aceite precisa aceitar.
   *
   * Responde por **algum** lado, porque o pedido pode ter sido aberto por quem
   * não tem lado nenhum nele (aba de solicitações).
   */
  private respondePorAlgumLado(t: TrocaServico, usuario: UsuarioAtual): boolean {
    if (usuario.papel === 'ADMIN') return true;
    const lado = (e: Escalacao | null | undefined) =>
      !!e &&
      this.podeMexer(usuario, e) &&
      this.militarEhMeu(usuario, e.funcaoId, e.militar ?? null);
    if (lado(t.escalacaoA)) return true;
    if (t.tipo === 'DIRETA') return lado(t.escalacaoB);
    const a = t.escalacaoA;
    return !!a && this.militarEhMeu(usuario, a.funcaoId, t.militarEntra ?? null);
  }

  /**
   * Marca, para a tela, de quem é a vez.
   *
   * `PENDENTE` espera o responsável pelo outro lado; `AGUARDANDO_GERENTE`
   * espera o brigada, já com os dois aceites. Sem isto, cada um abria a lista e
   * não sabia se o pedido estava com ele.
   */
  private comContexto(t: TrocaServico, usuario: UsuarioAtual) {
    const ehDoOutroLado =
      t.status === 'PENDENTE' &&
      t.solicitanteId !== usuario.id &&
      this.respondePorAlgumLado(t, usuario);
    const ehDoGerente = t.status === 'AGUARDANDO_GERENTE' && usuario.papel === 'ADMIN';
    return { ...t, aguardandoVoce: ehDoOutroLado || ehDoGerente };
  }

  /**
   * Responde um pedido.
   *
   * O caminho tem dois degraus, e este método cobre os dois. No primeiro, o
   * responsável pelo outro lado aceita e o pedido **sobe para o gerente com os
   * dois aceites**. No segundo, o gerente confirma e a escala muda. Recusar em
   * qualquer degrau encerra o pedido.
   */
  async responder(id: number, usuario: UsuarioAtual, aceitar: boolean, resposta?: string) {
    const troca = await this.repo.findOne({ where: { id } });
    if (!troca) throw new NotFoundException('Pedido de troca não encontrado');
    if (troca.status !== 'PENDENTE' && troca.status !== 'AGUARDANDO_GERENTE') {
      throw new BadRequestException(`Este pedido já está como ${troca.status.toLowerCase()}`);
    }

    const a = await this.carregar(troca.escalacaoAId);
    const b = troca.escalacaoBId ? await this.carregar(troca.escalacaoBId) : null;
    const souOGerente = usuario.papel === 'ADMIN';
    const meuLadoA = await this.ladoEhMeu(usuario, a, a.militarId);
    const donoDoOutroLado = await this.meuOutroLado(usuario, troca.tipo, a, b, troca.militarEntraId);
    // Quem responde pelos **dois** lados aplica sozinho: é escala dele dos dois
    // lados, não há terceiro a consultar. O aceite em dois degraus existe para
    // a troca que atravessa companhia.
    const respondoPorTudo = souOGerente || (meuLadoA && donoDoOutroLado);

    if (troca.status === 'AGUARDANDO_GERENTE' && !souOGerente) {
      throw new ForbiddenException(
        'Este pedido já tem os dois aceites e está esperando a confirmação do gerente da escala.',
      );
    }
    // Quem responde pelos dois lados já passou por aqui vindo do próprio
    // `pedir` — para ele não há aceite a esperar, e as duas guardas abaixo não
    // valem.
    if (troca.status === 'PENDENTE' && !respondoPorTudo) {
      // Aceita quem responde por **algum** lado — nem sempre quem pede responde
      // por um deles: pedido aberto pela aba de solicitações pode não ter lado
      // nenhum de quem pediu, e aí o aceite vem de quem tem os militares.
      if (!(meuLadoA || donoDoOutroLado)) {
        throw new ForbiddenException('Só quem responde por um dos lados da troca pode aceitá-la');
      }
      if (usuario.id === troca.solicitanteId) {
        throw new ForbiddenException(
          'Quem abre o pedido não dá o aceite dele: espere o responsável pelo outro lado.',
        );
      }
    }

    troca.resposta = resposta ?? troca.resposta;

    if (!aceitar) {
      troca.status = 'RECUSADA';
      troca.respondidoPorId = usuario.id;
      troca.respondidoEm = new Date();
      await this.repo.save(troca);
      return this.devolver(id);
    }

    // Primeiro degrau: o outro lado aceitou, o gerente ainda não.
    if (!respondoPorTudo) {
      troca.status = 'AGUARDANDO_GERENTE';
      troca.aceiteOutroPorId = usuario.id;
      troca.aceiteOutroEm = new Date();
      await this.repo.save(troca);
      return this.devolver(id);
    }

    // Segundo degrau: quem responde por tudo confirma e a escala muda. A
    // conferência roda de novo, porque entre o pedido e o aceite a escala pode
    // ter mudado.
    const avisos = await this.conferir(troca.tipo, a, b, troca.militarEntraId);
    if (troca.tipo === 'SIMPLES') await this.aplicarSimples(a, troca.militarEntraId!);
    else await this.aplicar(a, b!, troca.manterFolga);
    troca.status = 'ACEITA';
    troca.respondidoPorId = usuario.id;
    troca.respondidoEm = new Date();
    await this.repo.save(troca);
    return { ...(await this.devolver(id)), avisos };
  }

  private devolver(id: number) {
    return this.repo.findOne({
      where: { id },
      relations: {
        escalacaoA: { militar: { posto: true }, funcao: true },
        escalacaoB: { militar: { posto: true }, funcao: true },
        militarEntra: { posto: true },
        solicitante: true,
        respondidoPor: true,
        aceiteOutroPor: true,
      },
    });
  }

  /**
   * Troca simples: outro militar assume o serviço, e a folga fica com o
   * titular. É o mesmo mecanismo que a escala já usava para troca — o titular
   * vai para `militarFolgaId` e quem assume aparece na tabela.
   */
  private async aplicarSimples(a: Escalacao, militarEntraId: number) {
    const titular = a.militarFolgaId ?? a.militarId!;
    const choque = await this.escalacoes.findOne({
      where: { militarId: militarEntraId, data: a.data, id: Not(a.id) },
      relations: { funcao: true },
    });
    if (choque) {
      throw new BadRequestException(
        `Quem assume já está em "${choque.funcao?.nome}" em ${a.data}. Desfaça o outro lançamento antes.`,
      );
    }
    await this.escalacoes.update(a.id, {
      militarId: militarEntraId,
      militarFolgaId: titular,
      origem: 'MANUAL',
      travado: true,
    });
  }

  /** Executa a troca na escala. */
  private async aplicar(a: Escalacao, b: Escalacao, manterFolga: boolean) {
    const militarA = a.militarId!;
    const militarB = b.militarId!;

    // Ninguém pode acabar com dois serviços no mesmo dia por causa da troca.
    const conflito = async (militarId: number, data: string, ignorar: number[]) =>
      this.escalacoes.findOne({ where: { militarId, data, id: Not(In(ignorar)) } });
    const choqueA = await conflito(militarB, a.data, [a.id, b.id]);
    const choqueB = await conflito(militarA, b.data, [a.id, b.id]);
    if (choqueA || choqueB) {
      throw new BadRequestException(
        'A troca deixaria um dos militares com dois serviços no mesmo dia. Desfaça o outro lançamento antes.',
      );
    }

    await this.ds.transaction(async (m) => {
      // Passo intermediário com o lado A vago: evita esbarrar na regra de um
      // serviço por militar por dia quando os dois são no mesmo dia.
      await m.update(Escalacao, a.id, { militarId: null });
      await m.update(Escalacao, b.id, {
        militarId: militarA,
        militarFolgaId: manterFolga ? militarB : null,
        origem: 'MANUAL',
        travado: true,
      });
      await m.update(Escalacao, a.id, {
        militarId: militarB,
        militarFolgaId: manterFolga ? militarA : null,
        origem: 'MANUAL',
        travado: true,
      });
    });
  }

  async cancelar(id: number, usuario: UsuarioAtual) {
    const troca = await this.repo.findOne({ where: { id } });
    if (!troca) throw new NotFoundException('Pedido de troca não encontrado');
    if (troca.status !== 'PENDENTE') {
      throw new BadRequestException('Só é possível cancelar um pedido pendente');
    }
    if (usuario.papel !== 'ADMIN' && troca.solicitanteId !== usuario.id) {
      throw new ForbiddenException('Só quem abriu o pedido pode cancelá-lo');
    }
    troca.status = 'CANCELADA';
    troca.respondidoPorId = usuario.id;
    troca.respondidoEm = new Date();
    await this.repo.save(troca);
    return { ok: true };
  }
}
