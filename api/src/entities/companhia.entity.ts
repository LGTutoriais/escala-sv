import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * As companhias do batalhão.
 *
 * Antes isto não existia: a companhia de cada militar era texto livre, vindo da
 * importação de CSV, e as listas da tela eram montadas a partir dos militares
 * já cadastrados. Dava um laço — para pôr o primeiro militar numa companhia
 * nova, era preciso digitar o nome exatamente igual em todo lugar, e um acento
 * trocado criava uma companhia paralela que não casava com a vaga.
 *
 * O cadastro é a lista canônica: o militar é designado a uma delas, a vaga é "a
 * cargo de" uma delas e o sargenteante responde por uma ou mais.
 *
 * O vínculo continua sendo pelo **nome**, não por id, porque é o nome que está
 * gravado em `militar.companhia`, em `funcao_vaga.companhia` e na lista do
 * usuário. Renomear, então, propaga nos três — ver `CompanhiasService`.
 */
@Entity('companhia')
export class Companhia {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 80, unique: true })
  nome: string;

  /** Ordem de exibição nas listas; o brigada arrasta para acertar. */
  @Column({ type: 'int', default: 0 })
  ordem: number;

  @Column({ type: 'boolean', default: true })
  ativo: boolean;
}
