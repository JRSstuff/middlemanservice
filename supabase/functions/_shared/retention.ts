// SAFU 90-day retention job (Makkin, tracker task #40).
// Concept Paper 4.2: videos are kept for 90 days, or until any open dispute closes.
// A video is deleted only when BOTH hold: 90 days have passed since upload AND its deal has no open dispute.
import { DealStatus, DisputeStatus, SAFU } from './types.ts';

export interface Candidate {
  videoId: string;
  dealId: string;
  storagePath: string;
  uploadedAt: Date;
  dealStatus: DealStatus;
  disputeStatus: DisputeStatus | null;   // null when the deal has no dispute row
}

const DISPUTE_STAGES: DealStatus[] = ['NEGOTIATION', 'STAFF_ARBITRATION', 'RETURN_IN_TRANSIT', 'RETURN_INSPECTION'];
const DAY_MS = 24 * 60 * 60 * 1000;

/** A deal has an open dispute if its dispute row is not resolved, or it is still in a dispute stage. */
export function hasOpenDispute(c: Pick<Candidate, 'dealStatus' | 'disputeStatus'>): boolean {
  return (c.disputeStatus !== null && c.disputeStatus !== 'resolved') || DISPUTE_STAGES.includes(c.dealStatus);
}

export function isExpired(uploadedAt: Date, now: Date): boolean {
  return now.getTime() >= uploadedAt.getTime() + SAFU.RETENTION_DAYS * DAY_MS;
}

export type Decision = 'delete' | 'keep_not_expired' | 'keep_open_dispute';

export function retentionDecision(c: Candidate, now: Date): Decision {
  if (!isExpired(c.uploadedAt, now)) return 'keep_not_expired';
  if (hasOpenDispute(c)) return 'keep_open_dispute';
  return 'delete';
}

export interface RetentionDeps {
  /** public.videos_retention_candidates(now) */
  listCandidates(now: Date): Promise<Candidate[]>;
  /** Removes the file with the Storage API. A file that is already gone counts as success. */
  removeObject(path: string): Promise<void>;
  /** public.mark_video_deleted(id, now). Returns false if already marked. May throw SF020. */
  markDeleted(videoId: string, now: Date): Promise<boolean>;
  now(): Date;
}

export interface RetentionReport {
  checked: number;
  deleted: string[];
  keptOpenDispute: string[];
  keptNotExpired: string[];
  errors: Array<{ videoId: string; message: string }>;
  dryRun: boolean;
}

/** One run of the job. Safe to run again at any time: each step can be repeated. */
export async function runRetention(deps: RetentionDeps, opts: { dryRun?: boolean } = {}): Promise<RetentionReport> {
  const now = deps.now();
  const report: RetentionReport = { checked: 0, deleted: [], keptOpenDispute: [], keptNotExpired: [], errors: [], dryRun: !!opts.dryRun };
  const candidates = await deps.listCandidates(now);
  report.checked = candidates.length;

  for (const c of candidates) {
    const decision = retentionDecision(c, now);
    if (decision === 'keep_open_dispute') { report.keptOpenDispute.push(c.videoId); continue; }
    if (decision === 'keep_not_expired') { report.keptNotExpired.push(c.videoId); continue; }
    if (opts.dryRun) { report.deleted.push(c.videoId); continue; }
    try {
      await deps.removeObject(c.storagePath);          // file first, then the record
      await deps.markDeleted(c.videoId, now);          // the database re-checks both rules
      report.deleted.push(c.videoId);
    } catch (err) {
      // Leave the record alone: the next run tries again. One bad video never stops the others.
      report.errors.push({ videoId: c.videoId, message: err instanceof Error ? err.message : String(err) });
    }
  }
  return report;
}
