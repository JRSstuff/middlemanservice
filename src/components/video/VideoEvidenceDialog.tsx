import React, { useState } from 'react';
import { Dialog, Button, Badge, showToast } from '@/components/ui';
import {
  EVIDENCE_BUCKET,
  MAX_VIDEO_BYTES,
  uploadEvidenceVideo,
  validateVideoFile,
} from '@/lib/evidence-upload';
import { UploadSimple, FilmStrip, WarningCircle, ShieldCheck } from '@phosphor-icons/react';

interface VideoEvidenceDialogProps {
  dealId: string;
  userId?: string;
  kind?: 'unboxing' | 'buyer-inspection';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUploaded?: () => void;
}

/**
 * Buyer 24-Hour Continuous Unboxing Video Evidence Dialog.
 * Supports MP4 / WebM up to 50 MB stored in `proof-videos` with SHA-256 fingerprint.
 */
export const VideoEvidenceDialog: React.FC<VideoEvidenceDialogProps> = ({
  dealId,
  userId,
  kind = 'unboxing',
  open,
  onOpenChange,
  onUploaded,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validationErr = validateVideoFile({ type: file.type, size: file.size });
    if (validationErr) {
      setErrorMsg(validationErr);
      setSelectedFile(null);
      return;
    }
    setErrorMsg(null);
    setSelectedFile(file);
  };

  const handleSubmit = async () => {
    if (!selectedFile) {
      setErrorMsg('Please choose an MP4 or WebM unboxing video first.');
      return;
    }
    setIsUploading(true);
    setErrorMsg(null);
    try {
      const result = await uploadEvidenceVideo({
        dealId,
        userId,
        kind,
        blob: selectedFile,
        mimeType: selectedFile.type,
      });
      showToast.success(
        'Unboxing Video Saved',
        `Uploaded to ${result.bucket} (SHA-256: ${result.fingerprintSha256.slice(0, 10)}…).`,
      );
      setSelectedFile(null);
      onUploaded?.();
      onOpenChange(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not upload unboxing video.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Dialog.Content className="max-w-md">
        <Dialog.Header>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-green rounded text-ink">
              <FilmStrip size={20} weight="duotone" />
            </span>
            <Dialog.Title>Upload 24h Unboxing Video</Dialog.Title>
          </div>
        </Dialog.Header>

        <Dialog.Description>
          Upload one continuous, unedited video showing the sealed parcel, waybill, unboxing, and initial power-on to preserve your 7-day hardware warranty protection.
        </Dialog.Description>

        <div className="my-4 space-y-3">
          <div className="border-2 border-dashed border-border rounded-md p-5 text-center bg-cream/60 hover:bg-cream transition-colors">
            <input
              id="buyer-unboxing-video-input"
              type="file"
              accept="video/mp4,video/webm"
              onChange={handleFileChange}
              className="hidden"
            />
            <label
              htmlFor="buyer-unboxing-video-input"
              className="cursor-pointer flex flex-col items-center gap-1.5"
            >
              <UploadSimple size={28} className="text-ink-muted" />
              <span className="text-xs font-bold text-ink">
                {selectedFile ? selectedFile.name : 'Click to select MP4 or WebM video'}
              </span>
              <span className="text-[11px] text-ink-muted">
                Max {Math.round(MAX_VIDEO_BYTES / 1024 / 1024)} MB · Private bucket: <code>{EVIDENCE_BUCKET}</code>
              </span>
            </label>
          </div>

          {selectedFile && (
            <div className="flex items-center justify-between p-2.5 bg-lime/50 border border-ink/15 rounded text-xs">
              <span className="font-medium text-ink truncate">{selectedFile.name}</span>
              <Badge variant="success" size="sm">
                {(selectedFile.size / (1024 * 1024)).toFixed(1)} MB
              </Badge>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 bg-blush border border-ink/20 rounded text-xs text-ink flex items-start gap-2">
              <WarningCircle size={16} className="shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <p className="text-[11px] text-ink-muted flex items-center gap-1.5">
            <ShieldCheck size={14} className="shrink-0" />
            SHA-256 fingerprint verified to prevent duplicate video replay.
          </p>
        </div>

        <Dialog.Footer>
          <Dialog.Close asChild>
            <Button variant="secondary" disabled={isUploading}>
              Cancel
            </Button>
          </Dialog.Close>
          <Button
            variant="primary"
            onClick={handleSubmit}
            disabled={!selectedFile || isUploading}
            isLoading={isUploading}
          >
            Upload Unboxing Proof
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
};

export default VideoEvidenceDialog;
