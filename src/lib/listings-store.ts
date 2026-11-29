export interface Listing {
  id: string;
  seller_id: string;
  device_name: string;
  brand: string;
  condition: 'new' | 'like_new' | 'used';
  price_amount: number; // centavos, always a whole number
  price_currency: string;
  serial_number: string;
  disclosure: string;
  created_at: string;
}

// Temporary list until the real database table exists
export const FALLBACK_LISTINGS: Listing[] = [];