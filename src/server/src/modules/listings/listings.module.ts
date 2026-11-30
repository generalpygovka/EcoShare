import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUsersModule } from '../auth-users/auth-users.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { LISTINGS } from './listings.contract';
import { LISTING_REPOSITORY } from './listing.repository';
import { ListingsController } from './listings.controller';
import { ListingManagementController } from './listing-management.controller';
import { ListingManagementService } from './listing-management.service';
import { ListingPhotoStorage } from './listing-photo.storage';
import { ListingExpirationService } from './listing-expiration.service';
import { ListingsService } from './listings.service';
import { PrismaListingRepository } from './prisma-listing.repository';

@Module({
  imports: [PrismaModule, AuthUsersModule, ReservationsModule],
  controllers: [ListingsController, ListingManagementController],
  providers: [
    {
      provide: LISTING_REPOSITORY,
      useFactory: (prisma: PrismaService) => new PrismaListingRepository(prisma),
      inject: [PrismaService],
    },
    { provide: LISTINGS, useClass: ListingsService },
    ListingManagementService,
    ListingPhotoStorage,
    ListingExpirationService,
  ],
  exports: [LISTINGS],
})
export class ListingsModule {}
