import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { json, urlencoded } from 'express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  // A restauração manda o .sql inteiro no corpo da requisição.
  app.use(json({ limit: '64mb' }));
  app.use(urlencoded({ extended: true, limit: '64mb' }));
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  // O nginx serve as duas interfaces e faz proxy de /api, então em produção as
  // chamadas são de mesma origem. O CORS fica aberto só para o `ng serve`.
  app.enableCors({ origin: (process.env.CORS_ORIGENS ?? '*').split(','), credentials: true });

  const porta = Number(process.env.PORT ?? 3000);
  await app.listen(porta, '0.0.0.0');
  new Logger('Escala').log(`API no ar em http://0.0.0.0:${porta}/api`);
}

bootstrap().catch((erro) => {
  console.error('Falha ao subir a API:', erro);
  process.exit(1);
});
