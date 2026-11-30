import { BadRequestException } from '@nestjs/common';
import type { FeedFilters } from './listings.contract';

const listingFields = ['title', 'description', 'quantity', 'condition', 'categoryId'];
const filterFields = ['search', 'categoryId', 'dormitory', 'buildingId', 'status'];

export const MAX_LISTING_QUANTITY = 2_147_483_647;

function requiredText(value: unknown, field: string, min: number, max: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < min || text.length > max) {
    throw new BadRequestException('Поле ' + field + ': від ' + min + ' до ' + max + ' символів');
  }
  return text;
}

export function listingWriteInput(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some((key) => !listingFields.includes(key))) {
    throw new BadRequestException('Некоректні поля оголошення');
  }

  const input = body as Record<string, unknown>;
  const quantityText = typeof input.quantity === 'string' ? input.quantity.trim() : '';
  const quantity = Number(quantityText);
  if (!/^[1-9]\d*$/.test(quantityText) ||
      !Number.isSafeInteger(quantity) || quantity > MAX_LISTING_QUANTITY) {
    throw new BadRequestException('Кількість має бути додатним цілим числом');
  }

  return {
    title: requiredText(input.title, 'title', 3, 80),
    description: requiredText(input.description, 'description', 1, 2000),
    condition: requiredText(input.condition, 'condition', 1, 120),
    categoryId: requiredText(input.categoryId, 'categoryId', 1, 100),
    quantity,
  };
}

export type ListingWriteInput = ReturnType<typeof listingWriteInput>;

export function listingFeedInput(input: Record<string, unknown>): { search?: string; filters: FeedFilters } {
  if (Object.keys(input).some((key) => !filterFields.includes(key))) {
    throw new BadRequestException('Невідомий фільтр оголошень');
  }

  function optionalText(field: string, max: number): string | undefined {
    const value = input[field];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || value.trim().length > max) {
      throw new BadRequestException('Некоректний параметр ' + field);
    }
    return value.trim() || undefined;
  }

  const status = optionalText('status', 20);
  if (status !== undefined && status !== 'available' && status !== 'reserved') {
    throw new BadRequestException('Некоректний статус оголошення');
  }

  return {
    search: optionalText('search', 200),
    filters: {
      status,
      categoryId: optionalText('categoryId', 100),
      dormitory: optionalText('dormitory', 160),
      buildingId: optionalText('buildingId', 100),
    },
  };
}
