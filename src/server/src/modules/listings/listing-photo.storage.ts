import {
  BadRequestException,
  FileTypeValidator,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export interface UploadedListingPhoto {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

const extensionByMime = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

@Injectable()
export class ListingPhotoStorage {
  private readonly logger = new Logger(ListingPhotoStorage.name);
  private readonly directory = resolve(
    process.env.LISTINGS_UPLOAD_DIR || resolve(__dirname, '../../../uploads'),
  );
  private readonly validator = new FileTypeValidator({
    fileType: /^image\/(?:jpeg|png|webp)$/,
    overrideMimeType: true,
  });

  async save(photo: UploadedListingPhoto) {
    const byteSize = photo.buffer.length;
    if (byteSize > MAX_PHOTO_BYTES) {
      throw new PayloadTooLargeException('Фото має займати не більше 5 МБ');
    }

    // Use the detected MIME type even when the browser sent a generic one.
    const detected = { ...photo };
    if (!byteSize || !await this.validator.isValid(detected)) {
      throw new BadRequestException('Дозволені лише фото у форматах JPEG, PNG або WebP');
    }
    const mimeType = detected.mimetype;
    const extension = extensionByMime.get(mimeType);
    if (!extension) throw new BadRequestException('Некоректний формат фото');

    await mkdir(this.directory, { recursive: true });
    const filePath = randomUUID() + '.' + extension;
    const file = await open(this.resolveFile(filePath), 'wx', 0o600);
    try {
      await file.writeFile(photo.buffer);
      await file.close();
    } catch (error) {
      await file.close().catch(() => undefined);
      await this.remove(filePath);
      throw error;
    }
    return { filePath, mimeType, byteSize };
  }

  async read(filePath: string): Promise<Buffer> {
    try {
      return await readFile(this.resolveFile(filePath));
    } catch (error) {
      if (isMissingFile(error)) throw new NotFoundException('Фото не знайдено');
      throw error;
    }
  }

  // Metadata and the filesystem cannot share a transaction. Cleanup must not
  // hide the original error or turn a committed edit into an HTTP failure.
  async remove(filePath: string): Promise<void> {
    try {
      await unlink(this.resolveFile(filePath));
    } catch (error) {
      if (!isMissingFile(error)) this.logger.warn('Не вдалося видалити фото ' + filePath);
    }
  }

  private resolveFile(filePath: string): string {
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:jpg|png|webp)$/.test(filePath)) {
      throw new NotFoundException('Фото не знайдено');
    }
    return resolve(this.directory, filePath);
  }
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
