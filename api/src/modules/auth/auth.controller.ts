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
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ApiCommonErrors } from '../../common/swagger/api-common-errors.decorator.js';

@ApiTags('auth')
@ApiCommonErrors(400, 401, 429)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  @ApiOperation({
    summary: 'Log in with email and password',
    description:
      'Returns a Bearer access token and sets the httpOnly refreshToken cookie. Throttled to 5 attempts/minute per IP.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', example: 'hr@oas.local' },
        password: { type: 'string', example: 'ChangeMe123!' },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Access token pair; the refresh token is cookie-only.',
    content: {
      'application/json': {
        example: {
          accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…',
          tokenType: 'Bearer',
          expiresIn: 900,
          employee: {
            id: '…uuid',
            email: 'hr@oas.local',
            firstName: 'Harriet',
            lastName: 'Reyes',
            role: 'hr',
          },
        },
      },
    },
  })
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

  @ApiOperation({
    summary: 'Rotate the refresh token (cookie)',
    description:
      'Issues a new pair and revokes the presented refresh token. Reusing a spent token revokes the whole token family (401 REFRESH_TOKEN_REUSED).',
  })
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

  @ApiOperation({ summary: 'Log out and revoke the refresh-token family' })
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

  @ApiOperation({ summary: 'Current authenticated employee' })
  @ApiBearerAuth('access-token')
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
