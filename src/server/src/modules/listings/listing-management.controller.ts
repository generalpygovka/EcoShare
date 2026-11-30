import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SessionGuard, type AuthRequest } from '../auth-users/session.guard';
import { ListingManagementService } from './listing-management.service';
import { MAX_PHOTO_BYTES, type UploadedListingPhoto } from './listing-photo.storage';
import { listingWriteInput } from './listing-write.input';

const listingPhotoInterceptor = FileInterceptor('photo', {
  // Multer signals the limit when reached. Storage enforces the inclusive 5 MiB cap.
  limits: { fileSize: MAX_PHOTO_BYTES + 1, files: 1, fields: 5, fieldSize: 8_192 },
});

@Controller('listings')
@UseGuards(SessionGuard)
export class ListingManagementController {
  constructor(private readonly management: ListingManagementService) {}

  @Get('categories')
  categories() {
    return this.management.categories();
  }

  @Get('mine')
  mine(@Req() request: AuthRequest) {
    return this.management.mine(request.auth.userId);
  }

  @Post()
  @UseInterceptors(listingPhotoInterceptor)
  create(
    @Req() request: AuthRequest,
    @Body() body: unknown,
    @UploadedFile() photo?: UploadedListingPhoto,
  ) {
    return this.management.create(request.auth.userId, listingWriteInput(body), photo);
  }

  @Patch(':id')
  @UseInterceptors(listingPhotoInterceptor)
  update(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
    @UploadedFile() photo?: UploadedListingPhoto,
  ) {
    return this.management.update(request.auth.userId, id, listingWriteInput(body), photo);
  }

  @Post(':id/close')
  @HttpCode(200)
  close(@Req() request: AuthRequest, @Param('id') id: string) {
    return this.management.close(request.auth.userId, id);
  }

  @Post(':id/renew')
  @HttpCode(200)
  renew(@Req() request: AuthRequest, @Param('id') id: string) {
    return this.management.renew(request.auth.userId, id);
  }

  @Get(':id/photo')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async photo(@Req() request: AuthRequest, @Param('id') id: string) {
    const { buffer, mimeType } = await this.management.readPhoto(request.auth.userId, id);
    return new StreamableFile(buffer, { type: mimeType });
  }
}
