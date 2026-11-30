import { Column, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { dataTransformer } from '../common/date-utils';

/**
 * Exceção de cota num dia específico: "no dia 12, a 2ª Cia não põe ninguém e a
 * 1ª Cia põe 6".
 *
 * É o par da cota por dia da semana. O padrão semanal resolve a rotina; esta
 * tabela resolve o dia que fugiu dela — exercício, instrução, feriado no meio da
 * semana — sem obrigar o brigada a desmontar o padrão e remontar depois.
 *
 * A chave é **função + companhia + data**, não o id da vaga: `definirVagas`
 * apaga e recria todas as linhas da função a cada gravação, então um id de vaga
 * não sobrevive a uma edição das cotas. Amarrar a exceção a ele faria as
 * exceções desaparecerem calado no primeiro salvamento.
 */
@Entity('vaga_excecao')
@Unique('uq_vaga_excecao', ['funcaoId', 'companhia', 'data'])
export class VagaExcecao {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int' })
  funcaoId: number;

  /** Companhia a que a exceção se aplica. Vazio = a linha "qualquer companhia". */
  @Column({ type: 'varchar', length: 80, default: '' })
  companhia: string;

  @Index()
  @Column({ type: 'date', transformer: dataTransformer })
  data: string;

  /** Quantos naquele dia. Zero é válido e significa "esta companhia não põe ninguém". */
  @Column({ type: 'int' })
  qtd: number;

  @Column({ type: 'varchar', length: 160, default: '' })
  motivo: string;
}
