import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth-users/session.guard';
import { LISTINGS } from './listings.contract';
import type { IListings } from './listings.contract';
import { listingFeedInput } from './listing-write.input';

@Controller('listings')
@UseGuards(SessionGuard)
export class ListingsController {
  constructor(@Inject(LISTINGS) private readonly listings: IListings) {}

  @Get()
  list(@Query() input: Record<string, unknown>) {
    const { search, filters } = listingFeedInput(input);
    return this.listings.list(search, filters);
  }
}
