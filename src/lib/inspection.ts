import type { Database } from '@/types/database';

export type InspectionClaim = Database['public']['Tables']['inspection_claims']['Row'];
export type ClaimKind = InspectionClaim['kind'];
export type Diagnostic = NonNullable<InspectionClaim['diagnostic']>;

export const CLAIM_LABELS = {
  unboxing: '24-hour unboxing',
  hardware: '7-day hardware warranty',
} satisfies Record<ClaimKind, string>;

export const DIAGNOSTIC_LABELS = {
  furmark: 'FurMark',
  crystaldiskinfo: 'CrystalDiskInfo',
  battery_report: 'Windows Battery Report',
  unavailable: 'Diagnostic could not run',
} satisfies Record<Diagnostic, string>;

export const CLAIM_EVIDENCE_BUCKET = 'safeswap-claim-evidence';
export const CLAIM_EVIDENCE_TYPES = [
  'image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'video/mp4', 'video/webm',
];

const DEMO_CLAIMS_KEY = 'SAFESWAP_DEMO_INSPECTION_CLAIMS';

export function getDemoClaims(): InspectionClaim[] {
  try {
    return JSON.parse(localStorage.getItem(DEMO_CLAIMS_KEY) || '[]');
  } catch {
    return [];
  }
}

export function saveDemoClaim(claim: InspectionClaim) {
  localStorage.setItem(DEMO_CLAIMS_KEY, JSON.stringify(
    [claim, ...getDemoClaims().filter(({ id }) => id !== claim.id)],
  ));
}

const HOUR_MS = 60 * 60 * 1000;

export function getInspectionDeadline(receivedAt: string, kind: ClaimKind) {
  return Date.parse(receivedAt) + (kind === 'unboxing' ? 24 : 168) * HOUR_MS;
}

export function inspectionWindowOpen(receivedAt: string | null, kind: ClaimKind, now: number) {
  return Boolean(receivedAt && now < getInspectionDeadline(receivedAt, kind));
}

export function formatInspectionDeadline(timestamp: number) {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila', year: 'numeric', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit',
  }).format(timestamp) + ' PHT';
}

export function formatRemainingTime(milliseconds: number) {
  const minutes = Math.ceil(Math.max(0, milliseconds) / 60_000);
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor(minutes / 60) % 24;
  return [days && `${days}d`, hours && `${hours}h`, `${minutes % 60}m`].filter(Boolean).join(' ');
}
