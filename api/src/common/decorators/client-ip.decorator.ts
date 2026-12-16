import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { type NodeRequest } from '@nestjs/platform-node';

export const ClientIp = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined => {
    const req = ctx.switchToHttp().getRequest<NodeRequest>();
    return req.ip || undefined;
  },
);
