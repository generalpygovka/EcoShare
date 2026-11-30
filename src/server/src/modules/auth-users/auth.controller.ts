import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { activationInput, emailInput, loginInput, registrationInput } from './auth.input';
import { SessionGuard } from './session.guard';
import type { AuthRequest } from './session.guard';

@Controller('auth')
@UseGuards(ThrottlerGuard)
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Get('buildings')
  buildings() {
    return this.auth.buildings();
  }

  @Post('register')
  register(@Body() body: unknown) {
    return this.auth.register(registrationInput(body));
  }

  @Post('activate')
  @HttpCode(200)
  activate(@Body() body: unknown) {
    return this.auth.activate(activationInput(body));
  }

  @Post('resend-activation')
  @HttpCode(200)
  resend(@Body() body: unknown) {
    return this.auth.resend(emailInput(body));
  }

  @Post('login')
  @HttpCode(200)
  login(@Body() body: unknown) {
    return this.auth.login(loginInput(body));
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  logout(@Req() request: AuthRequest) {
    return this.auth.logout(request.auth);
  }
}
