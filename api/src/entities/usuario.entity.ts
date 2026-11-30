import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Papel } from '../common/enums';
import type { Permissao } from '../common/permissoes';
import { Funcao } from './funcao.entity';

/**
 * Requisito 25: além do brigada (ADMIN), sargenteantes (OPERADOR) recebem
 * permissão para editar apenas certas funções de serviço.
 */
@Entity('usuario')
export class Usuario {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 60, unique: true })
  login: string;

  @Column({ type: 'varchar', length: 120 })
  nome: string;

  @Column({ type: 'varchar', length: 255, select: false })
  senhaHash: string;

  @Column({ type: 'varchar', length: 20, default: 'OPERADOR' })
  papel: Papel;

  /** Rótulo livre da OM/companhia do usuário, p. ex. "1ª 1ª Cia". */
  @Column({ type: 'varchar', length: 80, default: '' })
  secao: string;

  /**
   * Companhias cujas vagas este usuário pode editar. Lista vazia significa que
   * ele mexe em qualquer vaga das funções liberadas para ele — é o
   * comportamento de quem não trabalha com divisão por companhia.
   */
  @Column({ type: 'simple-json', nullable: true })
  companhias: string[] | null;

  /**
   * O que este usuário pode usar na aplicação. Nulo ou vazio significa o
   * padrão do operador (ver common/permissoes.ts) — e não "nada liberado", para
   * uma atualização não tirar acesso de quem já estava trabalhando. O gerente
   * usa tudo, qualquer que seja o conteúdo desta coluna.
   */
  @Column({ type: 'simple-json', nullable: true })
  permissoes: Permissao[] | null;

  @Column({ type: 'boolean', default: true })
  ativo: boolean;

  @ManyToMany(() => Funcao, { cascade: false })
  @JoinTable({
    name: 'usuario_funcao',
    joinColumn: { name: 'usuarioId' },
    inverseJoinColumn: { name: 'funcaoId' },
  })
  funcoes: Funcao[];

  @CreateDateColumn()
  criadoEm: Date;
}

/** Requisito 25: canal para o sargenteante pedir alteração que não pode fazer. */
@Entity('solicitacao')
export class Solicitacao {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  usuarioId: number;

  @ManyToOne(() => Usuario, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'usuarioId' })
  usuario: Usuario;

  @Column({ type: 'date', nullable: true })
  dataServico: string | null;

  @Column({ type: 'int', nullable: true })
  funcaoId: number | null;

  @ManyToOne(() => Funcao, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'funcaoId' })
  funcao: Funcao | null;

  @Column({ type: 'text' })
  descricao: string;

  @Column({ type: 'varchar', length: 20, default: 'ABERTA' })
  status: string;

  @Column({ type: 'text', nullable: true })
  resposta: string | null;

  /**
   * Quando o gerente marcou como lida.
   *
   * Separa "ainda não vi" de "vi e vou resolver": sem isso, a caixa de
   * pendentes ficava cheia de coisa já vista e o que era novo se perdia no
   * meio. Nulo = não lida.
   */
  @Column({ type: 'datetime', nullable: true })
  lidaEm: Date | null;

  @CreateDateColumn()
  criadoEm: Date;

  @Column({ type: 'datetime', nullable: true })
  respondidoEm: Date | null;
}
