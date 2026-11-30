import { Column, Entity, Index, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Militar } from './militar.entity';

/**
 * Posto ou graduação (3º Sgt, Cb, Sd EP, Sd EV...).
 * `ordem` é a hierarquia: 1 = mais alto. Reordenável por arrasto (requisito 20).
 */
@Entity('posto')
export class Posto {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 80, unique: true })
  nome: string;

  @Column({ type: 'varchar', length: 20 })
  abreviacao: string;

  @Index()
  @Column({ type: 'int', default: 0 })
  ordem: number;

  @Column({ type: 'boolean', default: true })
  ativo: boolean;

  /**
   * Só o gerente da escala mexe em militar desta graduação.
   *
   * De cabo para cima é dele: o sargenteante responde pelos soldados da
   * companhia e **pede** o resto. Fica na graduação, e não numa lista de siglas
   * no código, porque a hierarquia é cadastro — graduação nova nasce restrita,
   * que é o lado seguro de errar.
   */
  @Column({ type: 'boolean', default: true })
  soGerenteEdita: boolean;

  @OneToMany(() => Militar, (m) => m.posto)
  militares: Militar[];
}
