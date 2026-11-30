import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException,
  Get, Header, Param, Post, Req, UseGuards,
} from '@nestjs/common';
import { SessionGuard, type AuthRequest } from '../auth-users/session.guard';
import { NotificationsService } from '../notifications/notifications.module';
import { ReservationsService } from './reservations.service';

@Controller('reservations')
@UseGuards(SessionGuard)
export class ReservationContactController {
  constructor(
    private readonly bookings: ReservationsService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get(':id/contact')
  @Header('Cache-Control', 'private, no-store')
  contact(@Req() req: AuthRequest, @Param('id') id: string) {
    const actor = req.auth.userId;

    return this.bookings.withActive(id, actor, async (tx, b) => {
      if (b.borrowerId !== actor) {
        throw new ForbiddenException('Дія доступна лише отримувачу');
      }

      const owner = await tx.user.findUniqueOrThrow({
        where: { id: b.listing.ownerId },
        select: { contact: true },
      });

      return { contact: owner.contact, canSendMessage: !b.message };
    });
  }

  @Post(':id/message')
  send(@Req() req: AuthRequest, @Param('id') id: string, @Body() body: unknown) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Введіть повідомлення від 1 до 500 символів');
    }
    const data = body as { text?: unknown };
    const text = typeof data.text === 'string' ? data.text.trim() : '';

    if (Object.keys(data).length !== 1 || !text || text.length > 500) {
      throw new BadRequestException('Введіть повідомлення від 1 до 500 символів');
    }

    const actor = req.auth.userId;

    return this.bookings.withActive(id, actor, async (tx, b) => {
      if (b.borrowerId !== actor) {
        throw new ForbiddenException('Дія доступна лише отримувачу');
      }
      if (b.message) throw new ConflictException('Повідомлення вже надіслане');

      const message = await tx.reservationMessage.create({
        data: { reservationId: id, text },
        select: { id: true, createdAt: true },
      });

      await this.notifications.record(tx, {
        recipientId: b.listing.ownerId,
        reservationId: id,
        kind: 'message',
      });

      return message;
    });
  }
}
