import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import { createHash, randomUUID } from 'crypto';
import type { User } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { loginIdOf } from '../common/logins';
import { AuditService } from '../audit/audit.service';
import { EventsService } from '../events/events.service';
import { PasswordService } from './password.service';
import type { AccessTokenClaims } from './jwt.strategy';

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    salesTeamId: string;
    name: string;
    role: string;
    mustChangePassword: boolean;
  };
}

interface RefreshClaims {
  sub: string;
  sid: string;
}

export interface RequestMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
  ) {}

  async login(salesTeamId: string, password: string, meta: RequestMeta): Promise<AuthResult> {
    // An exact match: a case-insensitive one would read _ and % as "any letter".
    const user = await this.prisma.user.findUnique({ where: { salesTeamId: loginIdOf(salesTeamId) } });
    // Uniform failure to avoid account enumeration.
    if (!user || !(await this.matches(password, user))) {
      throw new UnauthorizedException('Login ID or password is not correct. Check capital and small letters. If you forgot it, ask the owner or GM for a new password');
    }
    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedException('This login is switched off. Ask the owner or GM');
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

    const result = await this.issueSession(user, meta);

    await this.audit.record({
      entityType: 'user',
      entityId: user.id,
      event: 'auth.login',
      actorId: user.id,
      ipAddress: meta.ipAddress ?? null,
    });
    await this.events.emit({
      eventType: 'auth.login',
      aggregate: 'user',
      aggregateId: user.id,
      payload: { salesTeamId: user.salesTeamId, role: user.role },
      actorId: user.id,
    });

    return result;
  }

  async refresh(refreshToken: string, meta: RequestMeta): Promise<AuthResult> {
    let claims: RefreshClaims;
    try {
      claims = await this.jwt.verifyAsync<RefreshClaims>(refreshToken, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const session = await this.prisma.userSession.findUnique({ where: { id: claims.sid } });
    const tokenHash = this.hashToken(refreshToken);
    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt < new Date() ||
      session.refreshTokenHash !== tokenHash ||
      session.userId !== claims.sub
    ) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user = await this.prisma.user.findUnique({ where: { id: session.userId } });
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Account is not active');
    }

    // Rotate: revoke the presented session, issue a fresh one.
    // Conditional, so the same token used twice at once gives only one new session.
    const revoked = await this.prisma.userSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (revoked.count === 0) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    return this.issueSession(user, meta);
  }

  async logout(userId: string, refreshToken?: string): Promise<void> {
    if (refreshToken) {
      const tokenHash = this.hashToken(refreshToken);
      await this.prisma.userSession.updateMany({
        where: { userId, refreshTokenHash: tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await this.audit.record({ entityType: 'user', entityId: userId, event: 'auth.logout', actorId: userId });
  }

  /** Changes the caller's own password and signs out every other device. */
  async changePassword(userId: string, current: string | undefined, next: string, meta: RequestMeta): Promise<AuthResult> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.mustChangePassword && !(await this.matches(current ?? '', user))) {
      throw new BadRequestException('Current password is not correct');
    }
    if (await this.passwords.compare(next, user.passwordHash)) {
      throw new BadRequestException('Choose a password that is different from the old one');
    }
    const passwordHash = await this.passwords.hash(next);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash, mustChangePassword: false } }),
      this.prisma.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.record({ entityType: 'user', entityId: userId, event: 'auth.password_changed', actorId: userId });
    return this.issueSession({ ...user, mustChangePassword: false }, meta);
  }

  /** As typed, or without the spaces that come along when a password is copied from a message. */
  private async matches(password: string, user: User): Promise<boolean> {
    const clean = password.trim();
    return (await this.passwords.compare(password, user.passwordHash)) || (clean !== password && (await this.passwords.compare(clean, user.passwordHash)));
  }

  private async issueSession(user: User, meta: RequestMeta): Promise<AuthResult> {
    const sessionId = randomUUID();

    const accessClaims: AccessTokenClaims = {
      sub: user.id,
      salesTeamId: user.salesTeamId,
      role: user.role,
      branchId: user.branchId,
    };
    const accessToken = await this.jwt.signAsync(accessClaims, {
      secret: this.config.getOrThrow<string>('JWT_SECRET'),
      expiresIn: this.expiresIn('JWT_ACCESS_EXPIRES', '15m'),
    });

    const refreshToken = await this.jwt.signAsync(
      { sub: user.id, sid: sessionId } satisfies RefreshClaims,
      {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.expiresIn('JWT_REFRESH_EXPIRES', '7d'),
      },
    );

    await this.prisma.userSession.create({
      data: {
        id: sessionId,
        userId: user.id,
        refreshTokenHash: this.hashToken(refreshToken),
        expiresAt: this.refreshExpiry(),
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });

    return {
      accessToken,
      refreshToken,
      user: { id: user.id, salesTeamId: user.salesTeamId, name: user.name, role: user.role, mustChangePassword: user.mustChangePassword },
    };
  }

  /**
   * Returns the configured expiry as the type the JWT signer expects. The value
   * is a duration string like "15m" / "7d" (validated by config), narrowed here
   * to the signer's `expiresIn` type.
   */
  private expiresIn(key: string, fallback: string): JwtSignOptions['expiresIn'] {
    return this.config.get<string>(key, fallback) as JwtSignOptions['expiresIn'];
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private refreshExpiry(): Date {
    const days = 7;
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  }
}
