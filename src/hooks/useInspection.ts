import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { saveDemoTimelineEvent, type DealDetailData } from '@/hooks/useDeal';
import { getDemoDeals, saveDemoDeal } from '@/hooks/useDeals';
import {
  CLAIM_EVIDENCE_BUCKET, CLAIM_EVIDENCE_TYPES, getDemoClaims, inspectionWindowOpen, saveDemoClaim,
  type ClaimKind, type Diagnostic, type InspectionClaim,
} from '@/lib/inspection';
import { isDemoMode, supabase } from '@/lib/supabase';

export function useReceipt(dealId: string) {
  const { user, profile } = useAuth();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (verification?: { timestamp: string; note: string }) => {
      if (!isDemoMode) {
        const { data, error } = await supabase.rpc('confirm_deal_receipt', {
          p_deal_id: dealId, p_verified_at: verification?.timestamp, p_verification_note: verification?.note,
        });
        if (error) throw error;
        return data;
      }

      const deal = getDemoDeals().find(({ id }) => id === dealId);
      const staff = profile?.role === 'staff' || profile?.role === 'admin';
      if (!deal || !user || (user.id !== deal.buyer_id && !staff)) throw new Error('Receipt unavailable');
      if (deal.received_at) return deal.received_at;
      if (staff ? !verification : verification || deal.status !== 'DELIVERED') throw new Error('Receipt unavailable');
      const now = new Date().toISOString();
      const receivedAt = verification?.timestamp || now;
      if (!deal.delivered_at || Date.parse(receivedAt) < Date.parse(deal.delivered_at)
        || Date.parse(receivedAt) > Date.parse(now)) throw new Error('Receipt must be after shipment');
      saveDemoTimelineEvent(deal, {
        id: crypto.randomUUID(), deal_id: dealId, actor_id: user.id,
        from_status: deal.status, to_status: deal.status,
        action: staff ? 'Staff recorded verified receipt' : 'Buyer confirmed receipt',
        note: verification?.note || null, created_at: now,
      });
      saveDemoDeal({ ...deal, received_at: receivedAt, updated_at: now });
      return receivedAt;
    },
    onSuccess: () => refreshInspection(client, dealId),
  });
}

function refreshInspection(client: ReturnType<typeof useQueryClient>, dealId: string) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ['deal', dealId] }),
    client.invalidateQueries({ queryKey: ['deals'] }),
    client.invalidateQueries({ queryKey: ['inspection-claims'] }),
  ]);
}

export function useSubmitClaim(deal: DealDetailData, kind: ClaimKind) {
  const { user } = useAuth();
  const client = useQueryClient();

  return useMutation({
    mutationFn: async (input: { description: string; diagnostic?: Diagnostic; file?: File }) => {
      if (!user || user.id !== deal.buyer_id) throw new Error('Only the buyer can submit a claim');
      if (isDemoMode) {
        const currentDeal = getDemoDeals().find(({ id }) => id === deal.id);
        if (!currentDeal || !inspectionWindowOpen(currentDeal.received_at, kind, Date.now())
          || (kind === 'hardware' && !currentDeal.hardware_warranty_eligible)
          || ['CANCELLED', 'REFUNDED', 'EXPIRED'].includes(currentDeal.status)) {
          throw new Error('This claim window is closed');
        }
        if (getDemoClaims().some((claim) => claim.deal_id === deal.id && claim.kind === kind)) {
          throw new Error('A claim was already submitted for this window');
        }
        saveDemoClaim({
          id: crypto.randomUUID(), deal_id: deal.id, buyer_id: user.id, kind,
          description: input.description, diagnostic: input.diagnostic || null, evidence_path: null,
          created_at: new Date().toISOString(), resolved_by: null, resolved_at: null, resolution_notes: null,
        });
        return;
      }

      const bucket = supabase.storage.from(CLAIM_EVIDENCE_BUCKET);
      let path: string | undefined;
      if (input.file) {
        if (!CLAIM_EVIDENCE_TYPES.includes(input.file.type) || input.file.size > 50 * 1024 * 1024) {
          throw new Error('Use a supported file up to 50 MB');
        }
        path = `${deal.id}/${user.id}/${crypto.randomUUID()}`;
        const { error } = await bucket.upload(path, input.file, { contentType: input.file.type });
        if (error) throw error;
      }

      const { error } = await supabase.rpc('submit_inspection_claim', {
        p_deal_id: deal.id, p_kind: kind, p_description: input.description,
        p_diagnostic: input.diagnostic, p_evidence_path: path,
      });
      if (error) {
        if (path) await bucket.remove([path]);
        throw error;
      }
    },
    onSuccess: () => refreshInspection(client, deal.id),
  });
}

export function useStaffClaims() {
  const { user, profile } = useAuth();
  return useQuery({
    queryKey: ['inspection-claims', user?.id],
    enabled: Boolean(user && (profile?.role === 'staff' || profile?.role === 'admin')),
    queryFn: async () => {
      if (isDemoMode) return getDemoClaims();
      const { data, error } = await supabase.from('inspection_claims').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
    refetchOnWindowFocus: 'always',
    refetchInterval: 15_000,
  });
}

export function useResolveClaim() {
  const { user, profile } = useAuth();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ claim, notes }: { claim: InspectionClaim; notes: string }) => {
      if (!user || (profile?.role !== 'staff' && profile?.role !== 'admin')) throw new Error('Staff access required');
      if (isDemoMode) {
        const current = getDemoClaims().find(({ id }) => claim.id === id);
        if (!current || current.resolved_at) throw new Error('No open claim found');
        saveDemoClaim({ ...current, resolved_at: new Date().toISOString(), resolved_by: user.id, resolution_notes: notes });
        return;
      }
      const { error } = await supabase.rpc('resolve_inspection_claim', { p_claim_id: claim.id, p_notes: notes });
      if (error) throw error;
    },
    onSuccess: (_result, { claim }) => refreshInspection(client, claim.deal_id),
  });
}
