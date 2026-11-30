
import { BadRequestException } from '@nestjs/common';

export function requiredText(value: unknown, field: string): string {
    const text = typeof value === 'string' ? value.trim() : '';

    if (!text || text.length > 500) {
        throw new BadRequestException(field + ': від 1 до 500 символів');
    }

    return text;
}
