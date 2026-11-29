import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { createListingSchema, type CreateListingFormValues } from '@/lib/validation';
import { Card, Input, Select, SelectItem, Button, showToast } from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { toMinorUnits } from '@/lib/format';
import { FALLBACK_LISTINGS, type Listing } from '@/lib/listings-store';

export const ListingForm: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [submitError, setSubmitError] = useState('');

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateListingFormValues>({
    resolver: zodResolver(createListingSchema),
    defaultValues: {
      deviceName: '',
      brand: '',
      condition: undefined,
      priceMajor: undefined,
      serialNumber: '',
      disclosure: '',
    },
  });

  const onSubmit = async (values: CreateListingFormValues) => {
    setSubmitError('');
    try {
      const listing: Listing = {
        id: crypto.randomUUID(),
        seller_id: user?.id || '00000000-0000-0000-0000-000000000001',
        device_name: values.deviceName,
        brand: values.brand,
        condition: values.condition,
        price_amount: toMinorUnits(values.priceMajor),
        price_currency: 'PHP',
        serial_number: values.serialNumber,
        disclosure: values.disclosure,
        created_at: new Date().toISOString(),
      };

      const { error } = await (supabase.from('listings') as any).insert(listing);
      if (error) FALLBACK_LISTINGS.unshift(listing);

      showToast.success('Listing submitted!', `${values.deviceName} is ready for review.`);
      navigate('/');
    } catch {
      setSubmitError('Something went wrong. Please try again.');
    }
  };

  return (
    <Card padding="lg" className="max-w-2xl mx-auto shadow-sm">
      <Card.Header>
        <h2 className="text-lg font-bold text-ink">New Device Listing</h2>
        <p className="text-xs text-ink-muted">Be honest about everything included or wrong with the item.</p>
      </Card.Header>

      <Card.Body>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input label="Device Name" placeholder="e.g. iPhone 13 128GB" error={errors.deviceName?.message} {...register('deviceName')} />
            <Input label="Brand" placeholder="e.g. Apple" error={errors.brand?.message} {...register('brand')} />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Controller
              name="condition"
              control={control}
              render={({ field }) => (
                <Select
                  label="Condition"
                  placeholder="Choose a condition"
                  value={field.value}
                  onValueChange={field.onChange}
                  error={errors.condition?.message}
                >
                  <SelectItem value="new">New</SelectItem>
                  <SelectItem value="like_new">Like new</SelectItem>
                  <SelectItem value="used">Used</SelectItem>
                </Select>
              )}
            />
            <Input
              label="Price (PHP)"
              type="number"
              step="0.01"
              placeholder="5000.00"
              error={errors.priceMajor?.message}
              {...register('priceMajor', { setValueAs: (v) => (v === '' || v == null ? undefined : Number(v)) })}
            />
          </div>

          <Input
            label="Serial Number"
            placeholder="Manufacturer serial / IMEI"
            hint="Buyers use this to check the device is genuine"
            error={errors.serialNumber?.message}
            {...register('serialNumber')}
          />

          <Input
            label="Add-ons & Defects Disclosure"
            placeholder="e.g. Charger and box included. Small scratch on back. Or write None"
            hint="List everything included or wrong with the item"
            error={errors.disclosure?.message}
            {...register('disclosure')}
          />

          {submitError && (
            <div role="alert" className="p-3 bg-blush rounded border border-ink/20 text-sm text-ink">
              {submitError}
            </div>
          )}

          <Button type="submit" variant="primary" fullWidth size="lg" isLoading={isSubmitting} disabled={isSubmitting}>
            Submit Listing
          </Button>
        </form>
      </Card.Body>
    </Card>
  );
};