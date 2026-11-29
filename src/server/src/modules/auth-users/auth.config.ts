import { ServiceUnavailableException } from '@nestjs/common';
import type { JwtModuleOptions } from '@nestjs/jwt';

export const SESSION_SECONDS = 3600;
export const ACTIVATION_SECONDS = 900;
export const MAX_ATTEMPTS = 5;
export const LOGIN_LOCK_MS = 15 * 60_000;
export const RESEND_COOLDOWN_MS = 60_000;

export function jwtOptions(): JwtModuleOptions {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('Налаштуй JWT_SECRET: щонайменше 32 випадкові байти у кореневому .env');
  }
  return {
    secret,
    signOptions: {
      algorithm: 'HS256',
      issuer: 'EcoShare',
      audience: 'EcoShare',
      expiresIn: SESSION_SECONDS,
    },
    verifyOptions: { algorithms: ['HS256'], issuer: 'EcoShare', audience: 'EcoShare' },
  };
}

export function trainingActivationCode(): string {
  const code = process.env.AUTH_ACTIVATION_CODE;
  if (!['development', 'test'].includes(process.env.NODE_ENV ?? 'development') ||
      !code || !/^\d{4,8}$/.test(code)) {
    throw new ServiceUnavailableException('Учбова активація не налаштована; доставка листів ще не реалізована');
  }
  return code;
}
