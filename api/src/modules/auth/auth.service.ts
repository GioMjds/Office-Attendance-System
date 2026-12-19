import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import argon2 from 'argon2';
import { PrismaService } from '../../database/prisma.service.js';
import { DomainException } from '../../common/errors/domain.exception.js';
import { ClockService } from '../../common/time/clock.service.js';
import { parseDurationToSeconds } from './duration.js';
import {
  authEmployeeSchema,
  issuedTokenPairSchema,
  type IssuedTokenPair,
  type LoginInput,
  type TokenPair,
} from './auth.schema.js';

const ARGON_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

type OrmClient =
  | PrismaService['db']
  | Parameters<Parameters<PrismaService['db']['transaction']>[0]>[0];

type TokenEmployee = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: TokenPair['employee']['role'];
};

@Injectable()
export class AuthService {
  private dummyHash: Promise<string> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly clock: ClockService,
  ) {}

  async login(input: LoginInput): Promise<IssuedTokenPair> {
    const employee = await this.prisma.db.orm.public.Employee.where((e) =>
      e.email.eq(input.email),
    ).first();
    const hash = employee?.passwordHash ?? (await this.getDummyHash());
    let ok: boolean = false;

    try {
      ok = await argon2.verify(hash, input.password);
    } catch (err) {
      ok = false;
    }
    if (!employee || !ok)
      throw new DomainException(
        'INVALID_CREDENTIALS',
        'Invalid credentials. Please try again.',
        HttpStatus.UNAUTHORIZED,
      );

    if (employee.status !== 'active')
      throw new DomainException(
        'ACCOUNT_DEACTIVATED',
        'This account has been deactivated.',
        HttpStatus.UNAUTHORIZED,
      );

    return this.issuePair(this.prisma.db, employee);
  }

  async refresh(refreshToken: string | undefined): Promise<IssuedTokenPair> {
    if (!refreshToken) throw invalidRefresh();
    const tokenHash = hashToken(refreshToken);

    let reuseEmployeeId: string | null = null;
    try {
      return await this.prisma.db.transaction(async (tx) => {
        const row = await tx.orm.public.RefreshToken.where({ tokenHash })
          .forUpdate()
          .first();
        if (!row) throw invalidRefresh();
        if (row.revokedAt) {
          reuseEmployeeId = row.employeeId;
          await tx.orm.public.RefreshToken.where({ employeeId: row.employeeId })
            .where((t) => t.revokedAt.isNull())
            .updateAll({ revokedAt: this.clock.now() });
          throw new DomainException(
            'REFRESH_TOKEN_REUSED',
            'Refresh token reused detected. Please sign in again.',
            HttpStatus.UNAUTHORIZED,
          );
        }
        if (row.expiresAt.getTime() <= this.clock.now().getTime())
          throw invalidRefresh('Refresh token expired.');
        const employee = await tx.orm.public.Employee.where({
          id: row.employeeId,
        })
          .forUpdate()
          .first();
        if (!employee) throw invalidRefresh();
        if (employee.status !== 'active')
          throw new DomainException(
            'ACCOUNT_DEACTIVATED',
            'This account has been deactivated.',
            HttpStatus.UNAUTHORIZED,
          );
        await tx.orm.public.RefreshToken.where({ id: row.id }).update({
          revokedAt: this.clock.now(),
        });
        return this.issuePair(tx, employee);
      });
    } catch (err) {
      if (reuseEmployeeId) {
        await this.prisma.db.orm.public.RefreshToken.where({
          employeeId: reuseEmployeeId,
        })
          .where((t) => t.revokedAt.isNull())
          .updateAll({ revokedAt: this.clock.now() });
      }
      throw err;
    }
  }

  async logout(refreshToken: string | undefined): Promise<{ ok: true }> {
    if (!refreshToken) return { ok: true };
    try {
      await this.verifyRefresh(refreshToken);
      const row = await this.prisma.db.orm.public.RefreshToken.where({
        tokenHash: hashToken(refreshToken),
      }).first();

      if (row && !row.revokedAt) {
        await this.prisma.db.orm.public.RefreshToken.where({
          id: row.id,
        }).update({ revokedAt: this.clock.now() });
      }
    } catch {
      /* idempotent by design: unknown/garbage token still answers ok (RFC 7009 style) */
    }
    return { ok: true };
  }

  async me(employeeId: string) {
    const employee = await this.prisma.db.orm.public.Employee.first({
      id: employeeId,
    });
    if (!employee || employee.status !== 'active') {
      throw new DomainException(
        'UNAUTHORIZED',
        'Authentication required.',
        HttpStatus.UNAUTHORIZED,
      );
    }
    return authEmployeeSchema.parse(employee);
  }

  private async issuePair(
    client: OrmClient,
    employee: TokenEmployee,
  ): Promise<IssuedTokenPair> {
    const now = this.clock.now();
    const accessTtl = this.ttlSeconds('JWT_ACCESS_TTL', '15m');
    const refreshTtl = this.ttlSeconds('JWT_REFRESH_TTL', '7d');
    const accessToken = await this.jwt.signAsync(
      { sub: employee.id, role: employee.role, type: 'access' },
      { expiresIn: accessTtl },
    );
    const refreshToken = await this.jwt.signAsync(
      { sub: employee.id, type: 'refresh', jti: randomUUID() },
      {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: refreshTtl,
      },
    );
    await client.orm.public.RefreshToken.create({
      employeeId: employee.id,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(now.getTime() + refreshTtl * 1000),
    });
    return issuedTokenPairSchema.parse({
      accessToken,
      refreshToken,
      refreshExpiresIn: refreshTtl,
      tokenType: 'Bearer',
      expiresIn: accessTtl,
      employee: {
        id: employee.id,
        email: employee.email,
        firstName: employee.firstName,
        lastName: employee.lastName,
        role: employee.role,
      },
    });
  }

  private async verifyRefresh(
    token: string,
  ): Promise<{ sub: string; type?: string }> {
    try {
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        type?: string;
      }>(token, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });
      if (payload.type !== 'refresh' || !payload.sub)
        throw new Error('wrong type');
      return payload;
    } catch {
      throw invalidRefresh();
    }
  }

  private ttlSeconds(key: string, fallback: string): number {
    return parseDurationToSeconds(this.config.get<string>(key, fallback));
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= argon2.hash(
      randomBytes(32).toString('hex'),
      ARGON_OPTIONS,
    );
    return this.dummyHash;
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function invalidRefresh(msg = 'Invalid refresh token.'): DomainException {
  return new DomainException(
    'INVALID_REFRESH_TOKEN',
    msg,
    HttpStatus.UNAUTHORIZED,
  );
}
