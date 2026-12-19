import { Module } from '@nestjs/common';
import { ScopeService } from './scope.service.js';

@Module({
  providers: [ScopeService],
  exports: [ScopeService],
})
export class AccessModule {}
