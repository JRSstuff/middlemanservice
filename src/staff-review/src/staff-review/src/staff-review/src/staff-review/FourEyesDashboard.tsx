// SAFU Four-Eyes staff review dashboard (case queue + evidence viewer).
// Owner: Lanz Sarip, tracker task #32. React 19 + TypeScript.
// The component talks to an injected `FourEyesApi`, so it can be tested and demoed without Supabase.
// Use `createSupabaseFourEyesApi` (supabaseFourEyesApi.ts) to connect it to the real database.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CaseRow, Outcome, Settings } from './fourEyes';
import {
  STAGE_LABEL, OUTCOME_LABEL, allowedOutcomes, bpsToPercent,
  canApprove, canPropose, caseStage, discountPreviewCentavos, formatPhp, validateProposal,
} from './fourEyes';

export interface Evidence {
  issueDescription: string;
  videos: { id: string; kind: string; uploaded_at: string; fingerprint_sha256: string; signedUrl: string | null }[];
  serials: { component: string; serial_number: string }[];
  disclosures: { kind: 'unit' | 'add_on'; description: string }[];
  events: { id: number; event_type: string; from_status: string | null; to_status: string | null; created_at: string }[];
}

export interface FourEyesApi {
  listCases(): Promise<CaseRow[]>;
  getSettings(): Promise<Settings>;
  getEvidence(row: CaseRow): Promise<Evidence>;
  propose(a: { disputeId: string; outcome: Outcome; discountBps: number | null; minorCosmetic: boolean; notes: string }): Promise<string>;
  approve(a: { reviewId: string; approve: boolean; notes: string }): Promise<void>;
}

