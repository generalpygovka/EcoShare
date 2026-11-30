import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { ListingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ReservationsService } from '../reservations/reservations.service';
import { ListingPhotoStorage, type UploadedListingPhoto } from './listing-photo.storage';
import { listingPhotoUrl } from './listings.contract';
import type { ListingWriteInput } from './listing-write.input';

const editableStatuses: ListingStatus[] = ['available', 'reserved'];
const ownedListingSelect = {
  id: true,
  title: true,
  description: true,
  quantity: true,
  condition: true,
  status: true,
  categoryId: true,
  buildingId: true,
  category: { select: { name: true } },
  building: { select: { name: true, dormitory: { select: { name: true } } } },
  photos: { select: { id: true }, take: 1, orderBy: { id: 'asc' } },
} satisfies Prisma.ListingSelect;

type OwnedListingRow = Prisma.ListingGetPayload<{ select: typeof ownedListingSelect }>;
type AccessRow = { ownerId: string; status: ListingStatus } | null;

function ownListingView({ category, building, photos, ...fields }: OwnedListingRow) {
  return {
    ...fields,
    category: category.name,
    buildingName: building.name,
    dormitory: building.dormitory.name,
    photoUrl: listingPhotoUrl(fields.id, photos[0]?.id),
  };
}

@Injectable()
export class ListingManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ListingPhotoStorage,
    private readonly reservations: ReservationsService,
  ) {}

  categories() {
    return this.prisma.category.findMany({
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  async mine(ownerId: string) {
    const rows = await this.prisma.listing.findMany({
      where: { ownerId },
      select: ownedListingSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return rows.map(ownListingView);
  }

  async create(ownerId: string, input: ListingWriteInput, photo?: UploadedListingPhoto) {
    if (!photo) throw new BadRequestException('Додайте фото оголошення');

    await this.requireCategory(input.categoryId);
    const owner = await this.prisma.user.findUnique({
      where: { id: ownerId },
      select: { buildingId: true },
    });
    if (!owner) throw new UnauthorizedException();

    const saved = await this.storage.save(photo);
    try {
      const row = await this.prisma.listing.create({
        data: {
          ...input,
          ownerId,
          buildingId: owner.buildingId,
          status: 'available',
          photos: { create: saved },
        },
        select: ownedListingSelect,
      });
      return ownListingView(row);
    } catch (error) {
      await this.storage.remove(saved.filePath);
      throw error;
    }
  }

  async update(ownerId: string, id: string, input: ListingWriteInput, photo?: UploadedListingPhoto) {
    // Check access before writing a file. updateOwned repeats the check atomically.
    const existing = await this.prisma.listing.findUnique({
      where: { id },
      select: { ownerId: true, status: true },
    });
    this.assertChangeAllowed(existing, ownerId, editableStatuses);
    await this.requireCategory(input.categoryId);

    const saved = photo ? await this.storage.save(photo) : undefined;
    const previousFiles: string[] = [];
    let updated: OwnedListingRow;

    try {
      updated = await this.prisma.$transaction(async (tx) => {
        // This update locks the listing before reading the previous photo.
        await this.updateOwned(tx, ownerId, id, editableStatuses, {
          ...input,
          lastActivityAt: new Date(),
        });

        if (saved) {
          const old = await tx.listingPhoto.findMany({
            where: { listingId: id },
            select: { filePath: true },
          });
          previousFiles.push(...old.map(({ filePath }) => filePath));
          await tx.listingPhoto.deleteMany({ where: { listingId: id } });
          await tx.listingPhoto.create({ data: { listingId: id, ...saved } });
        }

        return tx.listing.findUniqueOrThrow({ where: { id }, select: ownedListingSelect });
      });
    } catch (error) {
      if (saved) await this.storage.remove(saved.filePath);
      throw error;
    }

    await Promise.all(previousFiles.map((filePath) => this.storage.remove(filePath)));
    return ownListingView(updated);
  }

  close(ownerId: string, id: string) {
    return this.transition(ownerId, id, editableStatuses, 'closed');
  }

  renew(ownerId: string, id: string) {
    return this.transition(ownerId, id, ['expired'], 'available');
  }

  async readPhoto(viewerId: string, id: string) {
    const row = await this.prisma.listing.findFirst({
      where: {
        id,
        OR: [{ ownerId: viewerId }, { status: { in: editableStatuses } }],
      },
      select: {
        photos: { select: { filePath: true, mimeType: true }, take: 1, orderBy: { id: 'asc' } },
      },
    });
    const photo = row?.photos[0];
    if (!photo) throw new NotFoundException('Фото не знайдено');
    return { buffer: await this.storage.read(photo.filePath), mimeType: photo.mimeType };
  }

  private async transition(ownerId: string, id: string, from: ListingStatus[], status: ListingStatus) {
    const row = await this.prisma.$transaction(async (tx) => {
      await this.updateOwned(tx, ownerId, id, from, { status, lastActivityAt: new Date() });
      if (status === 'closed') await this.reservations.cancelForClosedListing(tx, id);
      return tx.listing.findUniqueOrThrow({ where: { id }, select: ownedListingSelect });
    });
    return ownListingView(row);
  }

  private async requireCategory(categoryId: string) {
    const category = await this.prisma.category.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });
    if (!category) throw new BadRequestException('Категорію не знайдено');
  }

  private async updateOwned(
    tx: Prisma.TransactionClient,
    ownerId: string,
    id: string,
    statuses: ListingStatus[],
    data: Prisma.ListingUncheckedUpdateManyInput,
  ): Promise<void> {
    const { count } = await tx.listing.updateMany({
      where: { id, ownerId, status: { in: statuses } },
      data,
    });
    if (count > 0) return;

    const existing = await tx.listing.findUnique({
      where: { id },
      select: { ownerId: true, status: true },
    });
    this.assertChangeAllowed(existing, ownerId, statuses);
    throw new ConflictException('Стан оголошення змінився. Оновіть список і спробуйте ще раз');
  }

  private assertChangeAllowed(listing: AccessRow, ownerId: string, statuses: ListingStatus[]): void {
    if (!listing) throw new NotFoundException('Оголошення не знайдено');
    if (listing.ownerId !== ownerId) throw new ForbiddenException('Це не ваше оголошення');
    if (!statuses.includes(listing.status)) {
      throw new ConflictException('Дія недоступна для поточного статусу оголошення');
    }
  }
}
