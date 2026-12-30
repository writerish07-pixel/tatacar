import './timezone';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'fs';
import helmet from 'helmet';
import { join } from 'path';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const production = process.env.NODE_ENV === 'production';
  for (const key of ['JWT_SECRET', 'JWT_REFRESH_SECRET']) {
    const value = process.env[key] ?? '';
    if (production && (value.length < 32 || value.startsWith('change-me'))) {
      throw new Error(`${key} must be a random string of at least 32 characters`);
    }
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Set TRUST_PROXY=1 when running behind one reverse proxy or hosting platform.
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null, connectSrc: ["'self'", 'ws:', 'wss:'], imgSrc: ["'self'", 'data:', 'blob:'] } } }));
  app.useBodyParser('json', { limit: '6mb' });
  app.setGlobalPrefix('api/v1');
  if (process.env.CORS_ORIGIN) app.enableCors({ origin: process.env.CORS_ORIGIN.split(',') });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: false } }),
  );

  // The built web app is served from the same address, so one server is enough.
  const web = process.env.WEB_DIR ?? join(process.cwd(), '..', 'akar-dos-web', 'dist');
  if (existsSync(web)) app.useStaticAssets(web);

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  console.log(`AKAR DOS listening on port ${port}`);
}

void bootstrap();
