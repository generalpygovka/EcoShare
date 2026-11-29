import { Body, Controller, Get, Inject, NotFoundException, Patch, Req, UseGuards } from '@nestjs/common';
import { AUTH_USERS } from './auth.contract';
import type { IAuthUsers } from './auth.contract';
import { AuthService } from './auth.service';
import { profileInput } from './auth.input';
import { SessionGuard } from './session.guard';
import type { AuthRequest } from './session.guard';

@Controller('users')
export class AuthUsersController {
  constructor(
    @Inject(AUTH_USERS) private readonly users: IAuthUsers,
    private readonly auth: AuthService,
  ) {}

  @Get('me')
  @UseGuards(SessionGuard)
  me(@Req() request: AuthRequest) {
    return this.auth.profile(request.auth.userId);
  }

  @Patch('me')
  @UseGuards(SessionGuard)
  update(@Req() request: AuthRequest, @Body() body: unknown) {
    return this.auth.updateProfile(request.auth.userId, profileInput(body));
  }

  @Get('demo')
  async demo() {
    const user = await this.users.findPublicById('resident-demo');
    if (!user) throw new NotFoundException('Демо-користувача не знайдено');
    return user;
  }
}
