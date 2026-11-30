import { Controller, Get, Header, HttpCode, Module, Param, Post, Req, UseGuards } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AuthUsersModule } from '../auth-users/auth-users.module';
import { SessionGuard, type AuthRequest } from '../auth-users/session.guard';
import { NotificationsModule } from '../notifications/notifications.module';
import { ReservationsService } from './reservations.service';
import { ReservationContactController } from './reservation-contact.controller';

@Controller()
@UseGuards(SessionGuard)
class ReservationsController {
  constructor(private readonly bookings: ReservationsService) {}

  @Post('listings/:id/reserve')
  reserve(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.bookings.reserve(id, req.auth.userId);
  }

  @Get('reservations')
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: AuthRequest) {
    return this.bookings.list(req.auth.userId);
  }

  @Post('reservations/:id/cancel')
  @HttpCode(200)
  cancel(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.bookings.cancel(id, req.auth.userId);
  }

  @Post('reservations/:id/transfer')
  @HttpCode(200)
  transfer(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.bookings.transfer(id, req.auth.userId);
  }
}

@Module({
  imports: [PrismaModule, AuthUsersModule, NotificationsModule],
  controllers: [ReservationsController, ReservationContactController],
  providers: [ReservationsService],
  exports: [ReservationsService],
})
export class ReservationsModule {}
