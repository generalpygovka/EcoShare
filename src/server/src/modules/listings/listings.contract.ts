export type FeedStatus = 'available' | 'reserved';

export interface FeedFilters {
  categoryId?: string;
  dormitory?: string;
  buildingId?: string;
  status?: FeedStatus;
}

export interface ListingView {
  id: string;
  title: string;
  description: string;
  category: string;
  dormitory: string;
  status: FeedStatus;
  ownerName: string;
  photoUrl: string | null;
}

export interface IListings {
  list(search?: string, filters?: FeedFilters): Promise<ListingView[]>;
}

export const LISTINGS = Symbol('LISTINGS');

export function listingPhotoUrl(listingId: string, photoId?: string): string | null {
  return photoId
    ? '/api/listings/' + encodeURIComponent(listingId) + '/photo?v=' + encodeURIComponent(photoId)
    : null;
}
