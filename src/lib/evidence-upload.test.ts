import { describe, it, expect } from 'vitest';
import {
  buildEvidencePath,
  describeCameraError,
  extensionForMime,
  makeVerificationCode,
  validateVideoFile,
  MAX_VIDEO_BYTES,
} from './evidence-upload';

describe('makeVerificationCode', () => {
  it('always returns 4 digits', () => {
    for (let i = 0; i < 200; i++) {
      expect(makeVerificationCode()).toMatch(/^\d{4}$/);
    }
  });
});

describe('extensionForMime', () => {
  it('maps recorder formats to file extensions', () => {
    expect(extensionForMime('video/webm;codecs=vp8,opus')).toBe('webm');
    expect(extensionForMime('video/mp4')).toBe('mp4');
    expect(extensionForMime('video/quicktime')).toBe('mov');
  });
});

describe('buildEvidencePath', () => {
  const now = new Date('2026-11-29T03:15:00.000Z');

  it('starts with the deal id folder (the storage policy needs this) and keeps the code', () => {
    const path = buildEvidencePath({
      dealId: 'deal-1', kind: 'seller-video', mimeType: 'video/webm', code: '0427', now,
    });
    expect(path).toBe('deal-1/seller-video/20261129T031500000Z-code0427.webm');
  });

  it('leaves out the code for buyer videos', () => {
    const path = buildEvidencePath({
      dealId: 'deal-1', kind: 'buyer-inspection', mimeType: 'video/mp4', now,
    });
    expect(path).toBe('deal-1/buyer-inspection/20261129T031500000Z.mp4');
  });
});

describe('validateVideoFile', () => {
  it('accepts a normal video', () => {
    expect(validateVideoFile({ type: 'video/mp4', size: 1000 })).toBeNull();
  });
  it('rejects non-video files', () => {
    expect(validateVideoFile({ type: 'image/png', size: 1000 })).not.toBeNull();
  });
  it('rejects empty files', () => {
    expect(validateVideoFile({ type: 'video/mp4', size: 0 })).not.toBeNull();
  });
  it('rejects files over the size limit', () => {
    expect(validateVideoFile({ type: 'video/mp4', size: MAX_VIDEO_BYTES + 1 })).not.toBeNull();
  });
});

describe('describeCameraError', () => {
  it('explains a blocked camera', () => {
    const err = new DOMException('denied', 'NotAllowedError');
    expect(describeCameraError(err)).toMatch(/blocked/i);
  });
  it('explains a missing camera', () => {
    expect(describeCameraError(new DOMException('x', 'NotFoundError'))).toMatch(/no camera/i);
  });
  it('has a fallback message', () => {
    expect(describeCameraError(new Error('weird'))).toMatch(/could not start/i);
  });
});
