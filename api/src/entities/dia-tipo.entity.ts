import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { dataTransformer } from '../common/date-utils';
import { TipoEscala } from '../common/enums';

/**
 * Exceção ao calendário padrão (requisitos 4 e 15). Sem registro aqui, dia de
 * semana é PRETA e sábado/domingo é VERMELHA. Com registro, vale o `tipo`:
 * uma quarta pode virar VERMELHA (feriado) ou um sábado virar PRETA.
 */
@Entity('dia_tipo')
export class DiaTipo {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'date', unique: true, transformer: dataTransformer })
  data: string;

  @Column({ type: 'varchar', length: 20 })
  tipo: TipoEscala;

  @Column({ type: 'varchar', length: 120, default: '' })
  descricao: string;
}
