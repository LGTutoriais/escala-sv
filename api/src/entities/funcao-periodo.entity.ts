import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { dataTransformer } from '../common/date-utils';
import { Funcao } from './funcao.entity';

/** `SUSPENSO`: não ocorre no período. `SOMENTE`: ocorre só dentro dele. */
export const TIPOS_PERIODO = ['SUSPENSO', 'SOMENTE'] as const;
export type TipoPeriodo = (typeof TIPOS_PERIODO)[number];

/**
 * Período que liga ou desliga um serviço.
 *
 * Dois casos reais do batalhão, que o modelo de "dias marcados" não cobria bem:
 *
 * - **SUSPENSO** — o serviço existe, mas não acontece de tal dia a tal dia
 *   (efetivo em operação, reforma do alojamento, férias coletivas).
 * - **SOMENTE** — o serviço só existe em certas épocas. O Auxiliar do Cabo da
 *   Guarda, por exemplo, só é escalado em época de curso: em vez de marcar dia
 *   por dia, o brigada informa o período do curso.
 *
 * Os dias marcados continuam servindo para o serviço que cai em datas soltas,
 * como o externo. Os dois conviv em: ver `ocorreNoDia` no planejador.
 */
@Entity('funcao_periodo')
@Index('idx_funcao_periodo_funcao', ['funcaoId'])
export class FuncaoPeriodo {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  funcaoId: number;

  @ManyToOne(() => Funcao, (f) => f.periodos, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'funcaoId' })
  funcao: Funcao;

  @Column({ type: 'varchar', length: 10, default: 'SUSPENSO' })
  tipo: TipoPeriodo;

  @Column({ type: 'date', transformer: dataTransformer })
  dataInicio: string;

  @Column({ type: 'date', transformer: dataTransformer })
  dataFim: string;

  @Column({ type: 'varchar', length: 160, default: '' })
  motivo: string;
}
