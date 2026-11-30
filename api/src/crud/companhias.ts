import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { JwtAuthGuard, PapeisGuard, PermissoesGuard } from '../auth/guards';
import { Permite } from '../auth/usuario-atual';
import { mesmaCompanhia } from '../common/texto';
import { Companhia, FuncaoVaga, Militar, Usuario } from '../entities';
import { CompanhiaDto, OrdemDto } from './dto';

@Injectable()
export class CompanhiasService {
  constructor(
    @InjectRepository(Companhia) private readonly repo: Repository<Companhia>,
    @InjectRepository(Militar) private readonly militares: Repository<Militar>,
    @InjectRepository(FuncaoVaga) private readonly vagas: Repository<FuncaoVaga>,
    @InjectRepository(Usuario) private readonly usuarios: Repository<Usuario>,
    private readonly ds: DataSource,
  ) {}

  /** A lista, com quantos militares e quantas vagas dependem de cada uma. */
  async listar() {
    const [companhias, militares, vagas] = await Promise.all([
      this.repo.find({ order: { ordem: 'ASC', id: 'ASC' } }),
      this.militares.find({ select: { id: true, companhia: true, ativo: true } }),
      this.vagas.find({ select: { id: true, companhia: true } }),
    ]);
    return companhias.map((c) => ({
      ...c,
      militares: militares.filter((m) => m.ativo && mesmaCompanhia(m.companhia, c.nome)).length,
      vagas: vagas.filter((v) => mesmaCompanhia(v.companhia ?? '', c.nome)).length,
    }));
  }

  private limpar(nome: string): string {
    const limpo = nome.trim().replace(/\s+/g, ' ');
    if (!limpo) throw new BadRequestException('Informe o nome da companhia');
    return limpo;
  }

  private async homonima(nome: string, exceto?: number) {
    const todas = await this.repo.find();
    return todas.find((c) => c.id !== exceto && mesmaCompanhia(c.nome, nome));
  }

  async criar(dto: CompanhiaDto) {
    const nome = this.limpar(dto.nome);
    const igual = await this.homonima(nome);
    if (igual) throw new BadRequestException(`Já existe a companhia "${igual.nome}"`);
    const bruto = await this.repo
      .createQueryBuilder('c')
      .select('MAX(c.ordem)', 'max')
      .getRawOne<{ max: number | null }>();
    return this.repo.save(
      this.repo.create({ nome, ordem: (bruto?.max ?? 0) + 1, ativo: dto.ativo ?? true }),
    );
  }

  /**
   * Renomear arrasta o nome para onde ele estiver gravado.
   *
   * Militar, vaga e usuário guardam o nome, não o id — mudar só aqui deixaria
   * o militar numa companhia que não existe mais, a vaga sem ninguém elegível e
   * o sargenteante sem acesso, sem nenhum erro aparecer na tela.
   */
  async atualizar(id: number, dto: CompanhiaDto) {
    const companhia = await this.repo.findOne({ where: { id } });
    if (!companhia) throw new NotFoundException('Companhia não encontrada');
    const nome = this.limpar(dto.nome);
    const igual = await this.homonima(nome, id);
    if (igual) throw new BadRequestException(`Já existe a companhia "${igual.nome}"`);

    const antigo = companhia.nome;
    await this.ds.transaction(async (m) => {
      await m.update(Companhia, id, { nome, ativo: dto.ativo ?? companhia.ativo });
      if (antigo === nome) return;
      for (const militar of await m.find(Militar, {})) {
        if (mesmaCompanhia(militar.companhia, antigo)) {
          await m.update(Militar, militar.id, { companhia: nome });
        }
      }
      for (const vaga of await m.find(FuncaoVaga, {})) {
        if (mesmaCompanhia(vaga.companhia ?? '', antigo)) {
          await m.update(FuncaoVaga, vaga.id, { companhia: nome });
        }
      }
      for (const usuario of await m.find(Usuario, {})) {
        const lista = usuario.companhias ?? [];
        if (!lista.some((c) => mesmaCompanhia(c, antigo))) continue;
        await m.update(Usuario, usuario.id, {
          companhias: lista.map((c) => (mesmaCompanhia(c, antigo) ? nome : c)),
        });
      }
    });
    return this.repo.findOne({ where: { id } });
  }

  /**
   * Remover só vale quando nada aponta para ela. O caminho para "não uso mais"
   * é desativar: o histórico de quem serviu por ela continua fazendo sentido.
   */
  async remover(id: number) {
    const companhia = await this.repo.findOne({ where: { id } });
    if (!companhia) throw new NotFoundException('Companhia não encontrada');
    const militares = (await this.militares.find({ select: { companhia: true, ativo: true } }))
      .filter((m) => m.ativo && mesmaCompanhia(m.companhia, companhia.nome)).length;
    const vagas = (await this.vagas.find({ select: { companhia: true } }))
      .filter((v) => mesmaCompanhia(v.companhia ?? '', companhia.nome)).length;
    if (militares || vagas) {
      const partes = [
        militares ? `${militares} militar(es)` : '',
        vagas ? `${vagas} vaga(s) de serviço` : '',
      ].filter(Boolean);
      throw new BadRequestException(
        `"${companhia.nome}" ainda tem ${partes.join(' e ')}. Transfira-os ou desative a companhia em vez de removê-la.`,
      );
    }
    await this.repo.delete(id);
    return { ok: true };
  }

  async reordenar(ids: number[]) {
    await this.ds.transaction(async (m) => {
      for (const [indice, id] of ids.entries()) {
        await m.update(Companhia, id, { ordem: indice + 1 });
      }
    });
    return this.listar();
  }

  /**
   * O nome como está no cadastro, sem criar nada.
   *
   * Serve à prévia da importação de CSV, que não pode gravar: ela mostra o que
   * *vai* acontecer, e cadastrar companhia ali deixaria rastro de uma operação
   * que o brigada ainda pode cancelar.
   */
  async nomeCanonico(bruto: string): Promise<string> {
    const limpo = bruto.trim().replace(/\s+/g, ' ');
    if (!limpo) return '';
    return (await this.homonima(limpo))?.nome ?? limpo;
  }

  /**
   * Garante que o nome existe no cadastro, criando se preciso.
   *
   * A importação de CSV usa isto: o brigada manda a planilha com a coluna
   * Companhia preenchida, e seria trabalho inútil obrigá-lo a cadastrar
   * antes, uma por uma, as que já estão no arquivo.
   */
  async garantir(nome: string): Promise<string> {
    const limpo = nome.trim().replace(/\s+/g, ' ');
    if (!limpo) return '';
    const existente = await this.homonima(limpo);
    if (existente) return existente.nome;
    const criada = await this.criar({ nome: limpo });
    return criada.nome;
  }
}

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Controller('companhias')
export class CompanhiasController {
  constructor(private readonly svc: CompanhiasService) {}

  @Get()
  listar() {
    return this.svc.listar();
  }

  @Permite('COMPANHIAS')
  @Post()
  criar(@Body() dto: CompanhiaDto) {
    return this.svc.criar(dto);
  }

  @Permite('COMPANHIAS')
  @Put('ordem')
  reordenar(@Body() dto: OrdemDto) {
    return this.svc.reordenar(dto.ids);
  }

  @Permite('COMPANHIAS')
  @Put(':id')
  atualizar(@Param('id', ParseIntPipe) id: number, @Body() dto: CompanhiaDto) {
    return this.svc.atualizar(id, dto);
  }

  @Permite('COMPANHIAS')
  @Delete(':id')
  remover(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remover(id);
  }
}
