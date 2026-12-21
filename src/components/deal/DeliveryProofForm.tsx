import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { deliveryProofSchema, type DeliveryProofFormValues } from '@/lib/validation';
import { Dialog, Button, Input, Select, SelectItem, showToast } from '@/components/ui';
import { useTransitionDeal } from '@/hooks/useDeal';
import { Package, Truck } from '@phosphor-icons/react';

interface DeliveryProofFormProps {
  dealId: string;
  actorId?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

export const DeliveryProofForm: React.FC<DeliveryProofFormProps> = ({
  dealId,
  actorId,
  open,
  onOpenChange,
  onSuccess,
}) => {
  const transitionMutation = useTransitionDeal(dealId);
  const [proofType, setProofType] = useState<'tracking_number' | 'photo' | 'file' | 'notes'>('tracking_number');

  const {
    register,
    handleSubmit,
    setValue,
    reset,
  } = useForm<DeliveryProofFormValues>({
    resolver: zodResolver(deliveryProofSchema),
    defaultValues: {
      proofType: 'tracking_number',
      carrier: 'LBC Express (Insured Air Cargo)',
      trackingNumber: '',
      notes: '',
    },
  });

  const onSubmit = async (values: DeliveryProofFormValues) => {
    try {
      await transitionMutation.mutateAsync({
        targetStatus: 'DELIVERED',
        action: 'Seller Marked Item Dispatched & Delivered',
        actorId: actorId ?? null,
        note: values.trackingNumber
          ? `${values.carrier || 'Insured Courier'} Tracking #${values.trackingNumber}`
          : values.notes || 'Delivery completed',
        metadata: {
          proofType: values.proofType,
          carrier: values.carrier,
          trackingNumber: values.trackingNumber,
          notes: values.notes,
        },
      });

      showToast.success('Delivery Marked', '24h unboxing & 7-day hardware warranty SLA started.');
      reset();
      onOpenChange(false);
      onSuccess?.();
    } catch (err: any) {
      showToast.error('Submission Failed', err.message || 'Could not record delivery.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Dialog.Content>
        <Dialog.Header>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-green rounded text-ink">
              <Package size={20} />
            </span>
            <Dialog.Title>Mark Item Dispatched / Delivered</Dialog.Title>
          </div>
        </Dialog.Header>

        <Dialog.Description>
          Provide insured courier tracking details (mandatory for items &gt;= ₱10,000). This starts the buyer&apos;s 24h unboxing and 7-day hardware warranty SLA.
        </Dialog.Description>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 my-4">
          <Select
            label="Proof Type"
            value={proofType}
            onValueChange={(val: any) => {
              setProofType(val);
              setValue('proofType', val);
            }}
          >
            <SelectItem value="tracking_number">Courier Tracking Number</SelectItem>
            <SelectItem value="photo">Photo / File Evidence</SelectItem>
            <SelectItem value="notes">Delivery / Handover Notes</SelectItem>
          </Select>

          {proofType === 'tracking_number' && (
            <>
              <Input
                label="Insured Courier / Carrier"
                placeholder="e.g. LBC Express, Air21, J&T Insured"
                leftIcon={<Truck size={18} className="text-ink-muted" />}
                {...register('carrier')}
              />
              <Input
                label="Tracking / Waybill Number"
                placeholder="e.g. LBC-DVO-8841209"
                {...register('trackingNumber')}
              />
            </>
          )}

          <Input
            label="Delivery Notes (Optional)"
            placeholder="Double-boxed with tamper seal and anti-static wrap"
            hint="Visible to buyer and SAFU staff during review"
            {...register('notes')}
          />

          <Dialog.Footer>
            <Dialog.Close asChild>
              <Button variant="secondary">Cancel</Button>
            </Dialog.Close>
            <Button
              type="submit"
              variant="primary"
              isLoading={transitionMutation.isPending}
            >
              Submit Delivery Proof
            </Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog>
  );
};
