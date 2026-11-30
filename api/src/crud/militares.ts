import {
  BadRequestException,
  ForbiddenException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { JwtAuthGuard, PapeisGuard, PermissoesGuard } from '../auth/guards';
import {
  Papeis,
  Permite,
  Usuario as UsuarioAtualDecorator,
  UsuarioAtual,
} from '../auth/usuario-atual';
import { addDays, diffDays, hojeYmd } from '../common/date-utils';
import { SISTEMAS_FUNCAO, SistemaFuncao, TIPOS_ESCALA, TipoEscala } from '../common/enums';
import { MilitarDoEscopo, podeGerenciarMilitar } from '../common/escopo';
import { Dispensa, Escalacao, Funcao, Militar, Posto } from '../entities';
import { CompanhiasService } from './companhias';
import { DiasService } from './dias';
import {
  dataComFolgaDeEscala,
  diasDeFolgaNaEscala,
  donosDaFolga,
  tipoDoDia,
} from '../escala/planejador';
import { lerCsv, lerData, mapearColunas, normalizar } from './csv';
import {
  EscalaDoMilitarDto,
  FolgasLoteDto,
  ImportarCsvDto,
  MilitarDto,
  OrdemMilitaresDto,
  PromocaoDto,
  RetornoMilitarDto,
  SaidaMilitarDto,
} from './dto';

export interface LinhaImportada {
  linha: number;
  posto: string;
  nomeGuerra: string;
  companhia: string;
  situacao: 'NOVO' | 'ATUALIZA' | 'ERRO';
  erro?: string;
  /** Datas de início de contagem lidas das colunas opcionais. */
  dataZeroPreta?: string | null;
  dataZeroVermelha?: string | null;
  dataZeroCorrida?: string | null;
}

@Injectable()
export class MilitaresService {
  constructor(
    @InjectRepository(Militar) private readonly repo: Repository<Militar>,
    @InjectRepository(Posto) private readonly postos: Repository<Posto>,
    @InjectRepository(Funcao) private readonly funcoes: Repository<Funcao>,
    @InjectRepository(Escalacao) private readonly escalacoes: Repository<Escalacao>,
    private readonly companhias: CompanhiasService,
    private readonly dias: DiasService,
    private readonly ds: DataSource,
  ) {}

  listar(postoId?: number) {
    return this.repo.find({
      where: postoId ? { postoId } : {},
      relations: { posto: true, funcoesBloqueadas: true },
      order: { posto: { ordem: 'ASC' }, ordemAntiguidade: 'ASC', id: 'ASC' },
    });
  }

  /**
   * Efetivo com a folga corrente de cada escala (requisito 22): a folga é a
   * distância até a última data em que o militar zerou aquela escala, venha ela
   * da semente cadastrada ou de um serviço prestado.
   */
  async listarComFolga(referencia = hojeYmd()) {
    const militares = await this.listar();
    const servicos = await this.escalacoes.find({
      where: { zeraFolga: true },
      select: {
        militarId: true,
        militarFolgaId: true,
        militarRendicaoId: true,
        folgaRendicao: true,
        data: true,
        tipoEscala: true,
      },
    });

    // Calendário desde a data mais antiga que ainda manda em alguma folga: a
    // contagem é em dias da escala, então precisa saber que dia era cada um.
    const candidatas = [
      ...servicos.map((s) => s.data),
      ...militares.flatMap((m) => [m.dataZeroPreta, m.dataZeroVermelha, m.dataZeroCorrida]),
      referencia,
    ].filter((d): d is string => !!d);
    const excecoes = await this.dias.mapaDeExcecoes(candidatas.sort()[0], referencia);

    const marco = new Map(militares.map((m) => [m.id, m.folgaDesde ?? null]));
    const ultimo = new Map<string, string>();
    for (const s of servicos) {
      if (s.data > referencia) continue; // serviço futuro ainda não zerou nada
      // Pode haver mais de um dono: troca e rendição. A regra está num lugar só.
      for (const dono of donosDaFolga(s)) {
        // Serviço anterior ao marco de recontagem não conta mais para ele.
        const desde = marco.get(dono) ?? null;
        if (desde && s.data < desde) continue;
        const k = `${dono}:${s.tipoEscala}`;
        const atual = ultimo.get(k);
        if (!atual || s.data > atual) ultimo.set(k, s.data);
      }
    }

    return militares.map((m) => {
      const sementes: Record<TipoEscala, string | null> = {
        PRETA: m.dataZeroPreta,
        VERMELHA: m.dataZeroVermelha,
        CORRIDA: m.dataZeroCorrida,
      };
      const folgas = {} as Record<TipoEscala, { ultimoZero: string | null; dias: number | null }>;
      for (const tipo of TIPOS_ESCALA) {
        const porServico = ultimo.get(`${m.id}:${tipo}`) ?? null;
        const semente = sementes[tipo];
        const zero =
          porServico && semente ? (porServico > semente ? porServico : semente) : porServico ?? semente;
        folgas[tipo] = {
          ultimoZero: zero,
          // Em dias da escala, como a tropa conta: sábado não acumula preta.
          dias: zero ? diasDeFolgaNaEscala(zero, referencia, tipo, excecoes) : null,
        };
      }
      return { ...m, folgas };
    });
  }

  /**
   * O militar está entre os que esta pessoa pode alterar?
   *
   * Vale para o cadastro também, não só para a escala: trocar a companhia, a
   * semente de folga ou as funções bloqueadas de um militar mexe na escala
   * dele tanto quanto escalá-lo. A regra é a de `common/escopo.ts`.
   */
  private exigirEscopo(usuario: UsuarioAtual, militar: MilitarDoEscopo) {
    if (podeGerenciarMilitar(usuario, militar)) return;
    throw new ForbiddenException(
      `${militar.posto?.abreviacao ?? ''} ${militar.nomeGuerra} não está entre os militares ` +
        'que você pode alterar: confira a companhia e a graduação dele — de cabo para cima, ' +
        'quem altera é o gerente da escala. Use a aba de solicitações.',
    );
  }

  private async resolverBloqueios(ids?: number[]): Promise<Funcao[]> {
    if (!ids?.length) return [];
    const achadas = await this.funcoes.find({ where: { id: In(ids) } });
    if (achadas.length !== ids.length) {
      throw new BadRequestException('Uma das funções informadas não existe');
    }
    return achadas;
  }


  /**
   * Lista enxuta para o sargenteante: os militares das companhias dele.
   *
   * O brigada vê todos. O operador vê só as companhias por que responde — é a
   * mesma regra que já vale para editar vaga, aplicada ao efetivo: ele
   * gerencia a sua companhia, não o batalhão.
   */
  async paraEscala(usuario: UsuarioAtual) {
    const militares = await this.repo.find({
      where: { ativo: true },
      relations: { posto: true },
      order: { posto: { ordem: 'ASC' }, ordemAntiguidade: 'ASC' },
    });
    // Mesma regra do resto da aplicação, de `common/escopo.ts`: a companhia
    // dele e a graduação que não é só do gerente. Tinha cópia local aqui, e
    // cópia de regra de escopo já vazou duas vezes.
    return militares
      .filter((m) => podeGerenciarMilitar(usuario, m))
      .map((m) => ({
        id: m.id,
        nomeGuerra: m.nomeGuerra,
        postoId: m.postoId,
        postoAbrev: m.posto?.abreviacao ?? '',
        companhia: m.companhia ?? '',
        sistemaEscala: m.sistemaEscala ?? null,
        ordemAntiguidade: m.ordemAntiguidade,
      }));
  }

  /**
   * Define a escala de um militar.
   *
   * Nulo volta a seguir o sistema do serviço, que é o padrão. A escala mexe em
   * qual das três contas de folga dele corre, então **a contagem não é
   * zerada**: as três datas de início continuam onde estão, e passar alguém
   * para corrida não lhe dá nem tira folga — só muda qual conta é consultada
   * de agora em diante.
   */
  async definirEscala(id: number, sistema: SistemaFuncao | null, usuario: UsuarioAtual) {
    const militar = await this.repo.findOne({ where: { id }, relations: { posto: true } });
    if (!militar) throw new NotFoundException('Militar não encontrado');
    if (!podeGerenciarMilitar(usuario, militar)) {
      throw new ForbiddenException(
        `${militar.posto?.abreviacao ?? ''} ${militar.nomeGuerra} não está entre os militares ` +
          'que você pode alterar: confira a companhia e a graduação dele — de cabo para cima, ' +
          'quem altera é o gerente da escala.',
      );
    }
    await this.repo.update(id, { sistemaEscala: sistema });
    return {
      id,
      nomeGuerra: militar.nomeGuerra,
      postoAbrev: militar.posto?.abreviacao ?? '',
      companhia: militar.companhia ?? '',
      sistemaEscala: sistema,
    };
  }

  async criar(dto: MilitarDto, usuario: UsuarioAtual) {
    const posto = await this.postos.findOne({ where: { id: dto.postoId } });
    if (!posto) throw new NotFoundException('Posto não encontrado');
    // Cadastrar é alterar: quem não pode mexer num cabo também não o cadastra.
    this.exigirEscopo(usuario, {
      nomeGuerra: dto.nomeGuerra,
      companhia: dto.companhia ?? '',
      posto,
    });
    const bruto = await this.repo
      .createQueryBuilder('m')
      .select('MAX(m.ordemAntiguidade)', 'max')
      .where('m.postoId = :postoId', { postoId: dto.postoId })
      .getRawOne<{ max: number | null }>();

    const militar = this.repo.create({
      nomeGuerra: dto.nomeGuerra,
      nomeCompleto: dto.nomeCompleto ?? '',
      // Pelo cadastro: o nome gravado é o da companhia cadastrada, mesmo que
      // tenha vindo com acento ou caixa diferente — é o nome que casa com a
      // vaga "a cargo de" e com a lista do sargenteante.
      companhia: await this.companhias.garantir(dto.companhia ?? ''),
      sistemaEscala: dto.sistemaEscala ?? null,
      postoId: dto.postoId,
      ativo: dto.ativo ?? true,
      habilitadoMotorista: dto.habilitadoMotorista ?? false,
      dataZeroPreta: dto.dataZeroPreta ?? null,
      dataZeroVermelha: dto.dataZeroVermelha ?? null,
      dataZeroCorrida: dto.dataZeroCorrida ?? null,
      dataSaida: dto.dataSaida ?? null,
      observacao: dto.observacao ?? '',
      // Entra como o mais moderno do posto; o brigada arrasta para o lugar certo.
      ordemAntiguidade: (bruto?.max ?? 0) + 1,
      funcoesBloqueadas: await this.resolverBloqueios(dto.funcoesBloqueadas),
    });
    return this.repo.save(militar);
  }

  async atualizar(id: number, dto: MilitarDto, usuario: UsuarioAtual) {
    const militar = await this.repo.findOne({
      where: { id },
      relations: { funcoesBloqueadas: true, posto: true },
    });
    if (!militar) throw new NotFoundException('Militar não encontrado');
    // Antes e depois: sem conferir o depois, daria para trazer um militar de
    // outra companhia para a sua apenas editando o cadastro dele.
    this.exigirEscopo(usuario, militar);
    const postoNovo =
      dto.postoId === militar.postoId
        ? militar.posto
        : await this.postos.findOne({ where: { id: dto.postoId } });
    this.exigirEscopo(usuario, {
      nomeGuerra: dto.nomeGuerra,
      companhia: dto.companhia ?? '',
      posto: postoNovo ?? militar.posto,
    });
    if (dto.postoId !== militar.postoId) {
      if (!(await this.postos.findOne({ where: { id: dto.postoId } }))) {
        throw new NotFoundException('Posto não encontrado');
      }
      const bruto = await this.repo
        .createQueryBuilder('m')
        .select('MAX(m.ordemAntiguidade)', 'max')
        .where('m.postoId = :postoId', { postoId: dto.postoId })
        .getRawOne<{ max: number | null }>();
      militar.ordemAntiguidade = (bruto?.max ?? 0) + 1;
      militar.postoId = dto.postoId;
    }
    militar.nomeGuerra = dto.nomeGuerra;
    militar.nomeCompleto = dto.nomeCompleto ?? '';
    if (dto.companhia !== undefined) {
      militar.companhia = await this.companhias.garantir(dto.companhia);
    }
    if (dto.sistemaEscala !== undefined) militar.sistemaEscala = dto.sistemaEscala;
    if (dto.ativo !== undefined) militar.ativo = dto.ativo;
    if (dto.habilitadoMotorista !== undefined) militar.habilitadoMotorista = dto.habilitadoMotorista;
    militar.dataZeroPreta = dto.dataZeroPreta ?? null;
    militar.dataZeroVermelha = dto.dataZeroVermelha ?? null;
    militar.dataZeroCorrida = dto.dataZeroCorrida ?? null;
    if (dto.dataSaida !== undefined) militar.dataSaida = dto.dataSaida ?? null;
    militar.observacao = dto.observacao ?? '';
    if (dto.funcoesBloqueadas !== undefined) {
      militar.funcoesBloqueadas = await this.resolverBloqueios(dto.funcoesBloqueadas);
    }
    return this.repo.save(militar);
  }

  /**
   * Remover só é permitido para quem nunca entrou em escala. Para quem já tem
   * histórico existe a data de saída: o passado fica, o futuro para.
   *
   * A verificação olha os dois lados — quem aparece no serviço e quem é titular
   * de uma troca — senão daria para apagar um militar deixando a troca de outro
   * apontando para alguém que não existe mais.
   */
  async remover(id: number, usuario: UsuarioAtual) {
    const militar = await this.repo.findOne({ where: { id }, relations: { posto: true } });
    if (!militar) throw new NotFoundException('Militar não encontrado');
    this.exigirEscopo(usuario, militar);

    // Os TRÊS papéis que uma escalação guarda, porque os três são RESTRICT no
    // banco: quem aparece, o titular da folga e quem rendeu. Faltava a
    // rendição, e apagar quem só tinha rendido virava erro de servidor em vez
    // da explicação abaixo.
    const [comoEscalado, comoTitular, comoRendicao] = await Promise.all([
      this.escalacoes.count({ where: { militarId: id } }),
      this.escalacoes.count({ where: { militarFolgaId: id } }),
      this.escalacoes.count({ where: { militarRendicaoId: id } }),
    ]);
    const total = comoEscalado + comoTitular + comoRendicao;
    if (total > 0) {
      const partes = [
        comoEscalado ? `${comoEscalado} serviço(s)` : '',
        comoTitular ? `${comoTitular} troca(s) em que ele é o titular da folga` : '',
        comoRendicao ? `${comoRendicao} rendição(ões)` : '',
      ].filter(Boolean);
      const detalhe = partes.join(', ');
      throw new BadRequestException(
        `${militar.nomeGuerra} tem ${detalhe}. Apagar o histórico quebraria a contagem de folga dos demais. Use "Tirar da escala" informando a partir de quando ele sai — o passado fica intacto.`,
      );
    }

    await this.repo.delete(id);
    return { ok: true };
  }

  /**
   * Transferência, desligamento, curso longo: o militar deixa de ser escalado
   * a partir de um dia, sem que nada do histórico dele seja apagado.
   */
  async definirSaida(id: number, dto: SaidaMilitarDto, usuario: UsuarioAtual) {
    const militar = await this.repo.findOne({ where: { id }, relations: { posto: true } });
    if (!militar) throw new NotFoundException('Militar não encontrado');
    this.exigirEscopo(usuario, militar);

    let apagados = 0;
    let trocasSoltas = 0;

    await this.ds.transaction(async (m) => {
      await m.update(Militar, id, {
        dataSaida: dto.dataSaida,
        // Saída marcada para a frente não o desativa hoje: ele ainda tira
        // serviço até a véspera dela, e desaparecer das listas antes disso
        // escondia militar que ainda está na escala. Quem barra a geração a
        // partir do dia é a própria `dataSaida`.
        ativo: dto.dataSaida > hojeYmd(),
        observacao: dto.motivo?.trim() ? dto.motivo.trim() : militar.observacao,
      });

      if (dto.limparFuturos) {
        // Trocas em que ele é o titular: a folga passa a contar para quem de
        // fato tira o serviço, e o lançamento do outro militar continua de pé.
        const comoTitular = await m.find(Escalacao, {
          where: { militarFolgaId: id, data: MoreThanOrEqual(dto.dataSaida), militarId: Not(IsNull()) },
        });
        for (const e of comoTitular) {
          await m.update(Escalacao, e.id, { militarFolgaId: null });
          trocasSoltas++;
        }
        const r = await m.delete(Escalacao, {
          militarId: id,
          data: MoreThanOrEqual(dto.dataSaida),
        });
        apagados = r.affected ?? 0;
      }
    });

    return {
      ok: true,
      nomeGuerra: militar.nomeGuerra,
      dataSaida: dto.dataSaida,
      servicosFuturosApagados: apagados,
      trocasDesvinculadas: trocasSoltas,
    };
  }

  /** Desfaz a saída: o militar volta a concorrer. */
  /**
   * Promoção: o militar passa a concorrer na escala da **nova** graduação.
   *
   * Três coisas acontecem juntas, e é por isso que não dá para fazer isso
   * editando o cadastro à mão:
   *
   * 1. ele **sai da escala antiga** a partir do dia da promoção — o que estava
   *    lançado dali para frente era vaga do posto de antes, e sai;
   * 2. ele entra no novo posto como o **mais moderno** dele, que é o que a
   *    hierarquia manda;
   * 3. ele entra com a **maior folga** do novo posto, para ser o primeiro a
   *    tirar serviço. Folga é a data do último serviço, então a semente dele
   *    recua um dia além da mais antiga do grupo — nas três contas. O intervalo
   *    mínimo continua valendo: se ele tirou serviço ontem no posto antigo, a
   *    geração só o escala depois dos dias livres.
   *
   * Promovidos no mesmo dia ficam com a mesma semente, e aí o desempate do
   * planejador — por antiguidade, do mais moderno para o mais antigo — põe o
   * mais moderno no primeiro serviço.
   *
   * O histórico fica intacto: a escalação guarda o posto com que o militar
   * tirou aquele serviço, não o posto atual dele.
   */
  async promover(id: number, dto: PromocaoDto, usuario: UsuarioAtual) {
    const militar = await this.repo.findOne({ where: { id }, relations: { posto: true } });
    if (!militar) throw new NotFoundException('Militar não encontrado');
    this.exigirEscopo(usuario, militar);

    const novoPosto = await this.postos.findOne({ where: { id: dto.postoId } });
    if (!novoPosto) throw new NotFoundException('Posto não encontrado');
    // Mesma graduação só com reset: é o caminho de quem já foi promovido e
    // ficou com a folga do posto antigo — recomeça a contagem sem inventar
     // uma segunda promoção. Sem reset, não haveria nada a fazer.
    if (novoPosto.id === militar.postoId && !dto.resetarFolga) {
      throw new BadRequestException(
        `${militar.nomeGuerra} já é ${novoPosto.abreviacao}. Escolha a graduação nova, ou ` +
          'marque "Resetar a folga" para recomeçar a contagem na graduação atual.',
      );
    }
    // A graduação nova também tem de estar no alcance de quem lança: de cabo
    // para cima é do gerente.
    this.exigirEscopo(usuario, {
      nomeGuerra: militar.nomeGuerra,
      companhia: militar.companhia,
      posto: novoPosto,
    });

    const hoje = hojeYmd();
    // A promoção pode ter data de boletim anterior a hoje, e isso é comum. O
    // cadastro muda de todo jeito; o que não se reescreve é o passado da
    // escala, então a limpeza e a folga valem de hoje em diante.
    const efetivo = dto.data > hoje ? dto.data : hoje;

    /**
     * Folga de 900 dias nas duas escalas, quando o brigada pede o reset.
     *
     * Folga é a data do último serviço, então mexer só na semente não resolvia:
     * o serviço que ele tirou no posto antigo vencia a semente nova e o
     * promovido chegava à escala nova com a folga de ontem. Por isso o reset
     * grava também o **marco de recontagem** (`folgaDesde`): dali para frente,
     * serviço anterior não conta mais para a folga dele.
     *
     * O 900 é medido em **dias da escala**, cada um na sua: a preta conta no
     * dia da promoção (ou no primeiro dia de expediente a partir dele) e a
     * vermelha, no primeiro dia sem expediente — senão o número sairia torto,
     * porque num dia de semana não há folga vermelha para contar.
     *
     * O intervalo mínimo continua valendo: quem tirou serviço ontem espera os
     * dias livres antes de entrar, por mais alta que seja a folga.
     */
    const FOLGA_DO_RESET = 900;
    // A janela do calendário tem de cobrir TODO o trecho que a conta percorre:
    // 900 dias de escala vermelha são quase nove anos de calendário, e feriado
    // fora da janela sairia como dia comum — a folga gravada vinha diferente da
    // que a tela mostra depois. Quatro mil dias cobrem o pior caso com folga.
    const excecoesDaFolga = await this.dias.mapaDeExcecoes(
      addDays(efetivo, -4000),
      addDays(efetivo, 30),
    );
    const diaDoTipo = (tipo: TipoEscala) => {
      if (tipo === 'CORRIDA') return efetivo;
      for (let i = 0; i < 31; i++) {
        const d = addDays(efetivo, i);
        if (tipoDoDia(d, excecoesDaFolga) === tipo) return d;
      }
      return efetivo;
    };
    const sementes = dto.resetarFolga
      ? {
          folgaDesde: efetivo,
          dataZeroPreta: dataComFolgaDeEscala(
            FOLGA_DO_RESET,
            diaDoTipo('PRETA'),
            'PRETA',
            excecoesDaFolga,
          ),
          dataZeroVermelha: dataComFolgaDeEscala(
            FOLGA_DO_RESET,
            diaDoTipo('VERMELHA'),
            'VERMELHA',
            excecoesDaFolga,
          ),
          dataZeroCorrida: dataComFolgaDeEscala(
            FOLGA_DO_RESET,
            efetivo,
            'CORRIDA',
            excecoesDaFolga,
          ),
        }
      : {};

    // O mais moderno **entre quem está na escala**: contar quem já saiu deixaria
    // buracos na numeração do posto e o promovido entraria com uma posição que
    // não existe na lista que o brigada vê.
    const naEscalaDoPosto = await this.repo.find({
      where: { postoId: novoPosto.id },
      select: { id: true, dataSaida: true, ordemAntiguidade: true },
    });
    const maiorOrdem = naEscalaDoPosto
      .filter((m) => !m.dataSaida || m.dataSaida > hoje)
      .reduce((max, m) => Math.max(max, m.ordemAntiguidade), 0);

    let apagados = 0;
    let trocasSoltas = 0;
    await this.ds.transaction(async (m) => {
      // Trocas em que ele é o titular: a folga passa a contar para quem tira o
      // serviço, e o lançamento do outro militar continua de pé.
      const comoTitular = await m.find(Escalacao, {
        where: { militarFolgaId: id, data: MoreThanOrEqual(efetivo), militarId: Not(IsNull()) },
      });
      for (const e of comoTitular) {
        await m.update(Escalacao, e.id, { militarFolgaId: null });
        trocasSoltas++;
      }
      const r = await m.delete(Escalacao, { militarId: id, data: MoreThanOrEqual(efetivo) });
      apagados = r.affected ?? 0;

      await m.update(Militar, id, {
        postoId: novoPosto.id,
        ordemAntiguidade: maiorOrdem + 1,
        ...sementes,
        observacao: dto.observacao?.trim()
          ? dto.observacao.trim()
          : `Promovido a ${novoPosto.abreviacao} em ${dto.data}` +
            (dto.resetarFolga ? ' (folga recomeçada)' : ''),
      });
    });

    return {
      ok: true,
      nomeGuerra: militar.nomeGuerra,
      de: militar.posto?.abreviacao ?? '',
      para: novoPosto.abreviacao,
      data: dto.data,
      /** Dia a partir do qual a escala foi mexida; nunca antes de hoje. */
      efetivo,
      servicosFuturosApagados: apagados,
      trocasDesvinculadas: trocasSoltas,
      /** `true` quando a contagem de folga foi recomeçada na graduação nova. */
      folgaResetada: !!dto.resetarFolga,
      folgaInicial: sementes,
    };
  }

  /**
   * Traz o militar de volta à escala a partir de um dia.
   *
   * Limpar a saída o devolve ao efetivo. Quando o retorno é **para a frente**,
   * a ponte até lá é uma retirada da escala: é o mesmo mecanismo que já trata
   * férias e curso, aparece na planilha e o planejador respeita sem precisar de
   * regra nova. Sem isso, "volta dia 10" fazia ele voltar hoje.
   */
  async retornar(id: number, dto: RetornoMilitarDto, usuario: UsuarioAtual) {
    const militar = await this.repo.findOne({ where: { id }, relations: { posto: true } });
    if (!militar) throw new NotFoundException('Militar não encontrado');
    this.exigirEscopo(usuario, militar);
    if (!militar.dataSaida && militar.ativo) {
      throw new BadRequestException(`${militar.nomeGuerra} já está na escala.`);
    }

    const hoje = hojeYmd();
    let ponte: { de: string; ate: string } | null = null;
    await this.ds.transaction(async (m) => {
      await m.update(Militar, id, { dataSaida: null, ativo: true });
      if (dto.data > hoje) {
        const faixa = { de: hoje, ate: addDays(dto.data, -1) };
        ponte = faixa;
        await m.insert(Dispensa, {
          militarId: id,
          dataInicio: faixa.de,
          dataFim: faixa.ate,
          motivo: dto.motivo?.trim() || 'Fora da escala até voltar',
          aguardaApresentacao: false,
          dispensaDiaAnterior: false,
        });
      }
    });

    return {
      ok: true,
      nomeGuerra: militar.nomeGuerra,
      volta: dto.data,
      /** Período lançado como retirada até o dia do retorno; nulo se voltou já. */
      ponte,
    };
  }

  async cancelarSaida(id: number, usuario: UsuarioAtual) {
    const militar = await this.repo.findOne({ where: { id }, relations: { posto: true } });
    if (!militar) throw new NotFoundException('Militar não encontrado');
    this.exigirEscopo(usuario, militar);
    await this.repo.update(id, { dataSaida: null, ativo: true });
    return { ok: true };
  }

  /**
   * Define a data de início da contagem de folga para vários militares de uma
   * vez. Só os campos marcados são tocados; os demais ficam como estão. Assim o
   * brigada não precisa começar todo mundo do zero depois de uma importação.
   */
  async definirFolgasEmLote(dto: FolgasLoteDto, usuario: UsuarioAtual) {
    const ids = [...new Set(dto.militarIds)];
    const achados = await this.repo.find({ where: { id: In(ids) }, relations: { posto: true } });
    if (achados.length !== ids.length) {
      throw new BadRequestException('Um dos militares selecionados não existe mais');
    }
    // Semente de folga é escala: vale o mesmo recorte do resto.
    for (const m of achados) this.exigirEscopo(usuario, m);

    const mudancas: Partial<Militar> = {};
    if (dto.aplicarPreta) mudancas.dataZeroPreta = dto.dataZeroPreta ?? null;
    if (dto.aplicarVermelha) mudancas.dataZeroVermelha = dto.dataZeroVermelha ?? null;
    if (dto.aplicarCorrida) mudancas.dataZeroCorrida = dto.dataZeroCorrida ?? null;
    if (!Object.keys(mudancas).length) {
      throw new BadRequestException('Marque ao menos uma escala para aplicar.');
    }

    await this.repo.update({ id: In(ids) }, mudancas);
    return { atualizados: ids.length, campos: Object.keys(mudancas).length };
  }

  /** Requisito 20: antiguidade dentro do posto, definida por arrasto. */
  /**
   * Antiguidade dentro do posto, na ordem em que a tela mostra.
   *
   * A lista esperada é a de quem **ainda está na escala**: quem já saiu virou
   * histórico, não aparece para arrastar e por isso não pode ser exigido aqui —
   * era o que travava a reordenação em todo posto que tivesse um militar
   * antigo. Os que saíram são numerados **depois** dos demais, para o posto não
   * ficar com duas pessoas na mesma posição.
   */
  async reordenar(postoId: number, ids: number[]) {
    const hoje = hojeYmd();
    const doPosto = await this.repo.find({
      where: { postoId },
      select: { id: true, nomeGuerra: true, dataSaida: true, ordemAntiguidade: true },
      order: { ordemAntiguidade: 'ASC' },
    });
    const naEscala = doPosto.filter((m) => !m.dataSaida || m.dataSaida > hoje);
    const esperados = new Set(naEscala.map((m) => m.id));
    const faltando = naEscala.filter((m) => !ids.includes(m.id));
    const sobrando = ids.filter((id) => !esperados.has(id));
    if (faltando.length || sobrando.length || ids.length !== esperados.size) {
      throw new BadRequestException(
        'A lista de antiguidade precisa conter exatamente os militares deste posto que estão ' +
          'na escala' +
          (faltando.length ? ` — faltou ${faltando.map((m) => m.nomeGuerra).join(', ')}` : '') +
          (sobrando.length ? ` — sobrou militar que não é deste posto ou já saiu` : '') +
          '.',
      );
    }

    const forasDaEscala = doPosto.filter((m) => !esperados.has(m.id));
    await this.ds.transaction(async (m) => {
      for (const [indice, id] of ids.entries()) {
        await m.update(Militar, id, { ordemAntiguidade: indice + 1 });
      }
      // Quem saiu fica no fim da numeração: continua no histórico, sem disputar
      // posição com quem está escalando.
      for (const [indice, fora] of forasDaEscala.entries()) {
        await m.update(Militar, fora.id, { ordemAntiguidade: ids.length + indice + 1 });
      }
    });
    return this.listar(postoId);
  }

  /**
   * Importa efetivo de um CSV com as colunas Posto/Graduação, Nome de Guerra e
   * Companhia. Posto inexistente faz a linha ser recusada, conforme
   * decidido: o brigada cria o posto na hierarquia e reimporta.
   *
   * Com `confirmar: false` devolve só a prévia, sem gravar.
   */
  async importarCsv(dto: ImportarCsvDto, usuario: UsuarioAtual) {
    const linhas = lerCsv(dto.conteudo);
    if (linhas.length < 2) {
      throw new BadRequestException('O arquivo precisa ter cabeçalho e ao menos uma linha de dados');
    }
    const colunas = mapearColunas(linhas[0]);
    if ('erro' in colunas) throw new BadRequestException(colunas.erro);

    const postos = await this.postos.find();
    const porChave = new Map<string, Posto>();
    for (const p of postos) {
      porChave.set(normalizar(p.nome), p);
      porChave.set(normalizar(p.abreviacao), p);
    }

    const existentes = await this.repo.find({ relations: { posto: true } });
    const relatorio: LinhaImportada[] = [];
    const aGravar: { militar: Militar | null; dto: MilitarDto }[] = [];
    const vistosNoArquivo = new Set<string>();

    const temColunasDeFolga =
      colunas.ultimaPreta >= 0 || colunas.ultimaVermelha >= 0 || colunas.ultimaCorrida >= 0;

    for (let i = 1; i < linhas.length; i++) {
      const linha = linhas[i];
      const postoTexto = (linha[colunas.posto] ?? '').trim();
      const nomeGuerra = (linha[colunas.nomeGuerra] ?? '').trim();
      const companhia = await this.companhias.nomeCanonico(linha[colunas.companhia] ?? '');
      const numero = i + 1;

      if (!nomeGuerra) {
        relatorio.push({
          linha: numero,
          posto: postoTexto,
          nomeGuerra,
          companhia,
          situacao: 'ERRO',
          erro: 'Nome de guerra vazio',
        });
        continue;
      }

      const posto = porChave.get(normalizar(postoTexto));
      if (!posto) {
        relatorio.push({
          linha: numero,
          posto: postoTexto,
          nomeGuerra,
          companhia,
          situacao: 'ERRO',
          erro: `Posto/Graduação "${postoTexto}" não existe. Cadastre-o na hierarquia e importe de novo.`,
        });
        continue;
      }

      // Colunas opcionais de início de contagem de folga.
      const lerColuna = (indice: number) => (indice >= 0 ? lerData(linha[indice]) : null);
      const preta = lerColuna(colunas.ultimaPreta);
      const vermelha = lerColuna(colunas.ultimaVermelha);
      const corrida = lerColuna(colunas.ultimaCorrida);
      const invalida = [
        ['Última escala preta', preta, colunas.ultimaPreta],
        ['Última escala vermelha', vermelha, colunas.ultimaVermelha],
        ['Última escala corrida', corrida, colunas.ultimaCorrida],
      ].find(([, valor]) => valor === false);
      if (invalida) {
        const [rotulo, , indice] = invalida as [string, unknown, number];
        relatorio.push({
          linha: numero,
          posto: posto.abreviacao,
          nomeGuerra,
          companhia,
          situacao: 'ERRO',
          erro: `${rotulo}: "${linha[indice]}" não é uma data. Use 31/12/2026 ou 2026-12-31.`,
        });
        continue;
      }

      const chave = `${posto.id}:${normalizar(nomeGuerra)}`;
      if (vistosNoArquivo.has(chave)) {
        relatorio.push({
          linha: numero,
          posto: posto.abreviacao,
          nomeGuerra,
          companhia,
          situacao: 'ERRO',
          erro: 'Linha repetida no próprio arquivo',
        });
        continue;
      }
      vistosNoArquivo.add(chave);

      const jaExiste = existentes.find(
        (m) => m.postoId === posto.id && normalizar(m.nomeGuerra) === normalizar(nomeGuerra),
      );
      relatorio.push({
        linha: numero,
        posto: posto.abreviacao,
        nomeGuerra,
        companhia,
        situacao: jaExiste ? 'ATUALIZA' : 'NOVO',
        dataZeroPreta: (preta as string | null) ?? null,
        dataZeroVermelha: (vermelha as string | null) ?? null,
        dataZeroCorrida: (corrida as string | null) ?? null,
      });
      aGravar.push({
        militar: jaExiste ?? null,
        dto: {
          nomeGuerra,
          postoId: posto.id,
          companhia,
          dataZeroPreta: (preta as string | null) ?? null,
          dataZeroVermelha: (vermelha as string | null) ?? null,
          dataZeroCorrida: (corrida as string | null) ?? null,
        },
      });
    }

    const resumo = {
      novos: relatorio.filter((r) => r.situacao === 'NOVO').length,
      atualizados: relatorio.filter((r) => r.situacao === 'ATUALIZA').length,
      recusados: relatorio.filter((r) => r.situacao === 'ERRO').length,
      comFolga: relatorio.filter(
        (r) => r.dataZeroPreta || r.dataZeroVermelha || r.dataZeroCorrida,
      ).length,
      temColunasDeFolga,
    };

    // Importar é alterar em lote: o mesmo recorte do resto. Vale na prévia
    // também, para o sargenteante descobrir antes de confirmar — e barra o
    // arquivo inteiro, porque gravar "quase todas" as linhas seria pior.
    for (const item of aGravar) {
      const posto = postos.find((x) => x.id === item.dto.postoId);
      if (item.militar) this.exigirEscopo(usuario, { ...item.militar, posto });
      this.exigirEscopo(usuario, {
        nomeGuerra: item.dto.nomeGuerra,
        companhia: item.dto.companhia ?? '',
        posto,
      });
    }

    if (!dto.confirmar) {
      return { previa: true, resumo, linhas: relatorio };
    }

    // As companhias que a planilha trouxe entram no cadastro agora, não na
    // prévia: é a gravação que as torna verdade.
    for (const nome of new Set(aGravar.map((i) => i.dto.companhia ?? '').filter(Boolean))) {
      await this.companhias.garantir(nome);
    }

    await this.ds.transaction(async (m) => {
      for (const item of aGravar) {
        if (item.militar) {
          // Antiguidade e habilitação são trabalho do brigada e nunca são
          // sobrescritas por planilha. As datas de folga só preenchem o que
          // estiver em branco — o que já foi informado no sistema prevalece.
          const mudancas: Partial<Militar> = { companhia: item.dto.companhia ?? '' };
          if (item.dto.dataZeroPreta && !item.militar.dataZeroPreta) {
            mudancas.dataZeroPreta = item.dto.dataZeroPreta;
          }
          if (item.dto.dataZeroVermelha && !item.militar.dataZeroVermelha) {
            mudancas.dataZeroVermelha = item.dto.dataZeroVermelha;
          }
          if (item.dto.dataZeroCorrida && !item.militar.dataZeroCorrida) {
            mudancas.dataZeroCorrida = item.dto.dataZeroCorrida;
          }
          await m.update(Militar, item.militar.id, mudancas);
        } else {
          const bruto = await m
            .createQueryBuilder(Militar, 'mi')
            .select('MAX(mi.ordemAntiguidade)', 'max')
            .where('mi.postoId = :postoId', { postoId: item.dto.postoId })
            .getRawOne<{ max: number | null }>();
          await m.insert(Militar, {
            nomeGuerra: item.dto.nomeGuerra,
            postoId: item.dto.postoId,
            companhia: item.dto.companhia ?? '',
            dataZeroPreta: item.dto.dataZeroPreta ?? null,
            dataZeroVermelha: item.dto.dataZeroVermelha ?? null,
            dataZeroCorrida: item.dto.dataZeroCorrida ?? null,
            ordemAntiguidade: (bruto?.max ?? 0) + 1,
          });
        }
      }
    });

    return { previa: false, resumo, linhas: relatorio };
  }
}

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Controller('militares')
export class MilitaresController {
  constructor(private readonly svc: MilitaresService) {}

  @Get()
  listar(@Query('postoId') postoId?: string) {
    return this.svc.listar(postoId ? Number(postoId) : undefined);
  }

  @Get('folgas')
  folgas(@Query('referencia') referencia?: string) {
    return this.svc.listarComFolga(referencia || undefined);
  }

  /**
   * A lista e a edição que o sargenteante usa, recortadas pela companhia dele.
   * Fora da permissão de Efetivo de propósito: gerenciar a escala dos próprios
   * soldados não é mexer no cadastro do batalhão.
   */
  @Permite('ESCALA_MILITAR')
  @Get('escala')
  paraEscala(@UsuarioAtualDecorator() usuario: UsuarioAtual) {
    return this.svc.paraEscala(usuario);
  }

  @Permite('ESCALA_MILITAR')
  @Put(':id/escala')
  definirEscala(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: EscalaDoMilitarDto,
    @UsuarioAtualDecorator() usuario: UsuarioAtual,
  ) {
    return this.svc.definirEscala(id, dto.sistemaEscala ?? null, usuario);
  }

  @Permite('EFETIVO')
  @Post()
  criar(@Body() dto: MilitarDto, @UsuarioAtualDecorator() usuario: UsuarioAtual) {
    return this.svc.criar(dto, usuario);
  }

  @Permite('EFETIVO')
  @Post('importar-csv')
  importar(@Body() dto: ImportarCsvDto, @UsuarioAtualDecorator() usuario: UsuarioAtual) {
    return this.svc.importarCsv(dto, usuario);
  }

  @Permite('EFETIVO')
  @Put('folgas-lote')
  folgasLote(@Body() dto: FolgasLoteDto, @UsuarioAtualDecorator() usuario: UsuarioAtual) {
    return this.svc.definirFolgasEmLote(dto, usuario);
  }

  /**
   * Antiguidade dentro do posto: vale para o batalhão inteiro e é desempate em
   * toda a escala, então é do gerente — não de quem responde por uma companhia.
   */
  @Papeis('ADMIN')
  @Permite('EFETIVO')
  @Put('ordem')
  reordenar(@Body() dto: OrdemMilitaresDto) {
    return this.svc.reordenar(dto.postoId, dto.ids);
  }

  @Permite('EFETIVO')
  @Put(':id')
  atualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: MilitarDto,
    @UsuarioAtualDecorator() usuario: UsuarioAtual,
  ) {
    return this.svc.atualizar(id, dto, usuario);
  }

  /**
   * Saída da OM: transferência, baixa, desligamento.
   *
   * Só o gerente da escala, mesmo que o militar seja soldado da companhia de
   * quem pede. Não é movimentação de escala — é o militar deixando de ser
   * escalado para sempre —, e o sargenteante pede isso pela aba de
   * solicitações, como pede qualquer alteração que não é dele.
   */
  @Papeis('ADMIN')
  @Permite('EFETIVO')
  @Put(':id/saida')
  saida(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SaidaMilitarDto,
    @UsuarioAtualDecorator() usuario: UsuarioAtual,
  ) {
    return this.svc.definirSaida(id, dto, usuario);
  }

  /**
   * Promoção. Do gerente: muda a graduação, mexe na escala futura e na folga —
   * e de cabo para cima o sargenteante nem edita o militar.
   */
  @Papeis('ADMIN')
  @Permite('EFETIVO')
  @Post(':id/promover')
  promover(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: PromocaoDto,
    @UsuarioAtualDecorator() usuario: UsuarioAtual,
  ) {
    return this.svc.promover(id, dto, usuario);
  }

  /** Traz de volta à escala a partir de um dia. */
  @Papeis('ADMIN')
  @Permite('EFETIVO')
  @Post(':id/retornar')
  retornar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RetornoMilitarDto,
    @UsuarioAtualDecorator() usuario: UsuarioAtual,
  ) {
    return this.svc.retornar(id, dto, usuario);
  }

  @Papeis('ADMIN')
  @Permite('EFETIVO')
  @Delete(':id/saida')
  cancelarSaida(
    @Param('id', ParseIntPipe) id: number,
    @UsuarioAtualDecorator() usuario: UsuarioAtual,
  ) {
    return this.svc.cancelarSaida(id, usuario);
  }

  @Permite('EFETIVO')
  @Delete(':id')
  remover(@Param('id', ParseIntPipe) id: number, @UsuarioAtualDecorator() usuario: UsuarioAtual) {
    return this.svc.remover(id, usuario);
  }
}
