import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createDealInStore,
  getSafuSnapshot,
  listDealsFromStore,
  listPendingDepositsFromStore,
  subscribeSafuStore,
  type CreateDealInput,
  type DealWithParticipants,
} from '@/lib/safu-store';
import { isDemoMode, supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import type { Database } from '@/types/database';

export type DealRow = Database['public']['Tables']['deals']['Row'];
export type { DealWithParticipants, CreateDealInput };

/**
 * Live reference to seeded / persisted deals for backward compatibility with existing forms.
 */
export const FALLBACK_DEALS: DealWithParticipants[] = getSafuSnapshot().deals;

export function useDeals(filter?: 'all' | 'active' | 'completed' | 'disputed') {
  const { user, session } = useAuth();
  const queryClient = useQueryClient();

  useEffect(() => {
    return subscribeSafuStore(() => {
      queryClient.invalidateQueries({ queryKey: ['deals'] });
      queryClient.invalidateQueries({ queryKey: ['pending-deposits'] });
    });
  }, [queryClient]);

  return useQuery({
    queryKey: ['deals', user?.id, Boolean(session), filter],
    queryFn: async (): Promise<DealWithParticipants[]> => {
      const localDeals = listDealsFromStore(filter);

      // Demo personas (no real Supabase Auth session) read strictly from unified local store
      if (isDemoMode || !user || !session) {
        return localDeals;
      }

      try {
        const { data, error } = await supabase
          .from('deals')
          .select(`
            *,
            buyer:profiles!deals_buyer_id_fkey(display_name, email),
            seller:profiles!deals_seller_id_fkey(display_name, email)
          `)
          .order('created_at', { ascending: false });

        if (error || !data || data.length === 0) {
          return localDeals;
        }

        // Merge local-only deals (created offline/demo) with remote deals by ID
        const mergedMap = new Map<string, DealWithParticipants>();
        for (const row of data as unknown as DealWithParticipants[]) {
          mergedMap.set(row.id, row);
        }
        for (const local of listDealsFromStore()) {
          if (!mergedMap.has(local.id)) {
            mergedMap.set(local.id, local);
          }
        }
        const merged = Array.from(mergedMap.values()).sort(
          (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
        );
        if (!filter || filter === 'all') return merged;
        if (filter === 'active') {
          return merged.filter((d) =>
            ['CREATED', 'PAYMENT_SUBMITTED', 'PAYMENT_REJECTED', 'FUNDED', 'HELD', 'DELIVERED', 'PAYOUT_PENDING'].includes(d.status),
          );
        }
        if (filter === 'completed') {
          return merged.filter((d) =>
            ['CONFIRMED', 'RELEASED', 'CANCELLED', 'REFUNDED'].includes(d.status),
          );
        }
        return merged.filter((d) => d.status === 'DISPUTED');
      } catch {
        return localDeals;
      }
    },
    staleTime: 0,
  });
}

export function useCreateDeal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreateDealInput): Promise<DealWithParticipants> => {
      return createDealInStore(input);
    },
    onSuccess: (created) => {
      queryClient.setQueryData(['deal', created.id], (old: any) => old ?? undefined);
      queryClient.invalidateQueries({ queryKey: ['deals'] });
      queryClient.invalidateQueries({ queryKey: ['deal', created.id] });
    },
  });
}

export function usePendingDeposits() {
  const queryClient = useQueryClient();

  useEffect(() => {
    return subscribeSafuStore(() => {
      queryClient.invalidateQueries({ queryKey: ['pending-deposits'] });
    });
  }, [queryClient]);

  return useQuery({
    queryKey: ['pending-deposits'],
    queryFn: async () => listPendingDepositsFromStore(),
    staleTime: 0,
  });
}
