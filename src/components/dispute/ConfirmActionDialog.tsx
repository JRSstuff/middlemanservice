import React from 'react';
import { Dialog, Button } from '@/components/ui';

interface ConfirmActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'primary' | 'danger';
  isLoading?: boolean;
  onConfirm: () => void;
}

/** Small "are you sure?" modal for actions that cannot be undone. */
export const ConfirmActionDialog: React.FC<ConfirmActionDialogProps> = ({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  variant = 'primary',
  isLoading,
  onConfirm,
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <Dialog.Content>
      <Dialog.Header>
        <Dialog.Title>{title}</Dialog.Title>
      </Dialog.Header>
      <Dialog.Description>{description}</Dialog.Description>
      <Dialog.Footer>
        <Dialog.Close asChild>
          <Button variant="secondary" type="button">Cancel</Button>
        </Dialog.Close>
        <Button variant={variant} type="button" isLoading={isLoading} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </Dialog.Footer>
    </Dialog.Content>
  </Dialog>
);

export default ConfirmActionDialog;
