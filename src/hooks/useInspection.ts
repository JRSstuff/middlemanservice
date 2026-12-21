import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getInspectionWindow,
  HARDWARE_BENCHMARK_TOOLS,
  shouldAutoRelease,
} from '@/lib/inspection';
import {
  confirmReceiptInStore,
  listInspectionClaimsForDeal,
  saveInspectionClaimInStore,
  subscribeSafuStore,
  type InspectionClaim,
} from '@/lib/safu-store';

export function useInspection(deal?: {
  id: string;
  status: string;
  delivered_at: string | null;
  received_at?: string | null;
  unbox_by_at?: string | null;
  warranty_ends_at?: string | null;
  hardware_warranty_eligible?: boolean;
}) {
  const queryClient = useQueryClient();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!deal?.id) return;
    return subscribeSafuStore(() => {
      queryClient.invalidateQueries({ queryKey: ['inspection-claims', deal.id] });
    });
  }, [deal?.id, queryClient]);

  const claimsQuery = useQuery({
    queryKey: ['inspection-claims', deal?.id],
    queryFn: async () => (deal?.id ? listInspectionClaimsForDeal(deal.id) : []),
    enabled: Boolean(deal?.id),
    staleTime: 0,
  });

  const windowState = useMemo(() => {
    if (!deal) return null;
    return getInspectionWindow(deal, now);
  }, [deal, now]);

  const confirmReceipt = useMutation({
    mutationFn: async ({ actorId, note }: { actorId: string; note?: string }) => {
      if (!deal?.id) throw new Error('Deal ID required');
      return confirmReceiptInStore({ dealId: deal.id, actorId, note });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['deal', deal?.id] });
      queryClient.invalidateQueries({ queryKey: ['deals'] });
    },
  });

  const submitClaim = useMutation({
    mutationFn: async (input: Omit<InspectionClaim, 'id' | 'createdAt' | 'dealId'>) => {
      if (!deal?.id) throw new Error('Deal ID required');
      return saveInspectionClaimInStore({ ...input, dealId: deal.id });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inspection-claims', deal?.id] });
    },
  });

  return {
    windowState,
    benchmarkTools: HARDWARE_BENCHMARK_TOOLS,
    claims: claimsQuery.data ?? [],
    isLoadingClaims: claimsQuery.isLoading,
    canAutoRelease: deal ? shouldAutoRelease(deal, false, now) : false,
    confirmReceipt,
    submitClaim,
  };
}
