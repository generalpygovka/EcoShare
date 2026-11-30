import {
  BadRequestException, ConflictException, ForbiddenException, HttpException,
  HttpStatus, Injectable, NotFoundException, UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { compare, hash } from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ACTIVATION_SECONDS, LOGIN_LOCK_MS, MAX_ATTEMPTS, RESEND_COOLDOWN_MS,
  SESSION_SECONDS, trainingActivationCode,
} from './auth.config';
import type { activationInput, loginInput, profileInput, registrationInput } from './auth.input';
import type { SessionPrincipal } from './session.guard';

const profileSelect = {
  id: true, displayName: true, email: true, contact: true,
  notificationsEnabled: true, role: true, active: true, buildingId: true,
  building: { select: { name: true, dormitory: { select: { name: true } } } },
} satisfies Prisma.UserSelect;

type ProfileRecord = Prisma.UserGetPayload<{ select: typeof profileSelect }>;

function ownProfile(user: ProfileRecord) {
  return {
    id: user.id, displayName: user.displayName, email: user.email, contact: user.contact,
    notificationsEnabled: user.notificationsEnabled, role: user.role, active: user.active,
    buildingId: user.buildingId, buildingName: user.building.name,
    dormitory: user.building.dormitory.name,
  };
}

function tooMany(message: string): never {
  throw new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
}

@Injectable()
export class AuthService {
  private readonly dummyHash = hash(randomUUID(), 12);

  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  async buildings() {
    const buildings = await this.prisma.building.findMany({
      select: { id: true, name: true, dormitory: { select: { name: true } } },
      orderBy: [{ dormitory: { name: 'asc' } }, { name: 'asc' }, { id: 'asc' }],
    });
    return buildings.map((building) => ({
      id: building.id,
      name: building.name,
      dormitory: building.dormitory.name,
    }));
  }

