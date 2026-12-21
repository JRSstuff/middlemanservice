import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./supabase', () => ({
  isDemoMode: true,
  supabase: {
    from: vi.fn(),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
      })),
    },
  },
}));

import {
  ALLOWED_VIDEO_MIME_TYPES,
  CHALLENGE_TTL_MS,
  EVIDENCE_BUCKET,
  MAX_VIDEO_BYTES,
  baseMimeType,
  buildEvidencePath,
  extensionForMime,
  isChallengeExpired,
  makeVerificationCode,
  validateVideoFile,
} from './evidence-upload';
import { resetDemoStore } from './safu-store';

describe('SAFU Video Evidence Rules (`proof-videos`)', () => {
  beforeEach(() => {
    resetDemoStore();
  });

  it('targets the unified private proof-videos bucket with 50MB MP4/WebM limits', () => {
    expect(EVIDENCE_BUCKET).toBe('proof-videos');
    expect(MAX_VIDEO_BYTES).toBe(50 * 1024 * 1024);
    expect(ALLOWED_VIDEO_MIME_TYPES).toEqual(['video/mp4', 'video/webm']);
    expect(CHALLENGE_TTL_MS).toBe(15 * 60 * 1000);
  });

  it('generates a 4-character alphanumeric challenge code without ambiguous chars', () => {
    for (let i = 0; i < 20; i++) {
      const code = makeVerificationCode();
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
    }
  });

  it('expires challenge codes strictly after 15 minutes', () => {
    const issued = '2026-12-01T12:00:00.000Z';
    expect(isChallengeExpired(issued, new Date('2026-12-01T12:14:59.000Z'))).toBe(false);
    expect(isChallengeExpired(issued, new Date('2026-12-01T12:15:00.000Z'))).toBe(false);
    expect(isChallengeExpired(issued, new Date('2026-12-01T12:15:01.000Z'))).toBe(true);
  });

  it('validates MIME types and file sizes', () => {
    expect(validateVideoFile({ type: 'video/mp4', size: 1024 })).toBeNull();
    expect(validateVideoFile({ type: 'video/webm;codecs=vp8,opus', size: 2048 })).toBeNull();
    expect(validateVideoFile({ type: 'image/png', size: 1024 })).toMatch(/MP4 or WebM/i);
    expect(validateVideoFile({ type: 'video/mp4', size: 0 })).toMatch(/empty/i);
    expect(validateVideoFile({ type: 'video/mp4', size: MAX_VIDEO_BYTES + 1 })).toMatch(/50 MB/i);
  });

  it('normalizes MIME types and builds deterministic storage paths', () => {
    expect(baseMimeType('video/webm;codecs=vp8,opus')).toBe('video/webm');
    expect(extensionForMime('video/mp4')).toBe('mp4');
    expect(extensionForMime('video/webm;codecs=vp8')).toBe('webm');

    const path = buildEvidencePath({
      dealId: '11111111-1111-1111-1111-111111111111',
      kind: 'seller-video',
      mimeType: 'video/webm;codecs=vp8',
      code: 'ab2k',
      now: new Date('2026-12-01T08:30:00.000Z'),
    });
    expect(path).toBe(
      '11111111-1111-1111-1111-111111111111/seller-video/20261201T083000000Z-codeAB2K.webm',
    );
  });
});
