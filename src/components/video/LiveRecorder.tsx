import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, showToast } from '@/components/ui';
import {
  MAX_RECORDING_SECONDS,
  RECORDER_VIDEO_BITS_PER_SECOND,
  describeCameraError,
  makeVerificationCode,
  pickRecorderMimeType,
  uploadEvidenceVideo,
  type UploadResult,
} from '@/lib/evidence-upload';
import { VideoCamera, Stop, UploadSimple, ArrowCounterClockwise, WarningCircle, CheckCircle } from '@phosphor-icons/react';

interface LiveRecorderProps {
  dealId: string;
  userId?: string;
  onUploaded?: (result: UploadResult) => void;
}

type Phase = 'idle' | 'recording' | 'review' | 'uploading' | 'done';

/**
 * Seller's live proof video.
 * There is deliberately NO <input type="file"> here, so a seller cannot pick an
 * old video from the gallery. The camera picture and the random code are drawn
 * together onto a canvas and the canvas is what gets recorded, so the code is
 * burned into the saved video and not just shown on screen.
 */
export const LiveRecorder: React.FC<LiveRecorderProps> = ({ dealId, userId, onUploaded }) => {
  const sourceVideoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cameraRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const frameRef = useRef<number>(0);
  const timerRef = useRef<number>(0);
  const codeRef = useRef('');
  const mimeRef = useRef('');

  const [phase, setPhase] = useState<Phase>('idle');
  const [code, setCode] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [result, setResult] = useState<UploadResult | null>(null);

  /** Turns off the camera light and stops the drawing loop and timer. */
  const releaseCamera = useCallback(() => {
    cancelAnimationFrame(frameRef.current);
    window.clearInterval(timerRef.current);
    cameraRef.current?.getTracks().forEach((t) => t.stop());
    cameraRef.current = null;
  }, []);

  // Leaving the page mid-recording must not leave the camera on.
  useEffect(() => {
    return () => {
      releaseCamera();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.ondataavailable = null;
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
    };
  }, [releaseCamera]);

  // Free the preview file when it is replaced or the component closes.
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const stopRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop(); // onstop finishes the job
    }
  }, []);

  // Auto-stop at the time limit.
  useEffect(() => {
    if (phase === 'recording' && seconds >= MAX_RECORDING_SECONDS) stopRecording();
  }, [phase, seconds, stopRecording]);

  const startRecording = async () => {
    setError('');
    setResult(null);

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('The camera needs a secure connection (https or localhost). It will not work on a plain http address.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setError('This browser cannot record video. Try the latest Chrome, Edge, Firefox or Safari.');
      return;
    }

    let camera: MediaStream;
    try {
      camera = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: true,
      });
    } catch (err) {
      setError(describeCameraError(err));
      return;
    }
    cameraRef.current = camera;

    try {
      const source = sourceVideoRef.current!;
      const canvas = canvasRef.current!;
      source.srcObject = camera;
      await source.play();
      canvas.width = source.videoWidth || 640;
      canvas.height = source.videoHeight || 480;
      const ctx = canvas.getContext('2d')!;

      const newCode = makeVerificationCode();
      codeRef.current = newCode;
      setCode(newCode);

      // Draw the camera picture plus the code, over and over.
      const draw = () => {
        const w = canvas.width;
        const h = canvas.height;
        ctx.drawImage(source, 0, 0, w, h);
        const size = Math.round(h * 0.09);
        ctx.font = `bold ${size}px monospace`;
        const label = `CODE ${codeRef.current}`;
        const pad = size * 0.4;
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(pad, pad, ctx.measureText(label).width + pad * 2, size + pad);
        ctx.fillStyle = '#ffffff';
        ctx.textBaseline = 'top';
        ctx.fillText(label, pad * 2, pad * 1.5);
        ctx.font = `${Math.round(size * 0.45)}px monospace`;
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        const stamp = new Date().toLocaleString();
        ctx.fillRect(pad, h - size, ctx.measureText(stamp).width + pad * 2, size * 0.75);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(stamp, pad * 2, h - size + pad * 0.3);
        frameRef.current = requestAnimationFrame(draw);
      };
      draw();

      // Record the canvas picture plus the microphone sound.
      const output = canvas.captureStream(30);
      camera.getAudioTracks().forEach((t) => output.addTrack(t));

      const mimeType = pickRecorderMimeType();
      mimeRef.current = mimeType || 'video/webm';
      const recorder = new MediaRecorder(output, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: RECORDER_VIDEO_BITS_PER_SECOND,
      });
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        releaseCamera();
        const recorded = new Blob(chunksRef.current, { type: mimeRef.current });
        if (recorded.size === 0) {
          setError('The recording was empty. Please try again.');
          setPhase('idle');
          return;
        }
        setBlob(recorded);
        setPreviewUrl(URL.createObjectURL(recorded));
        setPhase('review');
      };
      recorder.start(1000);
      recorderRef.current = recorder;

      setSeconds(0);
      setPhase('recording');
      timerRef.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch {
      releaseCamera();
      setError('Could not start recording. Please try again.');
      setPhase('idle');
    }
  };

  const recordAgain = () => {
    setBlob(null);
    setPreviewUrl('');
    setResult(null);
    setError('');
    setPhase('idle');
  };

  const upload = async () => {
    if (!blob || phase === 'uploading') return; // blocks a double click
    setPhase('uploading');
    setError('');
    try {
      const res = await uploadEvidenceVideo({
        dealId,
        userId,
        kind: 'seller-video',
        blob,
        mimeType: mimeRef.current,
        code: codeRef.current,
      });
      setResult(res);
      setPhase('done');
      if (res.status === 'uploaded') {
        showToast.success('Video uploaded', 'Your proof video was saved with the deal.');
      }
      onUploaded?.(res);
    } catch (err: any) {
      setError(err?.message || 'Upload failed. Please try again.');
      setPhase('review'); // keep the recording so they can retry
    }
  };

  const recording = phase === 'recording';

  return (
    <div className="space-y-3">
      <div className="relative w-full overflow-hidden rounded-md border border-border bg-ink aspect-video">
        {/* Hidden camera source. Not display:none, because some phones stop decoding then. */}
        <video
          ref={sourceVideoRef}
          muted
          playsInline
          className="absolute h-px w-px opacity-0 pointer-events-none"
        />
        <canvas
          ref={canvasRef}
          className={`h-full w-full object-contain ${recording ? '' : 'hidden'}`}
        />
        {(phase === 'review' || phase === 'uploading' || phase === 'done') && previewUrl && (
          <video src={previewUrl} controls playsInline className="h-full w-full object-contain" />
        )}
        {phase === 'idle' && (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-white">
            <VideoCamera size={36} />
            <p className="text-sm">
              Record a live video of the item. A random code will appear in the video.
              Gallery videos are not allowed.
            </p>
          </div>
        )}
        {recording && (
          <div className="absolute right-2 top-2 rounded bg-red-600 px-2 py-0.5 font-mono text-xs text-white">
            ● {seconds}s / {MAX_RECORDING_SECONDS}s
          </div>
        )}
      </div>

      {recording && (
        <p className="text-sm text-ink">
          Show the item clearly and read out the code <strong className="font-mono">{code}</strong>.
        </p>
      )}

      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm text-red-600">
          <WarningCircle size={18} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}

      {phase === 'done' && result && (
        <p
          role="status"
          className={`flex items-start gap-2 text-sm ${
            result.status === 'uploaded' ? 'text-green-700' : 'text-amber-700'
          }`}
        >
          {result.status === 'uploaded' ? (
            <CheckCircle size={18} className="mt-0.5 shrink-0" />
          ) : (
            <WarningCircle size={18} className="mt-0.5 shrink-0" />
          )}
          <span>
            {result.status === 'uploaded'
              ? 'Uploaded. Code ' + code + ' is saved with the video.'
              : `Saved on this device only (storage said: ${result.reason}). It will be lost on refresh.`}
          </span>
        </p>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        {phase === 'idle' && (
          <Button variant="primary" fullWidth leftIcon={<VideoCamera size={18} />} onClick={startRecording}>
            Start Recording
          </Button>
        )}
        {recording && (
          <Button variant="danger" fullWidth leftIcon={<Stop size={18} />} onClick={stopRecording}>
            Stop Recording
          </Button>
        )}
        {(phase === 'review' || phase === 'uploading') && (
          <>
            <Button
              variant="primary"
              fullWidth
              leftIcon={<UploadSimple size={18} />}
              onClick={upload}
              isLoading={phase === 'uploading'}
              disabled={phase === 'uploading'}
            >
              Upload Video
            </Button>
            <Button
              variant="secondary"
              fullWidth
              leftIcon={<ArrowCounterClockwise size={18} />}
              onClick={recordAgain}
              disabled={phase === 'uploading'}
            >
              Record Again
            </Button>
          </>
        )}
      </div>
    </div>
  );
};

export default LiveRecorder;
