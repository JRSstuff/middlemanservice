import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { isDemoMode, supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { getDemoDeals, saveDemoDeal, type DealWithParticipants } from '@/hooks/useDeals';
import { canTransition } from '@/lib/state-machine';
import { getDemoClaims, type InspectionClaim } from '@/lib/inspection';
import type { Database, DealStatus, Json } from '@/types/database';

export type TimelineRow = Database['public']['Tables']['deal_timeline']['Row'];
export type DeliveryProofRow = Database['public']['Tables']['delivery_proofs']['Row'];

export interface DealDetailData extends DealWithParticipants {
  timeline: TimelineRow[];
  deliveryProofs: DeliveryProofRow[];
  claims: InspectionClaim[];
  serverOffsetMs: number;
}

export const FALLBACK_TIMELINES: Record<string, TimelineRow[]> = {
  '11111111-1111-1111-1111-111111111111': [
    {
      id: 't-1',
      deal_id: '11111111-1111-1111-1111-111111111111',
      actor_id: '00000000-0000-0000-0000-000000000002',
      from_status: null,
      to_status: 'CREATED',
      action: 'Deal Created',
      note: 'Seller Maria initiated transaction terms',
      created_at: new Date(Date.now() - 3600 * 1000).toISOString(),
    },
    {
      id: 't-2',
      deal_id: '11111111-1111-1111-1111-111111111111',
      actor_id: '00000000-0000-0000-0000-000000000001',
      from_status: 'CREATED',
      to_status: 'FUNDED',
      action: 'Buyer Funded Escrow',
      note: 'Payment session completed via mock escrow partner',
      created_at: new Date(Date.now() - 2400 * 1000).toISOString(),
    },
    {
      id: 't-3',
      deal_id: '11111111-1111-1111-1111-111111111111',
      actor_id: null,
      from_status: 'FUNDED',
      to_status: 'HELD',
      action: 'Funds Protected in Escrow Vault',
      note: 'Partner verified funds hold. Seller CANNOT withdraw.',
      created_at: new Date(Date.now() - 1800 * 1000).toISOString(),
    },
  ],
  '22222222-2222-2222-2222-222222222222': [
    {
      id: 't-20',
      deal_id: '22222222-2222-2222-2222-222222222222',
      actor_id: '00000000-0000-0000-0000-000000000001',
      from_status: null,
      to_status: 'CREATED',
      action: 'Deal Created',
      note: 'Created for Rolex inspection',
      created_at: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
    },
    {
      id: 't-21',
      deal_id: '22222222-2222-2222-2222-222222222222',
      actor_id: null,
      from_status: 'CREATED',
      to_status: 'HELD',
      action: 'Funds Protected',
      note: 'Escrow partner hold verified',
      created_at: new Date(Date.now() - 20 * 3600 * 1000).toISOString(),
    },
    {
      id: 't-22',
      deal_id: '22222222-2222-2222-2222-222222222222',
      actor_id: '00000000-0000-0000-0000-000000000002',
      from_status: 'HELD',
      to_status: 'DELIVERED',
      action: 'Item Dispatched via Air21',
      note: 'Air21 Armored tracking: #AR-99321',
      created_at: new Date(Date.now() - 4 * 3600 * 1000).toISOString(),
    },
  ],
};

const DEMO_SHIPPING_KEY = 'SAFESWAP_DEMO_SHIPPING_V2';
type DemoShipping = Record<string, Pick<DealDetailData, 'timeline' | 'deliveryProofs'>>;

function readDemoShipping(): DemoShipping {
  try {
    return JSON.parse(localStorage.getItem(DEMO_SHIPPING_KEY) || '{}');
  } catch {
    return {};
  }
}

function getDemoShipping(id: string) {
  return readDemoShipping()[id] || {
    timeline: FALLBACK_TIMELINES[id] || [],
    deliveryProofs: id === '22222222-2222-2222-2222-222222222222' ? [{
      id: 'seed-proof', deal_id: id, seller_id: '00000000-0000-0000-0000-000000000002',
      proof_type: 'tracking_number' as const, tracking_number: 'AR-99321',
      carrier: 'Air21 Armored', notes: null, file_path: null, created_at: new Date().toISOString(),
    }] : [],
  };
}

export function saveDemoTimelineEvent(deal: DealWithParticipants, event: TimelineRow, proof?: DeliveryProofRow) {
  const shipping = getDemoShipping(deal.id);
  localStorage.setItem(DEMO_SHIPPING_KEY, JSON.stringify({
    ...readDemoShipping(),
    [deal.id]: {
      timeline: [...shipping.timeline, event],
      deliveryProofs: proof ? [proof, ...shipping.deliveryProofs] : shipping.deliveryProofs,
    },
  }));
}

export function useDeal(id?: string) {
  const { user, profile } = useAuth();
  const staff = profile?.role === 'staff' || profile?.role === 'admin';

  return useQuery({
    queryKey: ['deal', id, user?.id],
    queryFn: async (): Promise<DealDetailData> => {
      if (!id || !user) throw new Error('Deal or account not found');
      if (isDemoMode) {
        const deal = getDemoDeals().find((item) => item.id === id);
        if (!deal || (!staff && ![deal.buyer_id, deal.seller_id].includes(user.id))) {
          throw new Error('Deal not found');
        }
        return { ...deal, ...getDemoShipping(id), claims: getDemoClaims().filter((claim) => claim.deal_id === id), serverOffsetMs: 0 };
      }

      const { data, error } = await supabase.from('deals')
        .select('*, buyer:profiles!deals_buyer_id_fkey(display_name,email), seller:profiles!deals_seller_id_fkey(display_name,email)')
        .eq('id', id).single();
      if (error || !data) throw new Error('Deal not found');

      const requestTime = Date.now();
      const clock = supabase.rpc('inspection_server_time').then((result) => ({
        ...result, clientMidpoint: (requestTime + Date.now()) / 2,
      }));
      const [timeline, proofs, claims, time] = await Promise.all([
        supabase.from('deal_timeline').select('*').eq('deal_id', id).order('created_at'),
        supabase.from('delivery_proofs').select('*').eq('deal_id', id).order('created_at', { ascending: false }),
        supabase.from('inspection_claims').select('*').eq('deal_id', id),
        clock,
      ]);
      for (const result of [timeline, proofs, claims, time]) {
        if (result.error) throw result.error;
      }
      return {
        ...(data as unknown as DealWithParticipants),
        timeline: timeline.data || [],
        deliveryProofs: proofs.data || [],
        claims: claims.data || [],
        serverOffsetMs: Date.parse(time.data!) - time.clientMidpoint,
      };
    },
    enabled: Boolean(id && user),
    staleTime: 30_000,
    refetchOnWindowFocus: 'always',
    refetchInterval: 15_000,
  });
}

type TransitionMetadata = {
  proofType?: 'tracking_number' | 'notes' | 'photo' | 'file';
  carrier?: string;
  trackingNumber?: string;
  notes?: string;
  reason?: string;
  details?: string;
};

export function useTransitionDeal(dealId: string) {
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ targetStatus, action, note, metadata = {} }: {
      targetStatus: DealStatus;
      action: string;
      note?: string;
      metadata?: TransitionMetadata;
    }) => {
      if (isDemoMode) {
        const deal = getDemoDeals().find((item) => item.id === dealId);
        if (!user || !deal) throw new Error('Deal not found');
        const role = profile?.role === 'staff' || profile?.role === 'admin'
          ? profile.role : user.id === deal.buyer_id ? 'buyer' : user.id === deal.seller_id ? 'seller' : null;
        if (!role || !canTransition(deal.status, targetStatus, role)) throw new Error('This action is unavailable');
        if (deal.status === 'DELIVERED' && ['CONFIRMED', 'PAYOUT_PENDING'].includes(targetStatus) && !deal.received_at) {
          throw new Error('Confirm receipt before approving payout');
        }

        const now = new Date().toISOString();
        const proof: DeliveryProofRow | undefined = targetStatus === 'DELIVERED' ? {
          id: crypto.randomUUID(), deal_id: dealId, seller_id: deal.seller_id,
          proof_type: metadata.proofType || 'tracking_number', tracking_number: metadata.trackingNumber || null,
          carrier: metadata.carrier || null, notes: metadata.notes || null, file_path: null, created_at: now,
        } : undefined;
        saveDemoTimelineEvent(deal, {
          id: crypto.randomUUID(), deal_id: dealId, actor_id: user.id, from_status: deal.status,
          to_status: targetStatus, action, note: note || null, created_at: now,
        }, proof);
        saveDemoDeal({
          ...deal, status: targetStatus, updated_at: now,
          delivered_at: proof ? now : deal.delivered_at,
          confirmed_at: ['CONFIRMED', 'PAYOUT_PENDING'].includes(targetStatus) ? deal.confirmed_at || now : deal.confirmed_at,
        });
        return;
      }

      if (!navigator.onLine) throw new Error('An internet connection is required to update the deal');
      const { data, error } = await supabase.rpc('transition_deal', {
        p_deal_id: dealId,
        p_target_status: targetStatus,
        p_action: action,
        p_note: note || null,
        p_metadata: metadata as Json,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['deal', dealId] }),
        queryClient.invalidateQueries({ queryKey: ['deals'] }),
      ]);
    },
  });
}
