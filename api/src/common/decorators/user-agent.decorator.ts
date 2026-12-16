import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { NodeRequest } from '@nestjs/platform-node';
import { firstHeaderValue } from '../utils/first-header.value.js';

export const UserAgent = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined => {
    const req = ctx.switchToHttp().getRequest<NodeRequest>();
    return firstHeaderValue(req.headers['user-agent']);
  },
);
