import { randomUUID } from 'node:crypto';
import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node';

@Injectable()
export class LoggerMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(req: NodeRequest, res: NodeResponse, next: () => void) {
    const start = Date.now();
    const id = randomUUID().slice(0, 8);
    res.setHeader('x-request-id', id);
    res.on('finish', () => {
      const line = `${id} ${req.method} ${(req.url ?? '').split('?')[0]} ${res.statusCode} ${Date.now() - start}ms`;
      if (res.statusCode >= 500) this.logger.error(line);
      else if (res.statusCode >= 400) this.logger.warn(line);
      else this.logger.log(line);
    });
    next();
  }
}
