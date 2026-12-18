import { isDemoMode } from '@/lib/supabase';
import { QueryClient } from '@tanstack/react-query';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import { persistQueryClient } from '@tanstack/react-query-persist-client';

/**
 * 24-hour cache persistence for offline read support
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      gcTime: 1000 * 60 * 60 * 24, // 24 hours
      retry: 2,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      networkMode: 'offlineFirst',
    },
    mutations: {
      networkMode: 'offlineFirst',
    },
  },
});

/**
 * Persister using localStorage with a SafeSwap-specific cache key
 */
export const queryPersister = createSyncStoragePersister({
  storage: typeof window !== 'undefined' ? window.localStorage : undefined,
  key: 'SAFESWAP_DEMO_QUERY_CACHE',
});

// Initialize persistence cleanly in browser runtime
if (typeof window !== 'undefined') {
  // Discard pre-guard cache entries and keep authenticated queries in memory.
  window.localStorage.removeItem('SAFESWAP_QUERY_OFFLINE_CACHE');
}

if (typeof window !== 'undefined' && isDemoMode) {
  persistQueryClient({
    queryClient,
    persister: queryPersister,
    maxAge: 1000 * 60 * 60 * 24, // 24 hours
  });
}
