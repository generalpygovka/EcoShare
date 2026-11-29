import { BadRequestException } from '@nestjs/common';

function object(body: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some((key) => !keys.includes(key))) {
    throw new BadRequestException('Некоректні поля запиту');
  }
  return body as Record<string, unknown>;
}

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new BadRequestException(`Некоректне поле ${field}`);
  }
  return value.trim();
}

function email(value: unknown): string {
  const result = text(value, 'email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) {
    throw new BadRequestException('Некоректний email');
  }
  return result;
}

function universityEmail(value: unknown): string {
  const result = email(value);
  const domain = result.slice(result.lastIndexOf('@') + 1);
  // Match DNS labels, not substrings: accept kpi.ua and its subdomains only.
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*kpi\.ua$/.test(domain)) {
    throw new BadRequestException('Реєстрація доступна лише для пошти kpi.ua або його піддоменів, наприклад edu.kpi.ua');
  }
  return result;
}

function password(value: unknown): string {
  if (typeof value !== 'string' || value.length < 8 || Buffer.byteLength(value, 'utf8') > 72) {
    throw new BadRequestException('Пароль: від 8 символів і не більше 72 байтів UTF-8');
  }
  return value;
}

function contact(value: unknown): string | null {
  if (value === null || value === '') return null;
  return text(value, 'contact', 200);
}

export function registrationInput(body: unknown) {
  const data = object(body, ['email', 'password', 'displayName', 'buildingId', 'contact']);
  return {
    email: universityEmail(data.email),
    password: password(data.password),
    displayName: text(data.displayName, 'displayName', 100),
    buildingId: text(data.buildingId, 'buildingId', 100),
    contact: data.contact === undefined ? null : contact(data.contact),
  };
}

export function loginInput(body: unknown) {
  const data = object(body, ['email', 'password']);
  return { email: email(data.email), password: password(data.password) };
}

export function emailInput(body: unknown) {
  return email(object(body, ['email']).email);
}

export function activationInput(body: unknown) {
  const data = object(body, ['email', 'code']);
  if (typeof data.code !== 'string' || !/^\d{4}$/.test(data.code)) {
    throw new BadRequestException('Код має містити рівно 4 цифри');
  }
  return { email: email(data.email), code: data.code };
}

export function profileInput(body: unknown) {
  const data = object(body, ['displayName', 'buildingId', 'contact', 'notificationsEnabled']);
  if (Object.keys(data).length === 0) throw new BadRequestException('Не вказано змін профілю');
  const result: {
    displayName?: string;
    buildingId?: string;
    contact?: string | null;
    notificationsEnabled?: boolean;
  } = {};
  if ('displayName' in data) result.displayName = text(data.displayName, 'displayName', 100);
  if ('buildingId' in data) result.buildingId = text(data.buildingId, 'buildingId', 100);
  if ('contact' in data) result.contact = contact(data.contact);
  if ('notificationsEnabled' in data) {
    if (typeof data.notificationsEnabled !== 'boolean') {
      throw new BadRequestException('notificationsEnabled має бути boolean');
    }
    result.notificationsEnabled = data.notificationsEnabled;
  }
  return result;
}
