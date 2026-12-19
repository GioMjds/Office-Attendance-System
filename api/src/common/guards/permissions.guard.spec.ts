import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DomainException } from '../errors/domain.exception.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { PERMISSIONS_KEY } from '../decorators/require-permission.decorator.js';
import type { AuthenticatedActor, Permission } from '../types/permissions.js';
import { PermissionsGuard } from './permissions.guard.js';

function makeContext(user: AuthenticatedActor | undefined): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
    getHandler: () => PermissionsGuard,
    getClass: () => PermissionsGuard,
  } as unknown as ExecutionContext;
}

function makeGuard(metadata: {
  public?: boolean;
  permissions?: Permission[];
}): PermissionsGuard {
  const reflector = {
    getAllAndOverride: (key: string) =>
      key === IS_PUBLIC_KEY
        ? metadata.public
        : key === PERMISSIONS_KEY
          ? metadata.permissions
          : undefined,
  } as unknown as Reflector;
  return new PermissionsGuard(reflector);
}

describe('PermissionsGuard', () => {
  const hr: AuthenticatedActor = { employeeId: 'hr-1', role: 'hr' };
  const employee: AuthenticatedActor = {
    employeeId: 'emp-1',
    role: 'employee',
  };

  it('allows public routes without an actor', () => {
    const guard = makeGuard({ public: true });
    expect(guard.canActivate(makeContext(undefined))).toBe(true);
  });

  it('fails closed when the endpoint declares no permission', () => {
    const guard = makeGuard({});
    expect(() => guard.canActivate(makeContext(hr))).toThrow(DomainException);
    try {
      guard.canActivate(makeContext(hr));
    } catch (error) {
      expect(error).toBeInstanceOf(DomainException);
      expect((error as DomainException).code).toBe('PERMISSION_NOT_DECLARED');
      expect((error as DomainException).getStatus()).toBe(403);
    }
  });

  it('rejects a missing actor with 401', () => {
    const guard = makeGuard({ permissions: ['attendance:read'] });
    expect(() => guard.canActivate(makeContext(undefined))).toThrow(
      DomainException,
    );
    try {
      guard.canActivate(makeContext(undefined));
    } catch (error) {
      expect((error as DomainException).code).toBe('UNAUTHORIZED');
      expect((error as DomainException).getStatus()).toBe(401);
    }
  });

  it('denies an actor who lacks the required permission', () => {
    const guard = makeGuard({ permissions: ['employees:manage'] });
    expect(() => guard.canActivate(makeContext(employee))).toThrow(
      DomainException,
    );
    try {
      guard.canActivate(makeContext(employee));
    } catch (error) {
      expect((error as DomainException).code).toBe('PERMISSION_DENIED');
    }
  });

  it('allows super_admin on any declared permission', () => {
    const superAdmin: AuthenticatedActor = {
      employeeId: 'adm-1',
      role: 'super_admin',
    };
    const guard = makeGuard({
      permissions: ['employees:manage', 'period:export', 'audit:read'],
    });
    expect(guard.canActivate(makeContext(superAdmin))).toBe(true);
  });

  it('allows an actor holding every required permission (AND semantics)', () => {
    const guard = makeGuard({
      permissions: ['attendance:read', 'leave:read'],
    });
    expect(guard.canActivate(makeContext(employee))).toBe(true);
    expect(guard.canActivate(makeContext(hr))).toBe(true);
  });
});
