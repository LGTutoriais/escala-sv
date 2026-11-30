import {
  BadRequestException,
  ForbiddenException,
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
import {
  Permite,
  Usuario as UsuarioAtualDecorator,
  UsuarioAtual,
} from '../auth/usuario-atual';
import { Militar, Posto } from '../entities';
import { OrdemDto, PostoDto } from './dto';

@Injectable()
export class PostosService {
  constructor(
    @InjectRepository(Posto) private readonly repo: Repository<Posto>,
    @InjectRepository(Militar) private readonly militares: Repository<Militar>,
    private readonly ds: DataSource,
  ) {}

  listar() {
    return this.repo.find({ order: { ordem: 'ASC', id: 'ASC' } });
  }

  /**
   * Quem pode mexer no "só o gerente altera".
   *
   * É a chave da hierarquia: um operador com Postos liberado destravaria as
   * graduações de cabo para cima e passaria a editar o que não é dele. Decisão
   * do gerente, então.
   */
  private conferirGraduacao(dto: PostoDto, usuario: UsuarioAtual, atual?: Posto) {
    if (usuario.papel === 'ADMIN') return;
    const pedido = dto.soGerenteEdita ?? atual?.soGerenteEdita ?? true;
    const agora = atual?.soGerenteEdita ?? true;
    if (pedido !== agora) {
      throw new ForbiddenException(
        'Só o gerente da escala define quais graduações o sargenteante pode alterar.',
      );
    }
  }

  async criar(dto: PostoDto, usuario: UsuarioAtual) {
    this.conferirGraduacao(dto, usuario);
    const existente = await this.repo.findOne({ where: { nome: dto.nome } });
    if (existente) throw new BadRequestException(`Já existe o posto "${dto.nome}"`);
    const bruto = await this.repo
      .createQueryBuilder('p')
      .select('MAX(p.ordem)', 'max')
      .getRawOne<{ max: number | null }>();
    const max = bruto?.max ?? 0;
    return this.repo.save(
      this.repo.create({ ...dto, ordem: max + 1, ativo: dto.ativo ?? true }),
    );
  }

  async atualizar(id: number, dto: PostoDto, usuario: UsuarioAtual) {
    const posto = await this.repo.findOne({ where: { id } });
    if (!posto) throw new NotFoundException('Posto não encontrado');
    this.conferirGraduacao(dto, usuario, posto);
    const homonimo = await this.repo.findOne({ where: { nome: dto.nome } });
    if (homonimo && homonimo.id !== id) throw new BadRequestException(`Já existe o posto "${dto.nome}"`);
    Object.assign(posto, dto);
    return this.repo.save(posto);
  }

  async remover(id: number) {
    const quantos = await this.militares.count({ where: { postoId: id } });
    if (quantos > 0) {
      throw new BadRequestException(
        `Este posto tem ${quantos} militar(es) vinculado(s). Transfira-os ou desative o posto em vez de removê-lo.`,
      );
    }
    const r = await this.repo.delete(id);
    if (!r.affected) throw new NotFoundException('Posto não encontrado');
    return { ok: true };
  }

  /** Requisito 20: hierarquia definida por arrasto; a lista chega na ordem nova. */
  async reordenar(ids: number[]) {
    await this.ds.transaction(async (m) => {
      for (const [indice, id] of ids.entries()) {
        await m.update(Posto, id, { ordem: indice + 1 });
      }
    });
    return this.listar();
  }
}

@UseGuards(JwtAuthGuard, PapeisGuard, PermissoesGuard)
@Controller('postos')
export class PostosController {
  constructor(private readonly svc: PostosService) {}

  @Get()
  listar() {
    return this.svc.listar();
  }

  @Permite('POSTOS')
  @Post()
  criar(@Body() dto: PostoDto, @UsuarioAtualDecorator() usuario: UsuarioAtual) {
    return this.svc.criar(dto, usuario);
  }

  @Permite('POSTOS')
  @Put('ordem')
  reordenar(@Body() dto: OrdemDto) {
    return this.svc.reordenar(dto.ids);
  }

  @Permite('POSTOS')
  @Put(':id')
  atualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: PostoDto,
    @UsuarioAtualDecorator() usuario: UsuarioAtual,
  ) {
    return this.svc.atualizar(id, dto, usuario);
  }

  @Permite('POSTOS')
  @Delete(':id')
  remover(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remover(id);
  }
}
