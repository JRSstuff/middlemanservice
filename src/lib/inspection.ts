/**
 * SAFU Hardware Inspection & SLA Helpers
 * - 24-hour continuous unboxing video proof window
 * - 7-day hardware warranty / stress-test window
 * - Auto-release countdown & eligibility check
 */

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

export const UNBOXING_WINDOW_HOURS = 24;
export const HARDWARE_WARRANTY_DAYS = 7;

export const UNBOXING_WINDOW_MS = UNBOXING_WINDOW_HOURS * HOUR_MS;
export const HARDWARE_WARRANTY_MS = HARDWARE_WARRANTY_DAYS * DAY_MS;

export interface HardwareBenchmarkTool {
  id: 'furmark' | 'crystaldiskinfo' | 'battery_report';
  name: string;
  category: string;
  purpose: string;
  passCriteria: string;
  commandOrHint: string;
}

export const HARDWARE_BENCHMARK_TOOLS: HardwareBenchmarkTool[] = [
  {
    id: 'furmark',
    name: 'FurMark GPU Stress Test',
    category: 'GPU & Thermals',
    purpose: 'Verify discrete/integrated graphics stability and cooling under sustained load.',
    passCriteria: 'No artifacts, crashes, or thermal shutdown over a 10-minute run (<92°C typical).',
    commandOrHint: 'Run 1080p Burn-in Test for 10 min and capture temp graph.',
  },
  {
    id: 'crystaldiskinfo',
    name: 'CrystalDiskInfo',
    category: 'Storage / SSD Health',
    purpose: 'Check NVMe/SSD SMART status, power-on hours, and wear percentage.',
    passCriteria: 'Health Status: Good (>80% life remaining), zero reallocated/uncorrectable sectors.',
    commandOrHint: 'Screenshot the SMART summary showing serial number matching listing.',
  },
  {
    id: 'battery_report',
    name: 'Windows Battery Report',
    category: 'Battery Health',
    purpose: 'Compare full charge capacity against original design capacity and cycle count.',
    passCriteria: 'Full charge capacity matches seller disclosure (typically >=80% design capacity).',
    commandOrHint: 'powercfg /batteryreport',
  },
];

export interface InspectionWindowState {
  deliveredAt: string | null;
  receivedAt: string | null;
  unboxByAt: string | null;
  warrantyEndsAt: string | null;
  isDelivered: boolean;
  isUnboxingActive: boolean;
  isWarrantyActive: boolean;
  isWarrantyExpired: boolean;
  unboxRemainingMs: number;
  warrantyRemainingMs: number;
  unboxCountdown: string;
  warrantyCountdown: string;
  hardwareWarrantyEligible: boolean;
}

export function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return 'Expired';
  const totalMinutes = Math.floor(remainingMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${minutes}m left`;
  return `${Math.max(1, minutes)}m left`;
}

export function getInspectionWindow(
  deal: {
    status: string;
    delivered_at: string | null;
    received_at?: string | null;
    unbox_by_at?: string | null;
    warranty_ends_at?: string | null;
    hardware_warranty_eligible?: boolean;
  },
  now: Date = new Date(),
): InspectionWindowState {
  const deliveredAt = deal.delivered_at;
  const receivedAt = deal.received_at ?? null;
  const baseIso = receivedAt || deliveredAt;

  if (!baseIso) {
    return {
      deliveredAt: null,
      receivedAt: null,
      unboxByAt: null,
      warrantyEndsAt: null,
      isDelivered: false,
      isUnboxingActive: false,
      isWarrantyActive: false,
      isWarrantyExpired: false,
      unboxRemainingMs: 0,
      warrantyRemainingMs: 0,
      unboxCountdown: 'Pending delivery',
      warrantyCountdown: 'Pending delivery',
      hardwareWarrantyEligible: Boolean(deal.hardware_warranty_eligible),
    };
  }

  const baseMs = Date.parse(baseIso);
  const unboxByAt =
    deal.unbox_by_at || new Date(baseMs + UNBOXING_WINDOW_MS).toISOString();
  const warrantyEndsAt =
    deal.warranty_ends_at || new Date(baseMs + HARDWARE_WARRANTY_MS).toISOString();

  const nowMs = now.getTime();
  const unboxRemainingMs = Math.max(0, Date.parse(unboxByAt) - nowMs);
  const warrantyRemainingMs = Math.max(0, Date.parse(warrantyEndsAt) - nowMs);
  const isDelivered = deal.status === 'DELIVERED';

  return {
    deliveredAt,
    receivedAt,
    unboxByAt,
    warrantyEndsAt,
    isDelivered,
    isUnboxingActive: isDelivered && unboxRemainingMs > 0,
    isWarrantyActive: isDelivered && warrantyRemainingMs > 0,
    isWarrantyExpired: warrantyRemainingMs === 0,
    unboxRemainingMs,
    warrantyRemainingMs,
    unboxCountdown: formatCountdown(unboxRemainingMs),
    warrantyCountdown: formatCountdown(warrantyRemainingMs),
    hardwareWarrantyEligible: Boolean(deal.hardware_warranty_eligible ?? Boolean(receivedAt)),
  };
}

export function shouldAutoRelease(
  deal: {
    status: string;
    delivered_at: string | null;
    received_at?: string | null;
    warranty_ends_at?: string | null;
  },
  hasOpenDispute = false,
  now: Date = new Date(),
): boolean {
  if (deal.status !== 'DELIVERED' || hasOpenDispute) return false;
  const win = getInspectionWindow(deal, now);
  return Boolean(win.warrantyEndsAt) && win.isWarrantyExpired;
}
