import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { DomainException } from '../errors/domain.exception.js';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import {
  AuthenticatedActor,
  hasAllPermissions,
  type Permission,
} from '../types/permissions.js';
import { PERMISSIONS_KEY } from '../decorators/require-permission.decorator.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];

    if (
      this.reflector.getAllAndOverride<boolean | undefined>(
        IS_PUBLIC_KEY,
        targets,
      )
    ) {
      return true;
    }

    const required = this.reflector.getAllAndOverride<Permission[] | undefined>(
      PERMISSIONS_KEY,
      targets,
    );
    if (!required || required.length === 0) {
      throw new DomainException(
        'PERMISSION_NOT_DECLARED',
        'This endpoint does not declare a required permission.',
        HttpStatus.FORBIDDEN,
      );
    }

    const actor = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedActor }>().user;
    if (!actor) {
      throw new DomainException(
        'UNAUTHORIZED',
        'Authentication required.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (!hasAllPermissions(actor.role, required)) {
      throw new DomainException(
        'PERMISSION_DENIED',
        'You do not have permission to perform this action.',
        HttpStatus.FORBIDDEN,
      );
    }

    return true;
  }
}
