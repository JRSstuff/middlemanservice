import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, Dialog, showToast } from '@/components/ui';
import type { DealWithParticipants } from '@/hooks/useDeals';
import { useResolveClaim } from '@/hooks/useInspection';
import { CLAIM_EVIDENCE_BUCKET, CLAIM_LABELS, DIAGNOSTIC_LABELS, type InspectionClaim } from '@/lib/inspection';
import { formatDate } from '@/lib/format';
import { supabase } from '@/lib/supabase';

export function InspectionClaimQueue({ claims, deals }: { claims: InspectionClaim[]; deals: DealWithParticipants[] }) {
  const [selected, setSelected] = useState<InspectionClaim>();
  const [notes, setNotes] = useState('');
  const resolve = useResolveClaim();

  async function viewEvidence(path: string) {
    try {
      const { data, error } = await supabase.storage.from(CLAIM_EVIDENCE_BUCKET).download(path);
      if (error) throw error;
      const url = URL.createObjectURL(data);
      const download = document.createElement('a');
      download.href = url;
      download.download = 'inspection-evidence';
      download.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      showToast.error('Evidence could not be downloaded', (error as Error).message);
    }
  }

  if (claims.length === 0) return <Card padding="md"><p>No inspection claims yet.</p></Card>;
  return (
    <div className="space-y-3">
      {[...claims].sort((a, b) => Number(Boolean(a.resolved_at)) - Number(Boolean(b.resolved_at))).map((claim) => {
        const deal = deals.find(({ id }) => id === claim.deal_id);
        return (
          <Card key={claim.id} padding="md" className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold">{CLAIM_LABELS[claim.kind]}</h3>
              <Badge variant={claim.resolved_at ? 'info' : 'warning'} size="sm">
                {claim.resolved_at ? 'Resolved' : 'Awaiting review'}
              </Badge>
            </div>
            <Link to={`/deals/${claim.deal_id}`} className="text-sm underline">{deal?.title || 'Open deal'}</Link>
            <p className="text-xs text-ink-muted">
              Filed {formatDate(claim.created_at)}
              {deal?.status === 'RELEASED' && ' · Seller payout has been disbursed'}
            </p>
            <p className="whitespace-pre-wrap text-sm">{claim.description}</p>
            {claim.diagnostic && <p className="text-xs">{DIAGNOSTIC_LABELS[claim.diagnostic]}</p>}
            <div className="flex flex-wrap gap-2">
              {claim.evidence_path && <Button size="sm" variant="secondary"
                onClick={() => void viewEvidence(claim.evidence_path!)}>Download evidence</Button>}
              {!claim.resolved_at && (
                <Button size="sm" onClick={() => { setSelected(claim); setNotes(''); }}>Record resolution</Button>
              )}
            </div>
            {claim.resolution_notes && <p className="whitespace-pre-wrap text-sm">{claim.resolution_notes}</p>}
          </Card>
        );
      })}
      {selected && (
        <Dialog open onOpenChange={() => setSelected(undefined)}>
          <Dialog.Content>
            <Dialog.Title>Resolve inspection claim</Dialog.Title>
            <Dialog.Description>Record the decision and any remedy agreed with the participants.</Dialog.Description>
            <form className="space-y-3" onSubmit={async (event) => {
              event.preventDefault();
              try {
                await resolve.mutateAsync({ claim: selected, notes: notes.trim() });
                showToast.success('Claim resolved');
                setSelected(undefined);
              } catch (error) {
                showToast.error('Could not resolve claim', (error as Error).message);
              }
            }}>
              <label className="block text-sm">Resolution
                <textarea className="mt-1 w-full rounded-md border border-border p-2"
                  value={notes} onChange={(event) => setNotes(event.target.value)}
                  rows={4} required minLength={10} maxLength={2000} />
              </label>
              <Button type="submit" isLoading={resolve.isPending}>Save resolution</Button>
            </form>
          </Dialog.Content>
        </Dialog>
      )}
    </div>
  );
}
