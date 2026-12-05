// Connects FourEyesDashboard to Supabase. Owner: Lanz Sarip, tracker task #32.
// Every call runs as the signed-in staff user, so Row-Level Security applies.
import type { CaseRow, Settings } from './fourEyes';
import type { Evidence, FourEyesApi } from './FourEyesDashboard';

/** Bucket created by Makkin's storage migration. Keep the two names identical. */
export const PROOF_BUCKET = 'proof-videos';
const SIGNED_URL_SECONDS = 300;

interface DbResult { data: any; error: { message: string } | null }
/** The small part of @supabase/supabase-js that this file uses. */
export interface SupabaseLike {
  from(table: string): any;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<DbResult>;
  storage: { from(bucket: string): { createSignedUrl(path: string, expiresIn: number): PromiseLike<DbResult> } };
}

function ok<T>(r: DbResult): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export function createSupabaseFourEyesApi(supabase: SupabaseLike): FourEyesApi {
  return {
    async listCases() {
      return ok<CaseRow[]>(await supabase.from('staff_case_queue').select('*').order('opened_at', { ascending: true }));
    },
    async getSettings() {
      return ok<Settings>(await supabase.from('safu_settings').select('discount_cap_bps, minor_credit_cap_bps').single());
    },
    async getEvidence(row): Promise<Evidence> {
      const dispute = ok<{ issue_description: string }>(
        await supabase.from('disputes').select('issue_description').eq('id', row.dispute_id).single());
      const deal = ok<{ listing_id: string }>(
        await supabase.from('deals').select('listing_id').eq('id', row.deal_id).single());
      const [videos, serials, disclosures, events] = await Promise.all([
        supabase.from('videos').select('id, kind, uploaded_at, fingerprint_sha256, storage_path, deleted_at')
          .eq('deal_id', row.deal_id).order('uploaded_at', { ascending: true }),
        supabase.from('serials').select('component, serial_number').eq('listing_id', deal.listing_id),
        supabase.from('disclosures').select('kind, description').eq('listing_id', deal.listing_id),
        supabase.from('deal_events').select('id, event_type, from_status, to_status, created_at')
          .eq('deal_id', row.deal_id).order('created_at', { ascending: true }),
      ]);
      const videoRows = ok<Array<{ id: string; kind: string; uploaded_at: string; fingerprint_sha256: string; storage_path: string; deleted_at: string | null }>>(videos);
      const signed = await Promise.all(videoRows.map(async (v) => {
        if (v.deleted_at) return null;   // the file was removed by the 90-day retention job
        const r = await supabase.storage.from(PROOF_BUCKET).createSignedUrl(v.storage_path, SIGNED_URL_SECONDS);
        return r.error ? null : (r.data.signedUrl as string);
      }));
      return {
        issueDescription: dispute.issue_description,
        videos: videoRows.map((v, i) => ({ id: v.id, kind: v.kind, uploaded_at: v.uploaded_at,
          fingerprint_sha256: v.fingerprint_sha256, signedUrl: signed[i] })),
        serials: ok(serials),
        disclosures: ok(disclosures),
        events: ok(events),
      };
    },
    async propose(a) {
      return ok<string>(await supabase.rpc('propose_review', {
        p_dispute_id: a.disputeId, p_outcome: a.outcome, p_discount_bps: a.discountBps,
        p_minor_cosmetic: a.minorCosmetic, p_notes: a.notes || null,
      }));
    },
    async approve(a) {
      ok<null>(await supabase.rpc('approve_review', { p_review_id: a.reviewId, p_approve: a.approve, p_notes: a.notes || null }));
    },
  };
}
