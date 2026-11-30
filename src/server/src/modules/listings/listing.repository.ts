import type { Listing } from './listing.entity';
import type { FeedFilters } from './listings.contract';

export interface IListingRepository {
  findForFeed(search?: string, filters?: FeedFilters): Promise<readonly Listing[]>;
}

export const LISTING_REPOSITORY = Symbol('LISTING_REPOSITORY');