interface Props { api: FourEyesApi; staffId: string }

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export default function FourEyesDashboard({ api, staffId }: Props) {
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [message, setMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [outcome, setOutcome] = useState<Outcome>('discount');
  const [discountPct, setDiscountPct] = useState('');   // typed as a percent, for example "10" or "12.5"
  const [minor, setMinor] = useState(false);
  const [notes, setNotes] = useState('');

  const selected = useMemo(() => cases.find((c) => c.dispute_id === selectedId) ?? null, [cases, selectedId]);

  const reload = useCallback(async () => {
    const [rows, s] = await Promise.all([api.listCases(), api.getSettings()]);
    setCases(rows);
    setSettings(s);
  }, [api]);

  useEffect(() => { reload().catch((e) => setMessage({ kind: 'error', text: errText(e) })); }, [reload]);

  useEffect(() => {
    setEvidence(null);
    if (!selected) return;
    let cancelled = false;
    api.getEvidence(selected)
      .then((ev) => { if (!cancelled) setEvidence(ev); })
      .catch((e) => { if (!cancelled) setMessage({ kind: 'error', text: errText(e) }); });
    return () => { cancelled = true; };
  }, [api, selected?.dispute_id]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (selected) setOutcome(allowedOutcomes(selected.deal_status)[0]);
    setDiscountPct(''); setMinor(false); setNotes('');
  }, [selected?.dispute_id]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Percent text -> basis points using integer math ("12.5" -> 1250). Returns null when not a valid number.
  const discountBps = useMemo<number | null>(() => {
    const m = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(discountPct.trim());
    if (!m) return null;
    return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  }, [discountPct]);

  async function run(action: () => Promise<void>, okText: string) {
    setBusy(true); setMessage(null);
    try { await action(); await reload(); setMessage({ kind: 'ok', text: okText }); }
    catch (e) { setMessage({ kind: 'error', text: errText(e) }); }
    finally { setBusy(false); }
  }

  const proposeCheck = selected && settings
    ? (canPropose(selected).ok
        ? validateProposal(outcome, outcome === 'discount' ? discountBps : null, outcome === 'discount' && minor, settings)
        : canPropose(selected).reason ?? null)
    : null;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 340px) 1fr', gap: 16, fontFamily: 'Arial, sans-serif' }}>
      <section aria-label="SAFU case queue">
        <h2>SAFU case queue</h2>
        {cases.length === 0 && <p>No cases need staff review.</p>}
        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {cases.map((c) => (
            <li key={c.dispute_id}>
              <button type="button" onClick={() => setSelectedId(c.dispute_id)}
                aria-pressed={c.dispute_id === selectedId}
                style={{ width: '100%', textAlign: 'left', padding: 10, marginBottom: 6 }}>
                <strong>{formatPhp(c.amount_centavos)}</strong> · {c.deal_status.replace('_', ' ').toLowerCase()}<br />
                <small>{STAGE_LABEL[caseStage(c)]}</small>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Case details">
        {message && <p role={message.kind === 'error' ? 'alert' : 'status'}
          style={{ color: message.kind === 'error' ? '#8a1c1c' : '#1b5e20' }}>{message.text}</p>}
        {!selected && <p>Select a case to review the evidence.</p>}
        {selected && (
          <>
            <h2>Case for {formatPhp(selected.amount_centavos)}</h2>
            <p>
              Issue: {selected.issue_type.replace('_', ' ')} (reported on day {selected.report_day} of 7).
              Buyer offer: {selected.buyer_offer_bps === null ? 'none' : bpsToPercent(selected.buyer_offer_bps)}.
              Seller counter: {selected.seller_counter_bps === null ? 'none' : bpsToPercent(selected.seller_counter_bps)}.
            </p>

            <h3>Evidence</h3>
            {!evidence && <p>Loading evidence...</p>}
            {evidence && (
              <>
                <p>{evidence.issueDescription}</p>
                {evidence.videos.map((v) => (
                  <figure key={v.id}>
                    {v.signedUrl ? <video controls width={360} src={v.signedUrl} /> : <p>Video file no longer stored.</p>}
                    <figcaption>{v.kind.replace('_', ' ')} · {new Date(v.uploaded_at).toLocaleString()} · fingerprint {v.fingerprint_sha256.slice(0, 12)}...</figcaption>
                  </figure>
                ))}
                <h4>Serial numbers</h4>
                <ul>{evidence.serials.map((s) => <li key={s.component}>{s.component}: {s.serial_number}</li>)}</ul>
                <h4>Seller disclosures</h4>
                <ul>{evidence.disclosures.map((d, i) => <li key={i}>{d.kind === 'add_on' ? 'Add-on' : 'Unit'}: {d.description}</li>)}</ul>
                <h4>Audit trail</h4>
                <ul>{evidence.events.map((e) => (
                  <li key={e.id}>{new Date(e.created_at).toLocaleString()} · {e.event_type}{e.to_status ? ` (${e.from_status ?? 'new'} to ${e.to_status})` : ''}</li>
                ))}</ul>
              </>
            )}

            <h3>Four-Eyes decision</h3>
            {caseStage(selected) === 'awaiting_second_staff' && selected.review_id ? (
              <div>
                <p>
                  Proposed: <strong>{selected.proposed_outcome ? OUTCOME_LABEL[selected.proposed_outcome] : ''}</strong>
                  {selected.proposed_discount_bps !== null && <> at {bpsToPercent(selected.proposed_discount_bps)} (buyer receives about {formatPhp(discountPreviewCentavos(selected.amount_centavos, selected.proposed_discount_bps))})</>}.
                </p>
                {(() => {
                  const d = canApprove(selected, staffId);
                  return (
                    <>
                      {!d.ok && <p role="note">{d.reason}</p>}
                      <label>Notes <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} /></label>{' '}
                      <button type="button" disabled={!d.ok || busy}
                        onClick={() => run(() => api.approve({ reviewId: selected.review_id as string, approve: true, notes }), 'Approved.')}>Approve</button>{' '}
                      <button type="button" disabled={!d.ok || busy}
                        onClick={() => run(() => api.approve({ reviewId: selected.review_id as string, approve: false, notes }), 'Rejected.')}>Reject</button>
                    </>
                  );
                })()}
              </div>
            ) : caseStage(selected) === 'approved_waiting_apply' ? (
              <p>Approved. The escrow function applies the outcome and moves the money.</p>
            ) : (
              <form onSubmit={(e) => { e.preventDefault();
                run(async () => { await api.propose({ disputeId: selected.dispute_id, outcome,
                  discountBps: outcome === 'discount' ? discountBps : null, minorCosmetic: outcome === 'discount' && minor, notes }); }, 'Proposal saved. A different staff member must approve it.'); }}>
                <label>Outcome{' '}
                  <select value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)}>
                    {allowedOutcomes(selected.deal_status).map((o) => <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>)}
                  </select>
                </label>
                {outcome === 'discount' && settings && (
                  <>
                    <p><label>Discount % (cap {bpsToPercent(settings.discount_cap_bps)}){' '}
                      <input inputMode="decimal" value={discountPct} onChange={(e) => setDiscountPct(e.target.value)} />
                    </label></p>
                    <p><label><input type="checkbox" checked={minor} onChange={(e) => setMinor(e.target.checked)} />{' '}
                      Minor or cosmetic issue (small credit only, max {bpsToPercent(settings.minor_credit_cap_bps)})</label></p>
                  </>
                )}
                <p><label>Notes <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} /></label></p>
                {proposeCheck && <p role="note">{proposeCheck}</p>}
                <button type="submit" disabled={busy || proposeCheck !== null}>Save proposal</button>
              </form>
            )}
          </>
        )}
      </section>
    </div>
  );
}
