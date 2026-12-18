import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentActor } from '../../common/decorators/current-actor.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { AuthService } from './auth.service.js';
import {
  loginSchema,
  refreshTokenSchema,
  type LoginInput,
  type RefreshInput,
} from './auth.schema.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body({ schema: loginSchema }) body: LoginInput) {
    return this.auth.login(body);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Body({ schema: refreshTokenSchema }) body: RefreshInput) {
    return this.auth.refresh(body);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  logout(@Body({ schema: refreshTokenSchema }) body: RefreshInput) {
    return this.auth.logout(body);
  }

  @Get('me')
  @RequirePermission('attendance:read')
  me(@CurrentActor() actor: AuthenticatedActor) {
    return this.auth.me(actor.employeeId);
  }
}
