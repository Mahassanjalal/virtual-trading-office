import 'dotenv/config';
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { structuredRequestLog } from './observability/request-log';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  app.setGlobalPrefix('api/v1');
  app.use(structuredRequestLog);
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? 'http://localhost:5173', allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'], methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(Number(process.env.API_PORT ?? 3000), '0.0.0.0');
}
void bootstrap();
