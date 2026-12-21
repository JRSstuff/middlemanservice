import { useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  confirmReceiptInStore,
  getDealFromStore,
  getSafuSnapshot,
  hasActiveSupabaseSession,
  isDemoUserId,
  subscribeSafuStore,
  transitionDealInStore,
  type DealWithParticipants,
  type DeliveryProofRow,
  type PaymentRow,
  type StoredVideoEvidence,
  type TimelineRow,
} from '@/lib/safu-store';
import { isDemoMode, supabase } from '@/lib/supabase';
import type { DealStatus } from '@/types/database';

export type { TimelineRow, DeliveryProofRow, PaymentRow, StoredVideoEvidence };

export interface DealDetailData extends DealWithParticipants {
  timeline: TimelineRow[];
  deliveryProofs: DeliveryProofRow[];
  payments?: PaymentRow[];
  videos?: StoredVideoEvidence[];
}

export const FALLBACK_TIMELINES: Record<string, TimelineRow[]> = getSafuSnapshot().timelines;

export function useDeal(id?: string) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!id) return;
    return subscribeSafuStore(() => {
      queryClient.invalidateQueries({ queryKey: ['deal', id] });
    });
  }, [id, queryClient]);

  return useQuery({
    queryKey: ['deal', id],
    queryFn: async (): Promise<DealDetailData> => {
      if (!id) throw new Error('Deal ID required');

      const local = getDealFromStore(id);
      if (local) {
        return {
          ...local.deal,
          timeline: local.timeline,
          deliveryProofs: local.deliveryProofs,
          payments: local.payments,
          videos: local.videos,
        };
      }
      if (isDemoMode || !(await hasActiveSupabaseSession())) {
        throw new Error('Deal not found');
      }

      try {
        const { data: deal, error } = await supabase
          .from('deals')
          .select(`
            *,
            buyer:profiles!deals_buyer_id_fkey(display_name, email),
            seller:profiles!deals_seller_id_fkey(display_name, email)
          `)
          .eq('id', id)
          .single();

        if (error || !deal) {
          throw new Error('Deal not found');
        }

        const [{ data: timeline }, { data: deliveryProofs }] = await Promise.all([
          supabase
            .from('deal_timeline')
            .select('*')
            .eq('deal_id', id)
            .order('created_at', { ascending: true }),
          supabase
            .from('delivery_proofs')
            .select('*')
            .eq('deal_id', id)
            .order('created_at', { ascending: false }),
        ]);

        return {
          ...(deal as unknown as DealWithParticipants),
          timeline: (timeline as TimelineRow[]) || [],
          deliveryProofs: (deliveryProofs as DeliveryProofRow[]) || [],
        };
      } catch (err) {
        const retryLocal = getDealFromStore(id);
        if (retryLocal) {
          return {
            ...retryLocal.deal,
            timeline: retryLocal.timeline,
            deliveryProofs: retryLocal.deliveryProofs,
            payments: retryLocal.payments,
            videos: retryLocal.videos,
          };
        }
        throw err;
      }
    },
    enabled: Boolean(id),
    staleTime: 0,
  });
}

export function useTransitionDeal(dealId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      targetStatus,
      action,
      note,
      actorId,
      metadata = {},
    }: {
      targetStatus: DealStatus;
      action: string;
      note?: string;
      actorId?: string | null;
      metadata?: Record<string, any>;
    }) => {
      if (['FUNDED', 'CONFIRMED', 'REFUNDED'].includes(targetStatus)) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          throw new Error('Active internet connection required for escrow money actions.');
        }
      }

      // Persist immediately in unified SAFU store (fixes BUG-06, BUG-07, DEF-03, DEF-06)
      const localExisting = getDealFromStore(dealId);
      if (localExisting || isDemoMode) {
        const updatedDeal = transitionDealInStore({
          dealId,
          targetStatus,
          action,
          actorId: actorId ?? null,
          note: note ?? null,
          metadata,
        });

        // Best-effort Supabase sync ONLY when a real authenticated Supabase session exists
        if (!isDemoMode && !isDemoUserId(actorId)) {
          void hasActiveSupabaseSession().then((hasSession) => {
            if (!hasSession) return;
            return (supabase.rpc as any)('transition_deal', {
              p_deal_id: dealId,
              p_target_status: targetStatus,
              p_action: action,
              p_note: note || null,
              p_metadata: metadata,
            }).then(() => undefined, () => undefined);
          });
        }

        return { success: true, deal: updatedDeal };
      }

      const { data, error } = await (supabase.rpc as any)('transition_deal', {
        p_deal_id: dealId,
        p_target_status: targetStatus,
        p_action: action,
        p_note: note || null,
        p_metadata: metadata,
      });

      if (error) {
        throw new Error(error.message || 'Failed to update deal status');
      }

      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deal', dealId] });
      queryClient.invalidateQueries({ queryKey: ['deals'] });
      queryClient.invalidateQueries({ queryKey: ['pending-deposits'] });
    },
  });
}

export function useConfirmReceipt(dealId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ actorId, note }: { actorId: string; note?: string }) => {
      const updated = confirmReceiptInStore({ dealId, actorId, note });
      if (!isDemoMode && !isDemoUserId(actorId)) {
        void hasActiveSupabaseSession().then((hasSession) => {
          if (!hasSession) return;
          return (supabase.rpc as any)('confirm_deal_receipt', {
            p_deal_id: dealId,
            p_verified_at: null,
            p_verification_note: note || null,
          }).then(() => undefined, () => undefined);
        });
      }
      return updated;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deal', dealId] });
      queryClient.invalidateQueries({ queryKey: ['deals'] });
    },
  });
}
