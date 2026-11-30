
import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AuthUsersModule } from '../auth-users/auth-users.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { ModerationController } from './moderation.controller';

@Module({
    imports: [PrismaModule, AuthUsersModule, ReservationsModule],
    controllers: [ModerationController],
})
export class ModerationModule {}
