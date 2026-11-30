export type FeedStatus = 'available' | 'reserved';
export type ListingStatus = FeedStatus | 'draft' | 'transferred' | 'closed' | 'expired' | 'hidden';

export interface ListingFilters {
  search?: string;
  categoryId?: string;
  dormitory?: string;
  buildingId?: string;
  status?: FeedStatus | '';
}

export interface Category {
  id: string;
  name: string;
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

export interface OwnedListing extends Omit<ListingView, 'ownerName' | 'status'> {
  status: ListingStatus;
  categoryId: string;
  buildingId: string;
  buildingName: string;
  quantity: number;
  condition: string;
}
