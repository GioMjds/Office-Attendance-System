import {
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  Injectable,
  Module,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { NestNodeApplication, NodeAdapter } from '@nestjs/platform-node';
import request from 'supertest';
import { CurrentActor } from '../src/common/decorators/current-actor.decorator.js';
import { RequirePermission } from '../src/common/decorators/require-permission.decorator.js';
import { PermissionsGuard } from '../src/common/guards/permissions.guard.js';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter.js';
import {
  ROLES,
  type AuthenticatedActor,
  type Role,
} from '../src/common/types/permissions.js';

/**
 * M1 proof for the authorization pipeline (plan §4 "done when"): a throwaway
 * controller behind the real global `PermissionsGuard` + `AllExceptionsFilter`
 * + `@CurrentActor()`. A stub guard stands in for `JwtAuthGuard` (M2) by
 * copying test headers onto `request.user` — this spec never exercises the
 * database or the full AppModule.
 */

@Injectable()
class TestActorGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      user?: AuthenticatedActor;
    }>();
    const roleHeader = req.headers['x-role'];
    const role = (Array.isArray(roleHeader) ? roleHeader[0] : roleHeader) as
      Role | undefined;
    if (role && (ROLES as readonly string[]).includes(role)) {
      const idHeader = req.headers['x-employee-id'];
      req.user = {
        employeeId:
          (Array.isArray(idHeader) ? idHeader[0] : idHeader) ?? 'test-actor',
        role,
      };
    }
    return true;
  }
}

@Controller('test-guard')
class TestGuardController {
  @Get('hr-only')
  @RequirePermission('employees:manage')
  hrOnly(@CurrentActor() actor: AuthenticatedActor) {
    return { ok: true, actor };
  }

  @Get('profile')
  @RequirePermission('attendance:read')
  profile(@CurrentActor() actor: AuthenticatedActor) {
    return { ok: true, actor };
  }

  @Get('undeclared')
  undeclared() {
    return { ok: true };
  }
}

@Module({
  controllers: [TestGuardController],
  providers: [
    { provide: APP_GUARD, useClass: TestActorGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
class TestGuardModule {}

describe('PermissionsGuard pipeline (e2e proof)', () => {
  let app: NestNodeApplication;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [TestGuardModule],
    }).compile();
    app = moduleRef.createNestApplication<NestNodeApplication>(
      new NodeAdapter(),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('allows HR on an HR-only route and echoes the current actor', async () => {
    const res = await request(app.getHttpServer())
      .get('/test-guard/hr-only')
      .set('x-role', 'hr')
      .set('x-employee-id', 'hr-1')
      .expect(200);

    expect(res.body).toEqual({
      ok: true,
      actor: { employeeId: 'hr-1', role: 'hr' },
    });
  });

  it('denies an employee on an HR-only route with the standard error body', async () => {
    const res = await request(app.getHttpServer())
      .get('/test-guard/hr-only')
      .set('x-role', 'employee')
      .expect(403);

    expect(res.body).toEqual({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have permission to perform this action.',
    });
  });

  it('allows an employee on a self-read route', async () => {
    await request(app.getHttpServer())
      .get('/test-guard/profile')
      .set('x-role', 'employee')
      .expect(200);
  });

  it('fails closed (403 PERMISSION_NOT_DECLARED) on a route with no permission', async () => {
    const res = await request(app.getHttpServer())
      .get('/test-guard/undeclared')
      .set('x-role', 'hr')
      .expect(403);

    expect(res.body.code).toBe('PERMISSION_NOT_DECLARED');
  });

  it('rejects a request with no actor on a protected route (401)', async () => {
    const res = await request(app.getHttpServer())
      .get('/test-guard/profile')
      .expect(401);

    expect(res.body.code).toBe('UNAUTHORIZED');
  });
});
