import React from 'react';
import { Dialog, Button } from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';
import { LiveRecorder } from '@/components/video/LiveRecorder';
import { InspectionUpload } from '@/components/video/InspectionUpload';

interface VideoEvidenceDialogProps {
  dealId: string;
  /** 'seller' = live recorder, 'buyer' = inspection upload */
  mode: 'seller' | 'buyer' | null;
  onOpenChange: (open: boolean) => void;
}

export const VideoEvidenceDialog: React.FC<VideoEvidenceDialogProps> = ({ dealId, mode, onOpenChange }) => {
  const { user } = useAuth();

  return (
    <Dialog open={mode !== null} onOpenChange={onOpenChange}>
      <Dialog.Content>
        <Dialog.Header>
          <Dialog.Title>{mode === 'seller' ? 'Record Proof Video' : 'Upload Inspection Video'}</Dialog.Title>
        </Dialog.Header>
        <Dialog.Description>
          {mode === 'seller'
            ? 'Record the item live. The code on screen proves the video was filmed now.'
            : 'Upload a video showing the item you received.'}
        </Dialog.Description>

        <div className="my-4">
          {mode === 'seller' && <LiveRecorder dealId={dealId} userId={user?.id} />}
          {mode === 'buyer' && <InspectionUpload dealId={dealId} userId={user?.id} />}
        </div>

        <Dialog.Footer>
          <Dialog.Close asChild>
            <Button variant="secondary">Close</Button>
          </Dialog.Close>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
};

export default VideoEvidenceDialog;
