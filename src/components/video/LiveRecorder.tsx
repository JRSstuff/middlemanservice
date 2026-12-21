import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, Button, Badge, showToast } from '@/components/ui';
import {
  describeCameraError,
  EVIDENCE_BUCKET,
  isChallengeExpired,
  makeVerificationCode,
  MAX_RECORDING_SECONDS,
  pickRecorderMimeType,
  RECORDER_VIDEO_BITS_PER_SECOND,
  uploadEvidenceVideo,
} from '@/lib/evidence-upload';
import { VideoCamera, Stop, ArrowClockwise, ShieldCheck, WarningCircle } from '@phosphor-icons/react';

interface LiveRecorderProps {
  dealId: string;
  userId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUploaded?: () => void;
}

/**
 * Seller Live Proof Video Recorder.
 * Strict policy: live camera capture only (NO gallery upload), displays a
 * 4-character anti-replay challenge code with 15-minute expiry, stores to
 * unified `proof-videos` bucket with SHA-256 fingerprint.
 */
export const LiveRecorder: React.FC<LiveRecorderProps> = ({
  dealId,
  userId,
  open,
  onOpenChange,
  onUploaded,
}) => {
  const [challengeCode, setChallengeCode] = useState(() => makeVerificationCode());
  const [issuedAt, setIssuedAt] = useState(() => new Date().toISOString());
  const [phase, setPhase] = useState<'idle' | 'ready' | 'recording' | 'preview' | 'uploading'>('idle');
  const [secondsLeft, setSecondsLeft] = useState(MAX_RECORDING_SECONDS);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedMime, setRecordedMime] = useState('video/webm');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const stopStream = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      stopStream();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setRecordedBlob(null);
      setPhase('idle');
      setErrorMsg(null);
      setSecondsLeft(MAX_RECORDING_SECONDS);
    }
    return () => {
      stopStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, stopStream]);

  const refreshCode = () => {
    setChallengeCode(makeVerificationCode());
    setIssuedAt(new Date().toISOString());
    setErrorMsg(null);
  };

  const startCamera = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Camera recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: true,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setPhase('ready');
    } catch (err) {
      setErrorMsg(describeCameraError(err));
    }
  };

  const startRecording = () => {
    if (!streamRef.current) return;
    if (isChallengeExpired(issuedAt)) {
      setErrorMsg('Challenge code expired (15 min limit). Generate a new code before recording.');
      return;
    }
    const mime = pickRecorderMimeType() || 'video/webm';
    setRecordedMime(mime);
    chunksRef.current = [];
    const recorder = new MediaRecorder(streamRef.current, {
      mimeType: mime || undefined,
      videoBitsPerSecond: RECORDER_VIDEO_BITS_PER_SECOND,
    });
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: mime });
      setRecordedBlob(blob);
      const url = URL.createObjectURL(blob);
      setPreviewUrl(url);
      stopStream();
      setPhase('preview');
    };
    recorderRef.current = recorder;
    recorder.start();
    setPhase('recording');
    setSecondsLeft(MAX_RECORDING_SECONDS);
    timerRef.current = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          recorder.stop();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
  };

  const handleUpload = async () => {
    if (!recordedBlob) return;
    setPhase('uploading');
    setErrorMsg(null);
    try {
      const result = await uploadEvidenceVideo({
        dealId,
        userId,
        kind: 'seller_proof',
        blob: recordedBlob,
        mimeType: recordedMime,
        code: challengeCode,
        codeIssuedAt: issuedAt,
      });
      showToast.success(
        'Live Proof Video Saved',
        `Stored in ${result.bucket} (SHA-256: ${result.fingerprintSha256.slice(0, 10)}…).`,
      );
      onUploaded?.();
      onOpenChange(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not save proof video.');
      setPhase('preview');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Dialog.Content className="max-w-lg">
        <Dialog.Header>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-green rounded text-ink">
              <VideoCamera size={20} weight="duotone" />
            </span>
            <Dialog.Title>Record Seller Live Proof Video</Dialog.Title>
          </div>
        </Dialog.Header>

        <Dialog.Description>
          Live capture only (gallery uploads disabled). Show the laptop, serial number, power-on test, and say/show the 4-character challenge code below.
        </Dialog.Description>

        <div className="my-4 space-y-3">
          {/* Challenge Code Banner */}
          <div className="p-3 bg-lime border border-ink/20 rounded-md flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                Anti-Replay Challenge Code (15 min TTL)
              </p>
              <p className="font-mono text-2xl font-bold tracking-[0.2em] text-ink">
                {challengeCode}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              leftIcon={<ArrowClockwise size={14} />}
              onClick={refreshCode}
              disabled={phase === 'recording' || phase === 'uploading'}
            >
              New Code
            </Button>
          </div>

          {errorMsg && (
            <div className="p-3 bg-blush border border-ink/20 rounded-md text-xs text-ink flex items-start gap-2">
              <WarningCircle size={16} className="shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Camera / Preview Viewport */}
          <div className="relative bg-ink rounded-md overflow-hidden aspect-video flex items-center justify-center border border-border">
            {phase === 'preview' && previewUrl ? (
              <video
                src={previewUrl}
                controls
                playsInline
                className="w-full h-full object-contain"
              />
            ) : (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className={`w-full h-full object-cover ${phase === 'idle' ? 'hidden' : 'block'}`}
              />
            )}

            {phase === 'idle' && (
              <div className="text-center text-cream p-6 space-y-2">
                <VideoCamera size={36} className="mx-auto opacity-80" />
                <p className="text-xs opacity-90">
                  Max {MAX_RECORDING_SECONDS}s · Saved privately to <code>{EVIDENCE_BUCKET}</code>
                </p>
              </div>
            )}

            {phase === 'recording' && (
              <div className="absolute top-2 left-2 right-2 flex items-center justify-between">
                <Badge variant="danger" size="sm" dot>
                  REC · {secondsLeft}s left
                </Badge>
                <span className="px-2 py-0.5 rounded bg-cream text-ink font-mono font-bold text-xs border border-ink/20">
                  CODE: {challengeCode}
                </span>
              </div>
            )}
          </div>

          <p className="text-[11px] text-ink-muted flex items-center gap-1.5">
            <ShieldCheck size={14} className="shrink-0" />
            Protected with SHA-256 hash fingerprinting to prevent reused clips.
          </p>
        </div>

        <Dialog.Footer className="flex-wrap gap-2">
          <Dialog.Close asChild>
            <Button variant="secondary" disabled={phase === 'uploading'}>
              Cancel
            </Button>
          </Dialog.Close>

          {phase === 'idle' && (
            <Button variant="primary" leftIcon={<VideoCamera size={16} />} onClick={startCamera}>
              Enable Camera
            </Button>
          )}
          {phase === 'ready' && (
            <Button variant="danger" leftIcon={<VideoCamera size={16} weight="fill" />} onClick={startRecording}>
              Start Live Recording
            </Button>
          )}
          {phase === 'recording' && (
            <Button variant="danger" leftIcon={<Stop size={16} weight="fill" />} onClick={stopRecording}>
              Stop Recording
            </Button>
          )}
          {phase === 'preview' && (
            <>
              <Button variant="secondary" onClick={() => {
                if (previewUrl) URL.revokeObjectURL(previewUrl);
                setPreviewUrl(null);
                setRecordedBlob(null);
                startCamera();
              }}>
                Re-record
              </Button>
              <Button variant="primary" onClick={handleUpload}>
                Save Proof Video
              </Button>
            </>
          )}
          {phase === 'uploading' && (
            <Button variant="primary" isLoading disabled>
              Hashing &amp; Saving…
            </Button>
          )}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
};

export default LiveRecorder;
