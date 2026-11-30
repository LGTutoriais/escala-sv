import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { dataTransformer } from '../common/date-utils';
import { TipoEscala } from '../common/enums';
import { Funcao } from './funcao.entity';
import { Militar } from './militar.entity';
import { Posto } from './posto.entity';

/** `PROIBE` tira da disputa; `PERMITE` acrescenta quem não entraria. */
export const TIPOS_ALTERACAO = ['PROIBE', 'PERMITE'] as const;
export type TipoAlteracao = (typeof TIPOS_ALTERACAO)[number];

/**
 * Alteração excepcional na disputa por um serviço, com prazo.
 *
 * O padrão do sistema é: todo militar ativo concorre a todos os serviços que o
 * posto dele prevê, na preta e na vermelha, em qualquer dia da semana. Esta
 * tabela é o lugar das exceções, que na prática são frequentes:
 *
 * - **PROIBE** — o militar em curso de segunda a quinta não concorre nesses
 *   dias; quem está de serviço em outra organização não concorre na vermelha;
 *   um militar deixa de tirar sentinela por dois meses.
 * - **PERMITE** — falta cabo no Natal e os **soldados** passam a tirar Cabo de
 *   Dia; ou um militar nominado cobre um serviço que o posto dele não prevê.
 *
 * O alcance é por militar OU por posto inteiro — é a diferença entre "o Sd
 * SILVA cobre o Cabo de Dia" e "os soldados passam a tirar Cabo de Dia". E os
 * filtros (serviço, escala, dia da semana) só restringem quando preenchidos:
 * em branco significa "todos".
 */
@Entity('alteracao_excepcional')
@Index('idx_alteracao_militar', ['militarId'])
@Index('idx_alteracao_posto', ['postoId'])
export class AlteracaoExcepcional {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 10, default: 'PROIBE' })
  tipo: TipoAlteracao;

  /** Alcance nominal. Exclusivo com `postoId`. */
  @Column({ type: 'int', nullable: true })
  militarId: number | null;

  @ManyToOne(() => Militar, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'militarId' })
  militar: Militar | null;

  /** Alcance por posto: vale para todos os militares dele. */
  @Column({ type: 'int', nullable: true })
  postoId: number | null;

  @ManyToOne(() => Posto, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'postoId' })
  posto: Posto | null;

  /** Serviço afetado. Nulo = todos os serviços. */
  @Column({ type: 'int', nullable: true })
  funcaoId: number | null;

  @ManyToOne(() => Funcao, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'funcaoId' })
  funcao: Funcao | null;

  /** Escalas afetadas. Vazio = todas (preta, vermelha e corrida). */
  @Column({ type: 'simple-array', nullable: true })
  escalas: TipoEscala[] | null;

  /**
   * Dias da semana afetados, 0 = domingo. Vazio = todos.
   *
   * O transformer é obrigatório: `simple-array` devolve sempre `string[]`, e
   * sem converter de volta a comparação com o dia da semana (um número) dava
   * sempre falso — a restrição ficava gravada e sem efeito nenhum.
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

  @Column({ type: 'date', transformer: dataTransformer })
  dataInicio: string;

  /** Nulo = sem prazo, vale de `dataInicio` em diante. */
  @Column({ type: 'date', nullable: true, transformer: dataTransformer })
  dataFim: string | null;

  @Column({ type: 'varchar', length: 160, default: '' })
  motivo: string;
}