  async register(input: ReturnType<typeof registrationInput>) {
    const code = trainingActivationCode();
    await this.requireBuilding(input.buildingId);
    const [passwordHash, activationCodeHash] = await Promise.all([
      hash(input.password, 12), hash(code, 12),
    ]);
    try {
      await this.prisma.user.create({
        data: {
          email: input.email, displayName: input.displayName, contact: input.contact,
          buildingId: input.buildingId, passwordHash, activationCodeHash,
          activationExpiresAt: new Date(Date.now() + ACTIVATION_SECONDS * 1000),
          active: false, role: 'resident',
        },
        select: { id: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Цей email уже зареєстрований');
      }
      this.rethrowBuildingError(error);
    }
    return { email: input.email, activationRequired: true, expiresIn: ACTIVATION_SECONDS };
  }

  async activate(input: ReturnType<typeof activationInput>) {
    const result = await this.prisma.$transaction(async (db) => {
      // Serialize attempts per account; failed attempts must commit before returning an HTTP error.
      await db.$queryRaw`SELECT "id" FROM "User" WHERE "email" = ${input.email} FOR UPDATE`;
      const user = await db.user.findUnique({ where: { email: input.email } });
      if (!user) return 'invalid';
      if (user.active) return 'ok';
      if (!user.activationCodeHash || !user.activationExpiresAt ||
          user.activationExpiresAt.getTime() <= Date.now()) return 'expired';
      if (user.activationAttempts >= MAX_ATTEMPTS) return 'locked';
      if (!await compare(input.code, user.activationCodeHash)) {
        await db.user.update({ where: { id: user.id }, data: { activationAttempts: { increment: 1 } } });
        return 'invalid';
      }
      await db.user.update({
        where: { id: user.id },
        data: { active: true, activationCodeHash: null, activationExpiresAt: null, activationAttempts: 0 },
      });
      return 'ok';
    });
    if (result === 'locked') tooMany('Забагато спроб активації; запроси новий код');
    if (result !== 'ok') throw new BadRequestException('Код неправильний або прострочений');
    return { activated: true };
  }

  async resend(email: string) {
    const activationCodeHash = await hash(trainingActivationCode(), 12);
    await this.prisma.$transaction(async (db) => {
      await db.$queryRaw`SELECT "id" FROM "User" WHERE "email" = ${email} FOR UPDATE`;
      const user = await db.user.findUnique({ where: { email } });
      if (!user || user.active) return;
      const now = Date.now();
      const issuedAt = (user.activationExpiresAt?.getTime() ?? 0) - ACTIVATION_SECONDS * 1000;
      if (now - issuedAt < RESEND_COOLDOWN_MS) return;
      await db.user.update({
        where: { id: user.id },
        data: {
          activationCodeHash, activationExpiresAt: new Date(now + ACTIVATION_SECONDS * 1000),
          activationAttempts: 0,
        },
      });
    });
    return { message: 'Якщо акаунт очікує активації, код оновлено. Повторний запит доступний через 60 секунд.' };
  }

  async login(input: ReturnType<typeof loginInput>) {
    const result = await this.prisma.$transaction(async (db) => {
      await db.$queryRaw`SELECT "id" FROM "User" WHERE "email" = ${input.email} FOR UPDATE`;
      const user = await db.user.findUnique({ where: { email: input.email } });
      const now = Date.now();
      if (user?.loginLockedUntil && user.loginLockedUntil.getTime() > now) return { error: 'locked' } as const;
      const valid = await compare(input.password, user?.passwordHash ?? await this.dummyHash);
      if (!user || !valid) {
        if (user) {
          const attempts = (user.loginLockedUntil ? 0 : user.failedLoginAttempts) + 1;
          await db.user.update({
            where: { id: user.id },
            data: {
              failedLoginAttempts: attempts,
              loginLockedUntil: attempts >= MAX_ATTEMPTS ? new Date(now + LOGIN_LOCK_MS) : null,
            },
          });
        }
        return { error: 'credentials' } as const;
      }
      if (!user.active) return { error: 'inactive' } as const;
      if (user.blockedUntil && user.blockedUntil.getTime() > now) return { error: 'blocked' } as const;
      const updated = await db.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, loginLockedUntil: null },
        select: profileSelect,
      });
      const session = await db.authSession.create({
        data: { userId: user.id, expiresAt: new Date(now + SESSION_SECONDS * 1000) },
      });
      const accessToken = await this.jwt.signAsync({ sub: user.id, jti: session.id });
      return {
        accessToken, tokenType: 'Bearer' as const, expiresIn: SESSION_SECONDS, user: ownProfile(updated),
      };
    });
    if ('error' in result) {
      if (result.error === 'locked') tooMany('Вхід тимчасово заблоковано на 15 хвилин');
      if (result.error === 'inactive') throw new ForbiddenException('Спочатку активуй акаунт');
      if (result.error === 'blocked') throw new ForbiddenException('Акаунт тимчасово заблокований');
      throw new UnauthorizedException('Неправильний email або пароль');
    }
    return result;
  }

  async authenticate(token: string): Promise<SessionPrincipal> {
    let payload: { sub?: unknown; jti?: unknown; exp?: unknown };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException('Недійсний або прострочений токен');
    }
    if (!payload || typeof payload.sub !== 'string' || typeof payload.jti !== 'string' ||
        typeof payload.exp !== 'number') throw new UnauthorizedException();
    const session = await this.prisma.authSession.findUnique({
      where: { id: payload.jti },
      select: {
        id: true, userId: true, expiresAt: true,
        user: { select: { active: true, blockedUntil: true, role: true } },
      },
    });
    if (!session || session.userId !== payload.sub || session.expiresAt.getTime() <= Date.now() ||
        !session.user.active) throw new UnauthorizedException('Сесія завершена');
    if (session.user.blockedUntil && session.user.blockedUntil.getTime() > Date.now()) {
      throw new ForbiddenException('Акаунт тимчасово заблокований');
    }
    return { userId: session.userId, sessionId: session.id, role: session.user.role };
  }

  async profile(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: profileSelect });
    if (!user) throw new NotFoundException('Користувача не знайдено');
    return ownProfile(user);
  }

  async updateProfile(userId: string, input: ReturnType<typeof profileInput>) {
    if (input.buildingId) await this.requireBuilding(input.buildingId);
    try {
      return ownProfile(await this.prisma.user.update({
        where: { id: userId }, data: input, select: profileSelect,
      }));
    } catch (error) {
      this.rethrowBuildingError(error);
    }
  }

  async logout(principal: SessionPrincipal) {
    await this.prisma.authSession.deleteMany({ where: { id: principal.sessionId, userId: principal.userId } });
    return { message: 'Вихід виконано' };
  }

  private async requireBuilding(id: string) {
    if (!await this.prisma.building.findUnique({ where: { id }, select: { id: true } })) {
      throw new BadRequestException('Невідомий корпус гуртожитку');
    }
  }

  private rethrowBuildingError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      throw new BadRequestException('Невідомий корпус гуртожитку');
    }
    throw error;
  }
}
