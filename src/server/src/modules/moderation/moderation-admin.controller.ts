import {
  BadRequestException, Body, Controller, ForbiddenException, Get, Header,
  HttpCode, NotFoundException, Param, Post, Req, UseGuards,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { requireRole } from '../auth-users/require-role';
import { SessionGuard, type AuthRequest } from '../auth-users/session.guard';
import { requiredText } from './moderation-input';

@Controller()
@UseGuards(SessionGuard)
export class ModerationAdminController {
  constructor(private readonly db: PrismaService) {}

  @Post('moderation/users/:id/block')
  @HttpCode(200)
  async block(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    requireRole(req, 'moderator');

    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).some((key) => key !== 'hours' && key !== 'reason')) {
      throw new BadRequestException('Передайте hours і reason');
    }
    const data = body as { hours?: unknown; reason?: unknown };
    const hours = data.hours;
    if (typeof hours !== 'number' || !Number.isInteger(hours) || hours < 1 || hours > 168) {
      throw new BadRequestException('Вкажіть від 1 до 168 цілих годин');
    }
    const reason = requiredText(data.reason, 'Причина блокування');
    const blockedUntil = new Date(Date.now() + hours * 3_600_000);

    return this.db.$transaction(async (tx) => {
      const result = await tx.user.updateMany({
        where: { id, role: 'resident' },
        data: { blockedUntil },
      });
      if (!result.count) {
        const target = await tx.user.findUnique({ where: { id }, select: { id: true } });
        if (!target) throw new NotFoundException('Користувача не знайдено');
        throw new ForbiddenException('Можна блокувати лише мешканців');
      }

      await tx.moderationAction.create({
        data: {
          moderatorId: req.auth.userId, action: 'block_user',
          reason, targetUserId: id, blockedUntil,
        },
      });

      return { userId: id, blockedUntil };
    });
  }

  @Get('admin/stats')
  @Header('Cache-Control', 'private, no-store')
  async stats(@Req() req: AuthRequest) {
    requireRole(req, 'admin');

    const [published, transferred] = await this.db.$transaction([
      this.db.listing.aggregate({
        where: { status: { not: 'draft' } }, _sum: { quantity: true },
      }),
      this.db.listing.aggregate({
        where: { status: 'transferred' }, _sum: { quantity: true },
      }),
    ], { isolationLevel: 'RepeatableRead' });

    return {
      publishedItems: published._sum.quantity ?? 0,
      transferredItems: transferred._sum.quantity ?? 0,
    };
  }
}
