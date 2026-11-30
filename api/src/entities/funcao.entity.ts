import { Column, Entity, Index, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { PreferenciaAntiguidade, SecaoBI, SistemaFuncao } from '../common/enums';
import { FuncaoDia } from './funcao-dia.entity';
import { FuncaoPeriodo } from './funcao-periodo.entity';
import { FuncaoVaga } from './funcao-vaga.entity';

/**
 * Função de serviço (Comandante da Guarda, Sargento de Dia, Sentinela...).
 * `sistema` define se a função segue preta/vermelha ou é corrida (requisito 17).
 * `ordem` é a hierarquia entre funções, usada na ordem de preenchimento.
 */
@Entity('funcao')
export class Funcao {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 100, unique: true })
  nome: string;

  @Column({ type: 'varchar', length: 30, default: 'PRETA_VERMELHA' })
  sistema: SistemaFuncao;

  @Index()
  @Column({ type: 'int', default: 0 })
  ordem: number;

  /** Só militares com habilitação para dirigir concorrem (p. ex. Motorista de Dia). */
  @Column({ type: 'boolean', default: false })
  exigeHabilitacao: boolean;

  /**
   * Requisito 28: dentro do conjunto que já está de serviço no dia, esta função
   * puxa o mais antigo (motorista, plantão) ou sobra para os mais modernos
   * (sentinela). A folga continua sendo quem decide se o militar entra ou não.
   */
  @Column({ type: 'varchar', length: 20, default: 'INDIFERENTE' })
  preferenciaAntiguidade: PreferenciaAntiguidade;

  /**
   * Dias livres exigidos entre serviços SÓ nesta função. Nulo usa o valor geral
   * dos parâmetros. Serve para a função que, por falta de efetivo próprio,
   * precisa rodar com 1 dia de intervalo sem afrouxar as demais.
   */
  @Column({ type: 'int', nullable: true })
  intervaloMinimo: number | null;

  /**
   * Hierarquia de serviço: quem tira esta função tem de ser mais antigo que
   * quem tira a função apontada, no mesmo dia.
   *
   * O Sargento de Dia comanda o Comandante da Guarda e o Cabo de Dia comanda o
   * Cabo da Guarda — a geração respeita, e a conferência avisa quando um
   * lançamento à mão ou uma troca inverte a ordem.
   */
  @Column({ type: 'int', nullable: true })
  maisAntigoQueFuncaoId: number | null;

  /**
   * Função que participa do sistema de folga. Com `false` (caso do Anotador),
   * ela sai inteira da automação: não é gerada automaticamente, não zera a
   * folga de ninguém e não conta para o intervalo entre serviços. O militar
   * continua sem poder acumular dois serviços no mesmo dia.
   */
  @Column({ type: 'boolean', default: true })
  contaFolga: boolean;

  // ------------------------------------------------- publicação no Boletim

  /**
   * Como a função é nomeada no Boletim Interno, que raramente coincide com o
   * nome usado na escala: "Comandante da Guarda" sai como "Cmt Gd da OM".
   * Vazio usa o próprio nome da função.
   */
  @Column({ type: 'varchar', length: 120, default: '' })
  rotuloBI: string;

  /** Seção do boletim: EXTERNA, INTERNA, ou OCULTA para não publicar. */
  @Column({ type: 'varchar', length: 20, default: 'INTERNA' })
  secaoBI: SecaoBI;

  /**
   * Publica a linha mesmo sem ninguém escalado — é o caso dos serviços de
   * sobreaviso, que aparecem no boletim com o campo em branco.
   */
  @Column({ type: 'boolean', default: false })
  mostrarVazioBI: boolean;

  /** Ordem dentro do boletim, independente da ordem de preenchimento da escala. */
  @Column({ type: 'int', default: 0 })
  ordemBI: number;

  /**
   * Como a função é nomeada na Previsão de Escala — o documento semanal que o
   * sargenteante assina. Os nomes não são os mesmos do Boletim: a sentinela é
   * "Gd Qtl" na previsão e "Gd da OM" no boletim.
   */
  @Column({ type: 'varchar', length: 120, default: '' })
  rotuloPrevisao: string;

  /** Ordem das linhas na Previsão, que também difere da do Boletim. */
  @Column({ type: 'int', default: 0 })
  ordemPrevisao: number;

  /** `false` tira a função da Previsão (sem deixar de existir na escala). */
  @Column({ type: 'boolean', default: true })
  naPrevisao: boolean;

  @Column({ type: 'boolean', default: true })
  ativo: boolean;

  /**
   * `true` faz a função ocorrer só nas datas listadas em `dias` — é o caso do
   * serviço externo, que cai em poucos dias do mês. Lista vazia com isto
   * ligado significa que a função não ocorre em dia nenhum.
   */
  @Column({ type: 'boolean', default: false })
  somenteDiasMarcados: boolean;

  @OneToMany(() => FuncaoVaga, (v) => v.funcao)
  vagas: FuncaoVaga[];

  @OneToMany(() => FuncaoDia, (d) => d.funcao)
  dias: FuncaoDia[];

  /** Períodos que ligam ou desligam o serviço. Ver FuncaoPeriodo. */
  @OneToMany(() => FuncaoPeriodo, (p) => p.funcao)
  periodos: FuncaoPeriodo[];
}
