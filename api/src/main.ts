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

  // NOTE: SwaggerModule.setup() serves the handed document verbatim (or a
  // factory's result) — passing DocumentBuilder output directly (the old
  // code, with `paths: {}`) served a document with no operations at all.
  const swaggerConfig = new DocumentBuilder()
    .setTitle('OAS API')
    .setDescription(
      [
        'Office Attendance System API — shift-aware attendance, ledger-backed leave, pay-period locking and CSV export.',
        '',
        '**Auth:** `POST /api/v1/auth/login` returns a short-lived Bearer access token and sets an httpOnly refresh cookie (rotated on every refresh; reuse revokes the token family).',
        '**Authorization:** permission decorators decide *what* an actor may do; `ScopeService` decides *to whom* (self / team / all). Out-of-scope reads answer `404` (existence hidden), missing permissions answer `403 PERMISSION_DENIED`.',
        '**Errors:** every error uses `{ statusCode, code, message, details? }`. Stable codes include `PERMISSION_DENIED` (403), `*_NOT_FOUND` (404), `OPEN_SESSION_EXISTS`, `NO_OPEN_SESSION`, `DAY_LOCKED`, `PERIOD_LOCKED`, `PERIOD_HAS_BLOCKERS` (409), `INSUFFICIENT_BALANCE`, `MANAGER_CYCLE`, `SCHEDULE_OVERLAP` (422).',
        '**Pagination:** list endpoints return `{ items, total, page, limit }` (limit is capped server-side).',
        'Request/response bodies are validated with Zod schemas at the edge; the canonical field list per endpoint is its schema in `api/src/modules/<feature>/<feature>.schema.ts`.',
      ].join('\n'),
    )
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Access token issued by POST /auth/login',
      },
      'access-token',
    )
    .addTag('auth', 'Login, refresh-token rotation, logout, current actor')
    .addTag('employees', 'Employee directory (scoped reads, HR management)')
    .addTag('offices', 'Offices and their timezones')
    .addTag('departments', 'Departments within offices')
    .addTag('schedules', 'Shift templates, assignments, holidays (HR)')
    .addTag('attendance', 'Clock in/out, adjustments, derived attendance days')
    .addTag('leave', 'Leave types, requests, ledger-backed balances')
    .addTag('periods', 'Calendar-month pay periods: lock, summary, CSV export')
    .addTag('audit', 'Audit trail reads (HR / super_admin only)')
    .addTag('health', 'Liveness and readiness probes (no auth)')
    .build();
  SwaggerModule.setup('docs', app, () =>
    SwaggerModule.createDocument(app, swaggerConfig),
  );

  const port = config.get<number>('PORT', 4000);
  await app.listen(port);

  const logger = new Logger('Bootstrap');
  logger.log(`Listening on port ${port}`);
}
await bootstrap();
