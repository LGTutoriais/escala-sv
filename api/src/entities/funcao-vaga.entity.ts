import {
  Column,
  Entity,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Funcao } from './funcao.entity';
import { Posto } from './posto.entity';

/**
 * Quantas pessoas entram por dia numa função, e quais postos podem preencher.
 *
 * A quantidade é da função, não do posto: a sentinela é sempre 9, e quem tira
 * pode ser Sd EV num mês e Sd EP noutro. Por isso os postos elegíveis são uma
 * lista — marcando os dois, o sistema escolhe pela folga entre eles; marcando
 * um só, a vaga fica restrita a ele naquele período.
 *
 * Uma mesma função pode ter mais de uma linha, para repartir por companhia
 * responsável ou para exigir composição mista (1 Sgt mais 2 Cb, por exemplo).
 */
@Entity('funcao_vaga')
export class FuncaoVaga {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  funcaoId: number;

  @ManyToOne(() => Funcao, (f) => f.vagas, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'funcaoId' })
  funcao: Funcao;

  /**
   * Coluna do modelo antigo, quando a vaga era de um posto só. Fica aqui para
   * a migração de quem já tinha vagas cadastradas conseguir lê-la; o sistema
   * não a usa mais.
   */
  @Column({ type: 'int', nullable: true })
  postoId: number | null;

  /** Postos que podem preencher esta vaga. Vazio = nenhum militar concorre. */
  @ManyToMany(() => Posto, { eager: true })
  @JoinTable({
    name: 'funcao_vaga_posto',
    joinColumn: { name: 'vagaId' },
    inverseJoinColumn: { name: 'postoId' },
  })
  postos: Posto[];

  @Column({ type: 'int', default: 0 })
  qtdPreta: number;

  @Column({ type: 'int', default: 0 })
  qtdVermelha: number;

  @Column({ type: 'int', default: 0 })
  qtdCorrida: number;

  /**
   * Dias da semana em que esta linha vale, 0 = domingo. Nulo/vazio = todos.
   *
   * É o que deixa a divisão por companhia mudar de um dia para o outro — "a Cia
   * Com na segunda, quarta e sexta; a 2ª Cia na terça e quinta" —, que por tipo de
   * dia não dava: toda preta tinha a mesma cota.
   *
   * O transformer é obrigatório: `simple-array` devolve sempre `string[]`, e sem
   * converter de volta a comparação com o dia da semana (um número) dá sempre
   * falso — a restrição ficaria gravada e sem efeito nenhum. Já aconteceu aqui,
   * em `alteracao.diasSemana`.
   */
  @Column({
    type: 'simple-array',
    nullable: true,
    transformer: {
      to: (v: number[] | null) => v,
      from: (v: string[] | null) => (v ? v.map(Number).filter((n) => !Number.isNaN(n)) : null),
    },
  })
  diasSemana: number[] | null;

  /**
   * Quantidade dos dias declarados em `diasSemana`, qualquer que seja o tipo do
   * dia. Nulo faz a linha cair nas quantidades por tipo acima, que é como a
   * aplicação funcionava antes de existir cota por dia da semana.
   *
   * Os dois modos convivem de propósito. Por **tipo** a cota segue o calendário,
   * então feriado no meio da semana puxa a cota de dia sem expediente sozinho.
   * Por **dia da semana** a cota é do dia escolhido, e o feriado é tratado por
   * exceção de data — que é mais trabalho, mas é o único jeito de repartir
   * companhia por dia.
   */
  @Column({ type: 'int', nullable: true })
  qtd: number | null;

  /**
   * Companhia responsável por esta vaga. Vazio = qualquer um concorre.
   * Preenchido, só militares daquela companhia entram nela, e só o sargenteante
   * dela pode mexer — é o "2 a cargo da 2ª Cia e 3 a cargo da 1ª Cia".
   */
  @Column({ type: 'varchar', length: 80, default: '' })
  companhia: string;

  /**
   * Rótulo opcional para distinguir duas linhas da mesma função na tela, como
   * "graduado" e "praças". Não aparece para a tropa.
   */
  @Column({ type: 'varchar', length: 60, default: '' })
  rotulo: string;
}
