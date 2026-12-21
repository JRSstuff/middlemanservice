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
import { subscribeSafuStore } from '@/lib/safu-store';
import type {
  DisputeNegotiation,
  EscalationReason,
  IssueType,
  NegotiationParty,
} from '@/types/dispute-negotiation';

export function useDisputeNegotiation(dealId?: string) {
  const queryClient = useQueryClient();
  const transition = useTransitionDeal(dealId ?? '');
  const key = ['dispute-negotiation', dealId];

  useEffect(() => {
    if (!dealId) return;
    return subscribeSafuStore(() => {
      queryClient.invalidateQueries({ queryKey: ['dispute-negotiation', dealId] });
    });
  }, [dealId, queryClient]);

  const query = useQuery({
    queryKey: key,
    queryFn: () => fetchNegotiation(dealId as string),
    enabled: Boolean(dealId),
    staleTime: 0,
    refetchInterval: 30_000,
  });

  const refresh = (n?: DisputeNegotiation) => {
    if (n) queryClient.setQueryData(key, n);
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: ['deal', dealId] });
    queryClient.invalidateQueries({ queryKey: ['deals'] });
  };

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
        actorId: input.userId,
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
    if (delayMs > 0 && delayMs <= 2_147_483_647) {
      const timer = window.setTimeout(triggerEscalation, delayMs);
      return () => window.clearTimeout(timer);
    }
  }, [negotiation, escalate]);

  return { negotiation, isLoading: query.isLoading, open, accept, counter, escalate };
}
