import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { UserRole } from '@prisma/client';
import { AuthService } from './auth.service';

export interface SessionPrincipal {
  userId: string;
  sessionId: string;
  role: UserRole;
}

export interface AuthRequest {
  headers: { authorization?: string };
  auth: SessionPrincipal;
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const header = request.headers.authorization;
    if (typeof header !== 'string' || header.length > 4096) throw new UnauthorizedException();
    const match = /^Bearer ([^\s]+)$/i.exec(header);
    if (!match) throw new UnauthorizedException();
    request.auth = await this.auth.authenticate(match[1]);
    return true;
  }
}
