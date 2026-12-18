import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../database/prisma.service.js';
import type { AuthenticatedActor } from '../../common/types/permissions.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
    });
  }

  async validate(payload: {
    sub: string;
    type?: string;
  }): Promise<AuthenticatedActor> {
    if (payload.type !== 'access' || !payload.sub)
      throw new UnauthorizedException('Invalid access token.');
    const employee = await this.prisma.db.orm.public.Employee.where({
      id: payload.sub,
    })
      .select('id', 'role', 'status')
      .first();
    if (!employee || employee.status !== 'active')
      throw new UnauthorizedException('Invalid access token.');
    return { employeeId: employee.id, role: employee.role };
  }
}
