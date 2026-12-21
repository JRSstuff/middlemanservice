import { describe, it, expect } from 'vitest';
import {
  HARDWARE_BENCHMARK_TOOLS,
  HARDWARE_WARRANTY_DAYS,
  HARDWARE_WARRANTY_MS,
  UNBOXING_WINDOW_HOURS,
  UNBOXING_WINDOW_MS,
  formatCountdown,
  getInspectionWindow,
  shouldAutoRelease,
} from './inspection';

describe('SAFU Inspection & SLA Helpers', () => {
  it('defines 24h unboxing and 7-day hardware warranty windows with benchmark tools', () => {
    expect(UNBOXING_WINDOW_HOURS).toBe(24);
    expect(HARDWARE_WARRANTY_DAYS).toBe(7);
    expect(HARDWARE_BENCHMARK_TOOLS.map((t) => t.id)).toEqual([
      'furmark',
      'crystaldiskinfo',
      'battery_report',
    ]);
  });

  it('returns pending state before delivery', () => {
    const win = getInspectionWindow({ status: 'HELD', delivered_at: null });
    expect(win.isDelivered).toBe(false);
    expect(win.isUnboxingActive).toBe(false);
    expect(win.isWarrantyActive).toBe(false);
    expect(win.unboxCountdown).toBe('Pending delivery');
    expect(win.warrantyCountdown).toBe('Pending delivery');
  });

  it('tracks active 24h unboxing and 7-day hardware warranty windows', () => {
    const deliveredAt = '2026-12-01T00:00:00.000Z';
    const hour12 = new Date(Date.parse(deliveredAt) + 12 * 3600 * 1000);
    const hour36 = new Date(Date.parse(deliveredAt) + 36 * 3600 * 1000);

    const w12 = getInspectionWindow({ status: 'DELIVERED', delivered_at: deliveredAt }, hour12);
    expect(w12.isUnboxingActive).toBe(true);
    expect(w12.isWarrantyActive).toBe(true);
    expect(w12.isWarrantyExpired).toBe(false);
    expect(w12.unboxRemainingMs).toBe(UNBOXING_WINDOW_MS - 12 * 3600 * 1000);

    const w36 = getInspectionWindow({ status: 'DELIVERED', delivered_at: deliveredAt }, hour36);
    expect(w36.isUnboxingActive).toBe(false);
    expect(w36.isWarrantyActive).toBe(true);
    expect(w36.unboxCountdown).toBe('Expired');
    expect(w36.hardwareWarrantyEligible).toBe(false);

    const withReceipt = getInspectionWindow(
      { status: 'DELIVERED', delivered_at: deliveredAt, received_at: hour12.toISOString() },
      hour36,
    );
    expect(withReceipt.hardwareWarrantyEligible).toBe(true);
  });

  it('computes shouldAutoRelease strictly after 7 days with no open dispute', () => {
    const deliveredAt = '2026-12-01T00:00:00.000Z';
    const beforeEnd = new Date(Date.parse(deliveredAt) + HARDWARE_WARRANTY_MS - 60_000);
    const afterEnd = new Date(Date.parse(deliveredAt) + HARDWARE_WARRANTY_MS + 60_000);

    expect(shouldAutoRelease({ status: 'DELIVERED', delivered_at: deliveredAt }, false, beforeEnd)).toBe(false);
    expect(shouldAutoRelease({ status: 'DELIVERED', delivered_at: deliveredAt }, false, afterEnd)).toBe(true);
    expect(shouldAutoRelease({ status: 'DELIVERED', delivered_at: deliveredAt }, true, afterEnd)).toBe(false);
    expect(shouldAutoRelease({ status: 'DISPUTED', delivered_at: deliveredAt }, false, afterEnd)).toBe(false);
  });

  it('formats countdown strings cleanly', () => {
    expect(formatCountdown(0)).toBe('Expired');
    expect(formatCountdown(-1000)).toBe('Expired');
    expect(formatCountdown(5 * 60_000)).toBe('5m left');
    expect(formatCountdown(3 * 3600_000 + 20 * 60_000)).toBe('3h 20m left');
    expect(formatCountdown(2 * 24 * 3600_000 + 4 * 3600_000)).toBe('2d 4h left');
  });
});
