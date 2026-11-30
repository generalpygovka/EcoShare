import type { Prisma, PrismaClient } from '@prisma/client';
import { Listing } from './listing.entity';
import type { IListingRepository } from './listing.repository';
import type { FeedFilters } from './listings.contract';

export class PrismaListingRepository implements IListingRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findForFeed(search = '', filters: FeedFilters = {}): Promise<readonly Listing[]> {
    const query = search.trim().replace(/[\\%_]/g, '\\$&');
    const { categoryId, buildingId, dormitory, status } = filters;
    const where: Prisma.ListingWhereInput = {
      status: status ?? { in: ['available', 'reserved'] },
      categoryId,
      buildingId,
      ...(dormitory ? { building: { dormitory: { name: dormitory } } } : {}),
    };

    if (query) {
      where.OR = [
        { title: { contains: query, mode: 'insensitive' } },
        { description: { contains: query, mode: 'insensitive' } },
      ];
    }

    const rows = await this.prisma.listing.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        ownerId: true,
        title: true,
        description: true,
        status: true,
        photos: { select: { id: true }, take: 1, orderBy: { id: 'asc' } },
        category: { select: { name: true } },
        building: {
          select: { dormitory: { select: { name: true } } },
        },
      },
    });

    return rows.map((row) => new Listing(
      row.id,
      row.ownerId,
      row.title,
      row.description,
      row.category.name,
      row.building.dormitory.name,
      row.status,
      row.photos[0]?.id,
    ));
  }
}
