import {
  Controller, Get, Header, Injectable, Module, NotFoundException,
  Param, Patch, Req, UseGuards,
} from '@nestjs/common';
import type { NotificationKind, Prisma } from '@prisma/client';
import { PrismaModule } from '../../prisma/prisma.module';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUsersModule } from '../auth-users/auth-users.module';
import { SessionGuard, type AuthRequest } from '../auth-users/session.guard';

@Injectable()
export class NotificationsService {
  constructor(private readonly db: PrismaService) {}

  async record(tx: Prisma.TransactionClient, event: {
    recipientId: string;
    reservationId: string;
    kind: NotificationKind;
  }): Promise<void> {
    const user = await tx.user.findUnique({
      where: { id: event.recipientId },
      select: { notificationsEnabled: true },
    });

    if (user?.notificationsEnabled) {
      await tx.notification.createMany({ data: [event], skipDuplicates: true });
    }
  }

  async list(recipientId: string) {
    const rows = await this.db.notification.findMany({
      where: { recipientId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        kind: true,
        reservationId: true,
        readAt: true,
        createdAt: true,
        reservation: { select: { listing: { select: { title: true } } } },
      },
    });

    return rows.map(({ reservation, ...row }) => ({
      ...row,
      listingTitle: reservation.listing.title,
    }));
  }

  async markRead(recipientId: string, id: string) {
    const row = await this.db.notification.findFirst({
      where: { id, recipientId },
      select: { id: true },
    });
    if (!row) throw new NotFoundException('Сповіщення не знайдено');

    await this.db.notification.updateMany({
      where: { id, recipientId, readAt: null },
      data: { readAt: new Date() },
    });

    return { read: true };
  }
}

@Controller('notifications')
@UseGuards(SessionGuard)
class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthRequest) {
    return this.notifications.list(req.auth.userId);
  }

  @Patch(':id/read')
  markRead(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.notifications.markRead(req.auth.userId, id);
  }
}

@Module({
  imports: [PrismaModule, AuthUsersModule],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
