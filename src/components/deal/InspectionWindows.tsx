import { useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Card, Dialog, Input, showToast } from '@/components/ui';
import type { DealDetailData } from '@/hooks/useDeal';
import { useReceipt, useSubmitClaim } from '@/hooks/useInspection';
import {
  CLAIM_EVIDENCE_TYPES, CLAIM_LABELS, DIAGNOSTIC_LABELS,
  formatInspectionDeadline, formatRemainingTime, getInspectionDeadline,
  type ClaimKind, type Diagnostic,
} from '@/lib/inspection';
import { isDemoMode } from '@/lib/supabase';

const fieldClass = 'w-full rounded-md border border-border bg-white p-2 text-sm';

export function InspectionWindows({ deal, isBuyer, isStaff }: {
  deal: DealDetailData; isBuyer: boolean; isStaff: boolean;
}) {
  const [now, setNow] = useState(Date.now);
  const [claim, setClaim] = useState<ClaimKind | null>(null);
  const [verify, setVerify] = useState(false);
  const [verifiedAt, setVerifiedAt] = useState('');
  const [note, setNote] = useState('');
  const receipt = useReceipt(deal.id);
  const receivedAt = deal.received_at;

  useEffect(() => {
    if (!receivedAt) return;
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [receivedAt]);

  async function confirmReceipt(verification?: { timestamp: string; note: string }) {
    try {
      await receipt.mutateAsync(verification);
      setVerify(false);
      showToast.success('Receipt recorded', 'The inspection deadlines are available below.');
    } catch (error) {
      showToast.error('Could not record receipt', (error as Error).message);
    }
  }

  const kinds: ClaimKind[] = deal.hardware_warranty_eligible ? ['unboxing', 'hardware'] : ['unboxing'];
  const closedDeal = ['CANCELLED', 'REFUNDED', 'EXPIRED'].includes(deal.status);
  const staffCanVerify = isStaff && deal.delivered_at
    && ['DELIVERED', 'CONFIRMED', 'PAYOUT_PENDING', 'RELEASED'].includes(deal.status);

  return (
    <Card padding="md" className="space-y-3">
      <h3 className="text-sm font-bold text-ink">Inspection and warranty</h3>
      {!receivedAt && (
        <p className="text-xs text-ink-muted">Both applicable windows start when receipt is recorded.</p>
      )}
      {kinds.map((kind) => {
        const submitted = deal.claims.find((item) => item.kind === kind);
        const deadline = receivedAt ? getInspectionDeadline(receivedAt, kind) : null;
        const remaining = deadline === null ? 0 : deadline - (now + deal.serverOffsetMs);
        const open = deadline !== null && remaining > 0 && !closedDeal;
        return (
          <div key={kind} className="space-y-1 border-t border-border pt-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-sm font-semibold">{CLAIM_LABELS[kind]}</span>
              <Badge size="sm" variant={open ? 'success' : 'info'}>
                {submitted ? (submitted.resolved_at ? 'Claim resolved' : 'Claim submitted')
                  : closedDeal ? 'Closed' : deadline === null ? 'Awaiting receipt'
                    : open ? `${formatRemainingTime(remaining)} left` : 'Expired'}
              </Badge>
            </div>
            {deadline !== null && (
              <p className="text-xs text-ink-muted">Deadline <time dateTime={new Date(deadline).toISOString()}>
                {formatInspectionDeadline(deadline)}
              </time></p>
            )}
            {submitted?.resolution_notes && <p className="text-xs">{submitted.resolution_notes}</p>}
            {isBuyer && open && !submitted && (
              <Button size="sm" variant="secondary" onClick={() => setClaim(kind)}>
                {kind === 'unboxing' ? 'Report unboxing issue' : 'Report hardware fault'}
              </Button>
            )}
          </div>
        );
      })}
      {isBuyer && deal.status === 'DELIVERED' && !receivedAt && (
        <Button fullWidth isLoading={receipt.isPending} onClick={() => void confirmReceipt()}>
          Confirm Receipt
        </Button>
      )}
      {!receivedAt && staffCanVerify && (
        <Button size="sm" variant="secondary" onClick={() => setVerify(true)}>Record verified receipt</Button>
      )}
      {claim && <InspectionClaimDialog deal={deal} kind={claim} close={() => setClaim(null)} />}
      {verify && (
        <Dialog open onOpenChange={setVerify}>
          <Dialog.Content>
            <Dialog.Title>Record verified receipt</Dialog.Title>
            <Dialog.Description>Enter the receipt time confirmed by the courier or buyer.</Dialog.Description>
            <form className="space-y-3" onSubmit={(event) => {
              event.preventDefault();
              void confirmReceipt({ timestamp: new Date(verifiedAt).toISOString(), note: note.trim() });
            }}>
              <Input label="Verified receipt time (your local time)" type="datetime-local" required
                value={verifiedAt} onChange={(event) => setVerifiedAt(event.target.value)} />
              <Input label="Verification source" required minLength={10} maxLength={500}
                value={note} onChange={(event) => setNote(event.target.value)} />
              <Button type="submit" isLoading={receipt.isPending}>Save receipt</Button>
            </form>
          </Dialog.Content>
        </Dialog>
      )}
    </Card>
  );
}

function InspectionClaimDialog({ deal, kind, close }: { deal: DealDetailData; kind: ClaimKind; close: () => void }) {
  const [description, setDescription] = useState('');
  const [diagnostic, setDiagnostic] = useState<Diagnostic | ''>('');
  const [file, setFile] = useState<File>();
  const submission = useSubmitClaim(deal, kind);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (description.trim().length < 10) {
      showToast.error('Add more detail', 'Use at least 10 characters to describe the problem.');
      return;
    }
    try {
      await submission.mutateAsync({ description: description.trim(), diagnostic: diagnostic || undefined, file });
      showToast.success('Claim submitted', 'Staff will review the report.');
      close();
    } catch (error) {
      showToast.error('Could not submit the claim', (error as Error).message);
    }
  }

  return (
    <Dialog open onOpenChange={close}>
      <Dialog.Content>
        <Dialog.Title>{CLAIM_LABELS[kind]} claim</Dialog.Title>
        <Dialog.Description>{deal.status === 'RELEASED'
          ? 'Staff will review your claim and arrange any applicable remedy.'
          : 'An open claim pauses seller payout while staff review it.'}
        </Dialog.Description>
        <form className="space-y-3" onSubmit={submit}>
          {kind === 'hardware' && (
            <label className="block space-y-1 text-sm">
              <span>Relevant diagnostic</span>
              <select required className={fieldClass} value={diagnostic}
                onChange={(event) => setDiagnostic(event.target.value as Diagnostic)}>
                <option value="">Choose the diagnostic</option>
                {Object.entries(DIAGNOSTIC_LABELS).map(([value, label]) =>
                  <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          )}
          <label className="block space-y-1 text-sm">
            <span>{diagnostic === 'unavailable' ? 'Describe the fault and why the diagnostic could not run' : 'Describe the problem'}</span>
            <textarea className={fieldClass} value={description} onChange={(event) => setDescription(event.target.value)}
              rows={4} required minLength={10} maxLength={2000} />
          </label>
          {isDemoMode ? (
            <p className="text-xs text-ink-muted">Demo claims use sample information. File uploads require Supabase.</p>
          ) : (
            <label className="block space-y-1 text-sm">
              <span>{kind === 'hardware' ? 'Diagnostic result' : 'Photo or video'} (up to 50 MB)</span>
              <input className={fieldClass} type="file" accept={CLAIM_EVIDENCE_TYPES.join(',')}
                required={kind === 'hardware' && Boolean(diagnostic && diagnostic !== 'unavailable')}
                onChange={(event) => setFile(event.target.files?.[0])} />
            </label>
          )}
          <Button type="submit" isLoading={submission.isPending}>Submit claim</Button>
        </form>
      </Dialog.Content>
    </Dialog>
  );
}
