import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTransitionDeal } from '@/hooks/useDeal';
import {
  acceptOffer,
  counterOffer,
  escalateNegotiation,
  fetchNegotiation,
  openNegotiation,
} from '@/lib/dispute-negotiation-api';
import { ISSUE_TYPE_LABELS, isExpired } from '@/lib/dispute-rules';
import type {
  DisputeNegotiation,
  EscalationReason,
  IssueType,
  NegotiationParty,
} from '@/types/dispute-negotiation';

/**
 * Everything the screens need for the negotiation on one deal.
 * Mirrors useDeal.ts: TanStack Query for reads, mutations for writes.
 */
export function useDisputeNegotiation(dealId?: string) {
  const queryClient = useQueryClient();
  const transition = useTransitionDeal(dealId ?? '');
  const key = ['dispute-negotiation', dealId];

  const query = useQuery({
    queryKey: key,
    queryFn: () => fetchNegotiation(dealId as string),
    enabled: Boolean(dealId),
    staleTime: 15_000,
    refetchInterval: 30_000, // pick up the other side's reply
  });

  const refresh = (n?: DisputeNegotiation) => {
    if (n) queryClient.setQueryData(key, n);
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: ['deal', dealId] });
    queryClient.invalidateQueries({ queryKey: ['deals'] });
  };

  /** Buyer reports an issue. Opens the case, then freezes the deal. */
  const open = useMutation({
    mutationFn: async (input: {
      userId: string;
      issueType: IssueType;
      description: string;
      discountPct: number;
      deal?: { status: string; delivered_at: string | null };
    }) => {
      const negotiation = await openNegotiation({ dealId: dealId as string, ...input });
      await transition.mutateAsync({
        targetStatus: 'DISPUTED',
        action: 'Buyer Reported an Issue',
        note: `${ISSUE_TYPE_LABELS[input.issueType]}. Buyer asked for a ${input.discountPct}% discount.`,
        metadata: { issueType: input.issueType, discountPct: input.discountPct },
      });
      return negotiation;
    },
    onSuccess: refresh,
  });

  const accept = useMutation({
    mutationFn: (args: { negotiation: DisputeNegotiation; role: NegotiationParty }) =>
      acceptOffer(args.negotiation, args.role),
    onSuccess: refresh,
  });

  const counter = useMutation({
    mutationFn: (args: { negotiation: DisputeNegotiation; discountPct: number; note: string }) =>
      counterOffer(args.negotiation, args.discountPct, args.note),
    onSuccess: refresh,
  });

  const escalate = useMutation({
    mutationFn: (args: { negotiation: DisputeNegotiation; reason: EscalationReason }) =>
      escalateNegotiation(args.negotiation, args.reason),
    onSuccess: refresh,
  });

  // When nobody answers in time, the case moves to staff by itself.
  // (A scheduled job on the server should also do this. See the SQL proposal.)
  const autoEscalated = useRef<string | null>(null);
  const negotiation = query.data ?? null;
  useEffect(() => {
    if (!negotiation || !negotiation.respondBy) return;
    if (negotiation.status !== 'awaiting_seller' && negotiation.status !== 'awaiting_buyer') return;

    const triggerEscalation = () => {
      const tag = `${negotiation.id}:${negotiation.status}`;
      if (autoEscalated.current === tag) return;
      autoEscalated.current = tag;
      escalate.mutate({ negotiation, reason: 'response_timeout' });
    };

    if (isExpired(negotiation)) {
      triggerEscalation();
      return;
    }

    const delayMs = Date.parse(negotiation.respondBy) - Date.now();
    // Cap setTimeout to 24h + buffer to avoid 32-bit timer overflow
    if (delayMs > 0 && delayMs <= 2_147_483_647) {
      const timer = window.setTimeout(triggerEscalation, delayMs);
      return () => window.clearTimeout(timer);
    }
  }, [negotiation, escalate]);

  return { negotiation, isLoading: query.isLoading, open, accept, counter, escalate };
}
