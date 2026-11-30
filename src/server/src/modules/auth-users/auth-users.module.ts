import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from '../../prisma/prisma.module';
import { AUTH_USERS } from './auth.contract';
import { AuthUsersController } from './auth-users.controller';
import { AuthUsersService } from './auth-users.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { jwtOptions } from './auth.config';
import { SessionGuard } from './session.guard';

@Module({
  imports: [
    PrismaModule,
    JwtModule.registerAsync({ useFactory: jwtOptions }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 20 }]),
  ],
  controllers: [AuthUsersController, AuthController],
  providers: [AuthService, SessionGuard, { provide: AUTH_USERS, useClass: AuthUsersService }],
  exports: [AUTH_USERS, AuthService, SessionGuard],
})
export class AuthUsersModule {}
