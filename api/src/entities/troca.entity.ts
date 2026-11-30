import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Escalacao } from './escalacao.entity';
import { Militar } from './militar.entity';
import { Usuario } from './usuario.entity';

export const STATUS_TROCA = [
  'PENDENTE',
  /** O outro lado aceitou; falta o aceite final do gerente. */
  'AGUARDANDO_GERENTE',
  'ACEITA',
  'RECUSADA',
  'CANCELADA',
] as const;
export type StatusTroca = (typeof STATUS_TROCA)[number];

/**
 * Os dois tipos de troca que a escala conhece.
 *
 * `SIMPLES`: um militar assume o serviço de outro. Um serviço, dois militares —
 * quem aparece na tabela é quem vai tirar, e a folga continua contando para o
 * titular.
 *
 * `DIRETA`: dois militares escalados em dias diferentes trocam de lugar. Dois
 * serviços, e a folga de cada um fica onde estava.
 */
export const TIPOS_TROCA = ['SIMPLES', 'DIRETA'] as const;
export type TipoTroca = (typeof TIPOS_TROCA)[number];

/**
 * Pedido de troca entre dois serviços já escalados.
 *
 * Existe porque os dois serviços podem ser de companhias diferentes: quem
 * propõe responde por um lado, e a troca só vale depois que o responsável pelo
 * outro lado aceitar. Quando o mesmo usuário responde pelos dois lados (o
 * brigada, ou um sargenteante trocando dentro da própria companhia), ela é
 * aplicada na hora.
 */
@Entity('troca_servico')
export class TrocaServico {
  @PrimaryGeneratedColumn()
  id: number;

  /** Serviço de quem propôs. */
  @Index()
  @Column({ type: 'int' })
  escalacaoAId: number;

  @ManyToOne(() => Escalacao, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'escalacaoAId' })
  escalacaoA: Escalacao;

  /**
   * Serviço do outro militar. Só na troca **direta**: na simples existe um
   * serviço só, e quem entra está em `militarEntraId`.
   */
  @Index()
  @Column({ type: 'int', nullable: true })
  escalacaoBId: number | null;

  @ManyToOne(() => Escalacao, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'escalacaoBId' })
  escalacaoB: Escalacao | null;

  @Column({ type: 'varchar', length: 10, default: 'DIRETA' })
  tipo: TipoTroca;

  /**
   * Quem assume o serviço, na troca **simples**. A folga fica com o titular,
   * que é quem já estava escalado em `escalacaoA`.
   */
  @Index()
  @Column({ type: 'int', nullable: true })
  militarEntraId: number | null;

  @ManyToOne(() => Militar, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'militarEntraId' })
  militarEntra: Militar | null;

  /**
   * Aceite do responsável pelo outro lado, quando ele não é o gerente.
   *
   * O pedido sobe para o gerente **com os dois aceites**: o de quem propôs e o
   * do responsável pela outra companhia. É o que o brigada confirma no fim.
   */
  @Column({ type: 'int', nullable: true })
  aceiteOutroPorId: number | null;

  @ManyToOne(() => Usuario, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'aceiteOutroPorId' })
  aceiteOutroPor: Usuario | null;

  @Column({ type: 'datetime', nullable: true })
  aceiteOutroEm: Date | null;

  /**
   * `true` mantém a folga de cada um onde estava: só os nomes trocam de lugar
   * na tabela. `false` faz a folga acompanhar quem de fato vai tirar o serviço.
   */
  @Column({ type: 'boolean', default: true })
  manterFolga: boolean;

  @Column({ type: 'text' })
  justificativa: string;

  @Column({ type: 'varchar', length: 20, default: 'PENDENTE' })
  status: StatusTroca;

  @Column({ type: 'int' })
  solicitanteId: number;

  @ManyToOne(() => Usuario, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'solicitanteId' })
  solicitante: Usuario;

  @Column({ type: 'int', nullable: true })
  respondidoPorId: number | null;

  @ManyToOne(() => Usuario, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'respondidoPorId' })
  respondidoPor: Usuario | null;

  @Column({ type: 'text', nullable: true })
  resposta: string | null;

  /** Retrato de quem estava em cada lado quando a troca foi pedida. */
  @Column({ type: 'varchar', length: 160, default: '' })
  resumo: string;

  @CreateDateColumn()
  criadoEm: Date;

  @Column({ type: 'datetime', nullable: true })
  respondidoEm: Date | null;
}
