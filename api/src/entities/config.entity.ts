import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Parâmetros gerais, em chave/valor para não exigir migração a cada ajuste. */
@Entity('config')
export class Config {
  @PrimaryColumn({ type: 'varchar', length: 60 })
  chave: string;

  @Column({ type: 'varchar', length: 255 })
  valor: string;
}
