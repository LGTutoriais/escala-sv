import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { dataTransformer } from '../common/date-utils';
import { FolgaRendicao, Origem, TipoEscala } from '../common/enums';
import { Funcao } from './funcao.entity';
import { Militar } from './militar.entity';
import { Posto } from './posto.entity';

/** Colunas comuns à escala de trabalho e ao retrato publicado. */
abstract class EscalacaoBase {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'date', transformer: dataTransformer })
  data: string;

  @Column({ type: 'int' })
  funcaoId: number;

  /**
   * Quem efetivamente tira o serviço — é este nome que sai na tabela.
   * Fica nulo quando a vaga é preenchida com texto livre (`textoLivre`),
   * para os casos em que não há militar nomeado: "A Cargo da 3ª Cia".
   */
  @Column({ type: 'int', nullable: true })
  militarId: number | null;

  /** Texto posto na vaga quando não há militar específico. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  textoLivre: string | null;

  /**
   * Troca de serviço: o titular, de quem é a folga. Quando um militar cobre
   * outro, quem aparece é `militarId` mas quem zera a folga é este. `null`
   * quando não houve troca, que é o caso normal.
   */
  @Index()
  @Column({ type: 'int', nullable: true })
  militarFolgaId: number | null;

  /**
   * Rendição: quem assumiu o serviço no meio do caminho.
   *
   * Um militar passa mal, sai, e outro entra no lugar — os dois serviram parte
   * do dia, e os dois aparecem na escala. Nulo é o caso normal.
   */
  @Index()
  @Column({ type: 'int', nullable: true })
  militarRendicaoId: number | null;

  /**
   * Para quem a folga deste serviço conta quando houve rendição: o titular,
   * quem rendeu, ou os dois. Nulo com rendição preenchida vale como `TITULAR`,
   * que é o padrão conservador — a folga fica com quem a vaga era.
   */
  @Column({ type: 'varchar', length: 12, nullable: true })
  folgaRendicao: FolgaRendicao | null;

  /** Posto da vaga preenchida (guardado para a escala não mudar se o militar for promovido). */
  @Column({ type: 'int' })
  postoId: number;

  /**
   * Companhia responsável pela vaga que este serviço preenche. Vazio quando a
   * função não é dividida por companhia. É por este campo que se decide qual
   * sargenteante pode mexer no lançamento.
   */
  @Column({ type: 'varchar', length: 80, default: '' })
  companhia: string;

  /** Escala a que este serviço pertence; é ela que será zerada. */
  @Column({ type: 'varchar', length: 20 })
  tipoEscala: TipoEscala;

  /**
   * Requisito 18: o brigada pode escalar alguém sem que o serviço zere a folga
   * (p. ex. uma troca de favor). Só escalações com `zeraFolga` contam para o
   * cálculo do requisito 22.
   */
  @Column({ type: 'boolean', default: true })
  zeraFolga: boolean;

  @Column({ type: 'varchar', length: 10, default: 'AUTO' })
  origem: Origem;

  /** Escalação travada nunca é sobrescrita por uma nova geração automática. */
  @Column({ type: 'boolean', default: false })
  travado: boolean;

  @Column({ type: 'varchar', length: 160, default: '' })
  observacao: string;
}

/** Escala de trabalho: é nela que o brigada gera e edita. */
@Entity('escalacao')
@Unique('uq_escalacao_dia_militar', ['data', 'militarId'])
export class Escalacao extends EscalacaoBase {
  @ManyToOne(() => Funcao, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'funcaoId' })
  funcao: Funcao;

  /**
   * RESTRICT, não CASCADE: apagar um militar não pode levar junto o histórico
   * de serviços dele, que é a base da contagem de folga de todo mundo. Para
   * tirar alguém da escala existe a data de saída.
   */
  @ManyToOne(() => Militar, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'militarId' })
  militar: Militar | null;

  /** O titular da folga, quando houve troca — também protegido contra exclusão. */
  @ManyToOne(() => Militar, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'militarFolgaId' })
  militarTitular: Militar | null;

  /** Quem rendeu o serviço no meio, quando houve rendição. */
  @ManyToOne(() => Militar, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'militarRendicaoId' })
  militarQueRendeu: Militar | null;

  @ManyToOne(() => Posto, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'postoId' })
  posto: Posto;

  @CreateDateColumn()
  criadoEm: Date;

  @UpdateDateColumn()
  atualizadoEm: Date;
}

/**
 * Retrato publicado (requisito 23): é o que o usuário comum vê na porta 80.
 * Só muda quando o brigada clica em "Aplicar atualização da escala".
 */
@Entity('escalacao_publicada')
export class EscalacaoPublicada extends EscalacaoBase {
  @ManyToOne(() => Funcao, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'funcaoId' })
  funcao: Funcao;

  @ManyToOne(() => Militar, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'militarId' })
  militar: Militar | null;

  /** O titular, quando a vaga veio de troca. */
  @ManyToOne(() => Militar, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'militarFolgaId' })
  militarTitular: Militar | null;

  /** Quem rendeu o serviço no meio — a tropa precisa ver os dois nomes. */
  @ManyToOne(() => Militar, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'militarRendicaoId' })
  militarQueRendeu: Militar | null;

  @ManyToOne(() => Posto, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'postoId' })
  posto: Posto;

  @Column({ type: 'datetime', nullable: true })
  publicadoEm: Date | null;
}
