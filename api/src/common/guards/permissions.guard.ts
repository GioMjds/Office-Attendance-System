import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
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
      throw new ForbiddenException({
        code: 'PERMISSION_NOT_DECLARED',
        message: 'This endpoint does not declare a required permission.',
      });
    }

    const actor = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedActor }>().user;
    if (!actor) {
      throw new UnauthorizedException();
    }

    if (!hasAllPermissions(actor.role, required)) {
      throw new ForbiddenException({
        code: 'PERMISSION_DENIED',
        message: 'You do not have permission to perform this action.',
      });
    }

    return true;
  }
}
