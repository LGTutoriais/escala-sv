import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { dataTransformer } from '../common/date-utils';
import { Funcao } from './funcao.entity';

/**
 * Dia em que uma função de ocorrência eventual acontece.
 *
 * Serviço externo (Sup Dia Gu, SV Enf /H Mil e afins) cai em poucas datas
 * do mês. Deixar o sistema escalar todo dia e o brigada apagar o resto é
 * trabalho inútil e enche a escala de gente que não vai servir, então essas
 * funções declaram os dias em que ocorrem e só nesses dias são preenchidas.
 *
 * O índice próprio em `funcaoId` é de propósito: sem ele o MySQL apoiaria a
 * chave estrangeira na unique composta, e uma mudança futura nessa unique
 * esbarraria em ER_DROP_INDEX_FK (foi o que travou a migração das vagas).
 */
@Entity('funcao_dia')
@Unique('uq_funcao_dia', ['funcaoId', 'data'])
@Index('idx_funcao_dia_funcao', ['funcaoId'])
export class FuncaoDia {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  funcaoId: number;

  @ManyToOne(() => Funcao, (f) => f.dias, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'funcaoId' })
  funcao: Funcao;

  @Column({ type: 'date', transformer: dataTransformer })
  data: string;
}
