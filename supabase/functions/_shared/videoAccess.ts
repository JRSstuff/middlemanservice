// SAFU video access (Makkin, tracker task #40): show saved proof videos only to authorized users.
//
// WHO may see a video is decided by the DATABASE, not by this file:
//   * the videos table row is read with the CALLER'S login, so row-level security hides it unless the caller is
//     the buyer or seller of the deal, or staff on a deal that has a dispute;
//   * the signed link is made with the CALLER'S login too, so the storage policy (can_read_proof_object)
//     checks the same rule again.
// This file only turns those answers into clear results. A video you may not see and a video that does not
// exist look exactly the same to the caller, so nobody can probe for other people's videos.
import type { VideoKind } from './types.ts';

/** A signed link lives for 5 minutes (STORAGE_DESIGN.md). Ask again for a new one. */
export const SIGNED_URL_SECONDS = 300;

export interface VideoRecord {
  id: string; dealId: string; kind: VideoKind; storagePath: string;
  mimeType: string; sizeBytes: number; uploadedAt: Date; deletedAt: Date | null;
}

export interface VideoAccessDeps {
  /** Reads one videos row with the caller's login. Returns null if there is no row the caller may see. */
  loadVideo(videoId: string): Promise<VideoRecord | null>;
  /** Reads the videos rows of one deal with the caller's login (only the rows the caller may see). */
  loadDealVideos(dealId: string): Promise<VideoRecord[]>;
  /** Makes a signed link with the caller's login. Returns null if storage refuses (no access, or no file). */
  signUrl(path: string, seconds: number): Promise<string | null>;
}

export type VideoAccessCode = 'BAD_REQUEST' | 'VIDEO_NOT_FOUND' | 'VIDEO_DELETED' | 'URL_FAILED';

export type GetVideoOutcome =
  | { ok: true; videoId: string; kind: VideoKind; mimeType: string; url: string; expiresInSeconds: number }
  | { ok: false; code: VideoAccessCode; message: string };

export type ListVideosOutcome =
  | { ok: true; dealId: string; videos: Array<{ id: string; kind: VideoKind; mimeType: string; sizeBytes: number; uploadedAt: string }> }
  | { ok: false; code: VideoAccessCode; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

const NOT_FOUND = { ok: false, code: 'VIDEO_NOT_FOUND', message: 'Video not found.' } as const;

/** One video: returns a 5-minute link, or a clear reason. */
export async function getVideo(deps: VideoAccessDeps, input: { videoId: unknown }): Promise<GetVideoOutcome> {
  if (!isUuid(input.videoId)) return { ok: false, code: 'BAD_REQUEST', message: 'A valid video id is required.' };

  const video = await deps.loadVideo(input.videoId);
  if (!video) return NOT_FOUND;                       // missing and not-allowed look the same
  if (video.deletedAt) {
    return { ok: false, code: 'VIDEO_DELETED', message: 'This video was removed after the 90-day retention period.' };
  }

  let url: string | null = null;
  try { url = await deps.signUrl(video.storagePath, SIGNED_URL_SECONDS); } catch { url = null; }
  if (!url) return NOT_FOUND;                         // storage said no: same answer, nothing leaks

  return { ok: true, videoId: video.id, kind: video.kind, mimeType: video.mimeType, url, expiresInSeconds: SIGNED_URL_SECONDS };
}

/** All videos of one deal that the caller may see (no links yet: ask for each link with getVideo). */
export async function listDealVideos(deps: VideoAccessDeps, input: { dealId: unknown }): Promise<ListVideosOutcome> {
  if (!isUuid(input.dealId)) return { ok: false, code: 'BAD_REQUEST', message: 'A valid deal id is required.' };
  const rows = await deps.loadDealVideos(input.dealId);
  const videos = rows
    .filter((v) => v.dealId === input.dealId && !v.deletedAt)
    .sort((a, b) => a.uploadedAt.getTime() - b.uploadedAt.getTime())
    .map((v) => ({ id: v.id, kind: v.kind, mimeType: v.mimeType, sizeBytes: v.sizeBytes, uploadedAt: v.uploadedAt.toISOString() }));
  return { ok: true, dealId: input.dealId, videos };
}
