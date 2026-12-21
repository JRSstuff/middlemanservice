import {
  addListingInStore,
  listListingsFromStore,
  type SafuListing,
} from '@/lib/safu-store';

export type Listing = SafuListing;

export function getListings(): Listing[] {
  return listListingsFromStore();
}

export function createListing(
  input: Omit<Listing, 'id' | 'created_at' | 'status'> & { status?: Listing['status'] },
): Listing {
  return addListingInStore(input);
}

/** Convenience getter keeping backward compatibility with branch imports. */
export const FALLBACK_LISTINGS: Listing[] = listListingsFromStore();
