import {
  createParamDecorator,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import type { NodeRequest } from '@nestjs/platform-node';
import type { AuthenticatedActor } from '../types/permissions.js';

export const CurrentActor = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => {
    const req = ctx
      .switchToHttp()
      .getRequest<NodeRequest & { user?: AuthenticatedActor }>();
    if (!req.user) {
      throw new UnauthorizedException('Current actor is not available.');
    }
    return req.user;
  },
);
