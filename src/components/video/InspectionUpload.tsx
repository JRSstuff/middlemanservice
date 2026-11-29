import React, { useRef, useState } from 'react';
import { Button, showToast } from '@/components/ui';
import { uploadEvidenceVideo, validateVideoFile, type UploadResult } from '@/lib/evidence-upload';
import { UploadSimple, WarningCircle, CheckCircle } from '@phosphor-icons/react';

interface InspectionUploadProps {
  dealId: string;
  userId?: string;
  onUploaded?: (result: UploadResult) => void;
}

/**
 * Buyer's inspection video. The task only says "buyer can upload", so this
 * accepts a chosen file. If the team decides buyers must also record live,
 * use <LiveRecorder /> here instead.
 */
export const InspectionUpload: React.FC<InspectionUploadProps> = ({ dealId, userId, onUploaded }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] ?? null;
    setResult(null);
    if (!picked) {
      setFile(null);
      return;
    }
    const problem = validateVideoFile(picked);
    if (problem) {
      setError(problem);
      setFile(null);
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    setError('');
    setFile(picked);
  };

  const upload = async () => {
    if (!file || uploading) return; // blocks a double click
    setUploading(true);
    setError('');
    try {
      const res = await uploadEvidenceVideo({
        dealId,
        userId,
        kind: 'buyer-inspection',
        blob: file,
        mimeType: file.type,
      });
      setResult(res);
      setFile(null);
      if (inputRef.current) inputRef.current.value = '';
      if (res.status === 'uploaded') {
        showToast.success('Inspection video uploaded', 'It was saved with the deal.');
      }
      onUploaded?.(res);
    } catch (err: any) {
      setError(err?.message || 'Upload failed. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label htmlFor="inspection-video" className="text-sm font-medium text-ink">
          Inspection video
        </label>
        <input
          id="inspection-video"
          ref={inputRef}
          type="file"
          accept="video/*"
          onChange={onPick}
          className="block w-full text-sm text-ink file:mr-3 file:min-h-[44px] file:rounded-md file:border file:border-border file:bg-white file:px-4 file:text-sm"
        />
        <p className="text-xs text-ink-muted">Show the item as you received it, including the serial number.</p>
      </div>

      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm text-red-600">
          <WarningCircle size={18} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}

      {result && (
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
              ? 'Uploaded.'
              : `Saved on this device only (storage said: ${result.reason}). It will be lost on refresh.`}
          </span>
        </p>
      )}

      <Button
        variant="primary"
        fullWidth
        leftIcon={<UploadSimple size={18} />}
        onClick={upload}
        isLoading={uploading}
        disabled={!file || uploading}
      >
        Upload Inspection Video
      </Button>
    </div>
  );
};

export default InspectionUpload;
