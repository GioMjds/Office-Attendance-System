import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NodeResponse } from '@nestjs/platform-node';
import { Throttle } from '@nestjs/throttler';
import { Cookie } from '../../common/decorators/cookie.decorator.js';
import { CurrentActor } from '../../common/decorators/current-actor.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';
import { AuthService } from './auth.service.js';
import {
  loginSchema,
  type IssuedTokenPair,
  type LoginInput,
} from './auth.schema.js';
import {
  REFRESH_COOKIE_NAME,
  serializeClearRefreshCookie,
  serializeRefreshCookie,
} from './refresh-cookie.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body({ schema: loginSchema }) body: LoginInput,
    @Res({ passthrough: true }) res: NodeResponse,
  ) {
    const issued = await this.auth.login(body);
    this.setRefreshCookie(res, issued);
    return publicTokenPair(issued);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Cookie(REFRESH_COOKIE_NAME) refreshToken: string | undefined,
    @Res({ passthrough: true }) res: NodeResponse,
  ) {
    const issued = await this.auth.refresh(refreshToken);
    this.setRefreshCookie(res, issued);
    return publicTokenPair(issued);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Cookie(REFRESH_COOKIE_NAME) refreshToken: string | undefined,
    @Res({ passthrough: true }) res: NodeResponse,
  ) {
    const result = await this.auth.logout(refreshToken);
    res.setHeader('Set-Cookie', serializeClearRefreshCookie(this.isSecure()));
    return result;
  }

  @Get('me')
  @RequirePermission('attendance:read')
  me(@CurrentActor() actor: AuthenticatedActor) {
    return this.auth.me(actor.employeeId);
  }

  private setRefreshCookie(res: NodeResponse, issued: IssuedTokenPair) {
    res.setHeader(
      'Set-Cookie',
      serializeRefreshCookie(
        issued.refreshToken,
        issued.refreshExpiresIn,
        this.isSecure(),
      ),
    );
  }

  private isSecure(): boolean {
    return this.config.get<string>('NODE_ENV', 'development') === 'production';
  }
}

function publicTokenPair(issued: IssuedTokenPair) {
  const {
    refreshToken: _refreshToken,
    refreshExpiresIn: _refreshExpiresIn,
    ...body
  } = issued;
  return body;
}
