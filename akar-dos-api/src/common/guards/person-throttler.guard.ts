import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { createHash } from 'crypto';
import type { Request } from 'express';
import { loginIdOf } from '../logins';

/**
 * A showroom shares one internet address, so limits are counted per person:
 * by login ID when signing in, by access token afterwards.
 */
@Injectable()
export class PersonThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Request): Promise<string> {
    const userId = (req.body as { userId?: unknown } | undefined)?.userId;
    const token = req.headers.authorization;
    const who = typeof userId === 'string' ? `login:${loginIdOf(userId)}` : typeof token === 'string' ? token : '';
    return `${req.ip}:${createHash('sha256').update(who).digest('hex')}`;
  }
}
