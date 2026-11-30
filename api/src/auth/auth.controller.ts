import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { IsString, MinLength } from 'class-validator';
import { AuthService } from './auth.service';
import { LoginDto } from './auth.dto';
import { JwtAuthGuard } from './guards';
import { Usuario, UsuarioAtual } from './usuario-atual';

class TrocarSenhaDto {
  @IsString() senhaAtual: string;
  @IsString() @MinLength(6, { message: 'A nova senha precisa de ao menos 6 caracteres' })
  novaSenha: string;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.login, dto.senha);
  }

  @UseGuards(JwtAuthGuard)
  @Get('eu')
  eu(@Usuario() usuario: UsuarioAtual) {
    return usuario;
  }

  @UseGuards(JwtAuthGuard)
  @Post('senha')
  trocarSenha(@Usuario() usuario: UsuarioAtual, @Body() dto: TrocarSenhaDto) {
    return this.auth.trocarSenha(usuario.id, dto.senhaAtual, dto.novaSenha);
  }
}
