import { IsNotEmpty, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @IsString()
  @IsNotEmpty({ message: 'Informe o usuário' })
  login: string;

  @IsString()
  @MinLength(1, { message: 'Informe a senha' })
  senha: string;
}
