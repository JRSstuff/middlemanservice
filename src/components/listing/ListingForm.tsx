import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { createListingSchema, type CreateListingFormValues } from '@/lib/validation';
import { Card, Input, Select, SelectItem, Button, showToast } from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { toMinorUnits } from '@/lib/format';

const CONDITION_LABELS: Record<string, string> = {
  new: 'New',
  like_new: 'Like new',
  used: 'Used',
};

type SaveError = { code?: string; message?: string } | null;

// Turns a database or network error into a message the seller can act on.
function describeSaveError(error: SaveError): string {
  const message = (error?.message ?? '').toLowerCase();
  if (message.includes('fetch')) {
    return 'Could not reach the server. Check your internet connection and try again.';
  }
  if (error?.code === '42501') {
    return 'Your account is not allowed to create listings. Sign in as a seller and try again.';
  }
  if (error?.code === '23514') {
    return 'A value is outside the allowed range. Check the field lengths and the price.';
  }
  return 'The listing could not be saved. Please try again.';
}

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
      model: '',
      condition: undefined,
      priceMajor: undefined,
      serialNumber: '',
      disclosure: '',
    },
  });

  const onSubmit = async (values: CreateListingFormValues) => {
    setSubmitError('');

    if (!user) {
      setSubmitError('Sign in as a seller to create a listing.');
      return;
    }

    let listingId: string | null = null;

    try {
      // 1. The listing itself. The database sets status to "draft" on its own.
      const { data: listing, error: listingError } = await (supabase.from('listings') as any)
        .insert({
          seller_id: user.id,
          title: values.deviceName.trim(),
          brand: values.brand.trim(),
          model: values.model.trim(),
          price_centavos: toMinorUnits(values.priceMajor),
        })
        .select('id')
        .single();

      if (listingError || !listing) {
        setSubmitError(describeSaveError(listingError));
        return;
      }
      listingId = listing.id as string;

      // 2. The serial number goes in its own table, linked by listing_id.
      const { error: serialError } = await (supabase.from('serials') as any).insert({
        listing_id: listingId,
        component: 'unit',
        serial_number: values.serialNumber.trim(),
      });
      if (serialError) throw serialError;

      // 3. Disclosures: the unit's condition (provisional, see note) and the add-ons.
      const { error: disclosureError } = await (supabase.from('disclosures') as any).insert([
        {
          listing_id: listingId,
          kind: 'unit',
          description: `Condition: ${CONDITION_LABELS[values.condition] ?? values.condition}`,
        },
        {
          listing_id: listingId,
          kind: 'add_on',
          description: values.disclosure.trim(),
        },
      ]);
      if (disclosureError) throw disclosureError;

      showToast.success('Listing saved', `${values.deviceName} was saved as a draft.`);
      navigate('/');
    } catch (err) {
      // Best effort: hide the half-created listing. The database may refuse this.
      if (listingId) {
        try {
          await (supabase.from('listings') as any).update({ status: 'withdrawn' }).eq('id', listingId);
        } catch {
          /* ignore */
        }
      }
      setSubmitError(describeSaveError(err as SaveError));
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
            <Input label="Model" placeholder="e.g. iPhone 13" error={errors.model?.message} {...register('model')} />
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
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Price (PHP)"
              type="number"
              step="0.01"
              placeholder="5000.00"
              error={errors.priceMajor?.message}
              {...register('priceMajor', { setValueAs: (v) => (v === '' || v == null ? undefined : Number(v)) })}
            />
            <Input
              label="Serial Number"
              placeholder="Manufacturer serial / IMEI"
              hint="Buyers use this to check the device is genuine"
              error={errors.serialNumber?.message}
              {...register('serialNumber')}
            />
          </div>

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