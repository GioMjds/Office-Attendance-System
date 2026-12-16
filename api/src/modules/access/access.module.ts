import { Module } from '@nestjs/common';
import { ScopeService } from './scope.service.js';

/**
 * Foundation module: exports `ScopeService` (permission map and decorators
 * live in `common/`). No HTTP surface of its own. Feature modules import
 * this module to inject the exported `ScopeService`.
 */
@Module({
  providers: [ScopeService],
  exports: [ScopeService],
})
export class AccessModule {}
