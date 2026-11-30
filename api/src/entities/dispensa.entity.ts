import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { dataTransformer } from '../common/date-utils';
import { Militar } from './militar.entity';

/**
 * Período em que o militar não pode ser escalado (requisitos 6 e 14).
 * A interface aceita data inicial + nº de dias OU data inicial + data final;
 * em ambos os casos grava-se `dataFim` resolvida.
 */
@Entity('dispensa')
export class Dispensa {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int' })
  militarId: number;

  @ManyToOne(() => Militar, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'militarId' })
  militar: Militar;

  @Column({ type: 'date', transformer: dataTransformer })
  dataInicio: string;

  @Column({ type: 'date', transformer: dataTransformer })
  dataFim: string;

  @Column({ type: 'varchar', length: 160, default: '' })
  motivo: string;

  /**
   * Ao voltar, o militar tem de se apresentar antes de entrar em escala. A
   * apresentação só acontece em dia de expediente e ele ainda não concorre
   * nesse dia — concorre no seguinte. Férias de terça a sexta: apresenta na
   * segunda, volta à escala na terça.
   */
  @Column({ type: 'boolean', default: false })
  aguardaApresentacao: boolean;

  /**
   * Ele também não tira serviço na **véspera** da retirada.
   *
   * É o caso de quem viaja no dia anterior, ou de quem sai de madrugada: a
   * dispensa começa no dia tal, mas na noite anterior ele já não pode pegar
   * serviço. O par deste campo é `aguardaApresentacao`, que faz o mesmo na
   * volta — e a planilha pinta os dois de verde.
   */
  @Column({ type: 'boolean', default: false })
  dispensaDiaAnterior: boolean;
}
