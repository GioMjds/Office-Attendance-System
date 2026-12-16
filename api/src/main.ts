import { NestFactory } from '@nestjs/core';
import {
  NodeAdapter,
  NestNodeApplication,
  type NodeTrustProxy,
} from '@nestjs/platform-node';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import {
  Logger,
  RequestMethod,
  StandardSchemaValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';

function parseTrustProxy(value: string | undefined): NodeTrustProxy {
  const normalized = value?.trim().toLowerCase();
  if (!normalized || normalized === 'false') return false;
  if (normalized === 'true') return true;
  return normalized;
}

async function bootstrap() {
  const app = await NestFactory.create<NestNodeApplication>(
    AppModule,
    new NodeAdapter({
      trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
    }),
  );

  const config = app.get(ConfigService);

  app.useGlobalPipes(new StandardSchemaValidationPipe());

  app.setGlobalPrefix('api', {
    exclude: [
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });

  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  app.enableCors({
    origin: config.get<string>('CORS_ORIGIN'),
    credentials: true,
    methods: ['GET', 'POST', 'QUERY', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
  });

  app.use(helmet());
  app.use(cookieParser());

  const swaggerDocument = {
    ...new DocumentBuilder()
      .setTitle('OAS API')
      .setDescription('Office Attendance System API')
      .setVersion('1.0')
      .addBearerAuth()
      .build(),
    paths: {},
  };
  SwaggerModule.setup('docs', app, swaggerDocument);

  const port = config.get<number>('PORT', 4000);
  await app.listen(port);

  const logger = new Logger('Bootstrap');
  logger.log(`Listening on port ${port}`);
}
await bootstrap();
