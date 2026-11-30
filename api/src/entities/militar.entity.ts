import {
  Column,
  Entity,
  Index,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { dataTransformer } from '../common/date-utils';
import { SistemaFuncao } from '../common/enums';
import { Funcao } from './funcao.entity';
import { Posto } from './posto.entity';

/**
 * Militar do efetivo.
 *
 * `dataZero*` são as sementes de contagem de folga (requisito 21): a última data
 * em que o militar zerou cada escala *antes* de o sistema entrar em operação.
 * A folga corrente é sempre derivada (requisito 22): o maior entre a semente e a
 * data da última escalação que zera a escala em questão.
 */
@Entity('militar')
export class Militar {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 60 })
  nomeGuerra: string;

  @Column({ type: 'varchar', length: 160, default: '' })
  nomeCompleto: string;

  /** Companhia a que pertence; casa com o cadastro de companhias. */
  @Column({ type: 'varchar', length: 80, default: '' })
  companhia: string;

  /**
   * Em que escala este militar concorre, quando não segue a do serviço.
   *
   * `CORRIDA` conta todo serviço dele numa conta só; `PRETA_VERMELHA` separa
   * dia com e sem expediente. Nulo segue o sistema da função — o padrão, e o
   * que valia antes de a escolha existir.
   *
   * Quem define é o sargenteante da companhia dele: dentro da mesma companhia
   * há soldado em rodízio corrido e soldado que só concorre em dia de
   * expediente, e isso é característica do militar, não do serviço.
   */
  @Column({ type: 'varchar', length: 20, nullable: true })
  sistemaEscala: SistemaFuncao | null;

  @Index()
  @Column({ type: 'int' })
  postoId: number;

  @ManyToOne(() => Posto, (p) => p.militares, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'postoId' })
  posto: Posto;

  /** Antiguidade dentro do posto: 1 = mais antigo. Reordenável por arrasto. */
  @Column({ type: 'int', default: 0 })
  ordemAntiguidade: number;

  @Column({ type: 'boolean', default: true })
  ativo: boolean;

  @Column({ type: 'date', nullable: true, transformer: dataTransformer })
  dataZeroPreta: string | null;

  @Column({ type: 'date', nullable: true, transformer: dataTransformer })
  dataZeroVermelha: string | null;

  @Column({ type: 'date', nullable: true, transformer: dataTransformer })
  dataZeroCorrida: string | null;

  /**
   * Marco de recontagem da folga: serviço **anterior** a este dia não conta
   * mais para a folga dele.
   *
   * É o que a promoção com "resetar a folga" grava. Sem isto a semente não
   * resolvia nada: folga é a data do último serviço, e o serviço que ele tirou
   * no posto antigo vencia a semente nova — o militar chegava à escala nova com
   * a folga de ontem, que é o oposto do que a promoção quer.
   *
   * O que **não** muda: o serviço continua no histórico, continua contando no
   * total do ano e continua valendo para o **intervalo mínimo** — promovido que
   * tirou serviço ontem ainda espera os dias livres.
   */
  @Column({ type: 'date', nullable: true, transformer: dataTransformer })
  folgaDesde: string | null;

  /** Habilitação para dirigir: libera as funções marcadas como `exigeHabilitacao`. */
  @Column({ type: 'boolean', default: false })
  habilitadoMotorista: boolean;

  /**
   * Requisito: poder escolher se o militar concorre ou não a cada serviço.
   * Guardamos as EXCEÇÕES — as funções que ele NÃO concorre. Lista vazia, que é
   * o padrão, significa que ele concorre a tudo que o posto dele prevê; assim
   * uma função nova já entra no rol de todos sem precisar reeditar o efetivo.
   */
  @ManyToMany(() => Funcao)
  @JoinTable({
    name: 'militar_funcao_bloqueio',
    joinColumn: { name: 'militarId' },
    inverseJoinColumn: { name: 'funcaoId' },
  })
  funcoesBloqueadas: Funcao[];

  /**
   * A partir deste dia o militar não entra mais em escala — transferência,
   * desligamento, curso longo. O histórico anterior fica intacto, que é o que
   * sustenta a contagem de folga dos demais. Nulo = continua na escala.
   */
  @Column({ type: 'date', nullable: true, transformer: dataTransformer })
  dataSaida: string | null;

  @Column({ type: 'varchar', length: 255, default: '' })
  observacao: string;
}
