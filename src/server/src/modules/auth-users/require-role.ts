import { ForbiddenException } from '@nestjs/common';
import type { UserRole } from '@prisma/client';
import type { AuthRequest } from './session.guard';

export function requireRole(req: AuthRequest, role: UserRole): void {
  if (req.auth.role !== role) {
    throw new ForbiddenException('Недостатньо прав для цієї дії');
  }
}
