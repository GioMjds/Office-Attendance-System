import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { NodeRequest } from '@nestjs/platform-node';

export interface AuthenticatedUser {
  username: string;
  // May change depending on database in users type
  role: 'owner';
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => {
    const req = ctx
      .switchToHttp()
      .getRequest<NodeRequest & { user?: AuthenticatedUser }>();
    return req.user;
  },
);
