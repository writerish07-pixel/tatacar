import { ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { BEFORE_OWN_PASSWORD_KEY } from '../decorators/before-own-password.decorator';
import type { AuthenticatedUser } from '../types';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Authenticates requests via the JWT access token, except routes marked
 * @Public(). First layer of the authorization stack (docs/03 §3.3).
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }
    return super.canActivate(context);
  }

  handleRequest<TUser>(err: unknown, user: TUser, _info: unknown, context: ExecutionContext): TUser {
    if (err || !user) {
      throw new UnauthorizedException('Authentication required');
    }
    const open = () => this.reflector.getAllAndOverride<boolean>(BEFORE_OWN_PASSWORD_KEY, [context.getHandler(), context.getClass()]);
    if ((user as unknown as AuthenticatedUser).mustChangePassword && !open()) {
      throw new ForbiddenException('Choose your own password first');
    }
    return user;
  }
}
