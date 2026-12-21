import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  createListingSchema,
  type CreateListingFormValues,
} from '@/lib/validation';
import { addListingInStore, listListingsFromStore, type SafuListing } from '@/lib/safu-store';
import { useAuth } from '@/hooks/useAuth';
import {
  Card,
  Input,
  Select,
  SelectItem,
  Button,
  Badge,
  showToast,
} from '@/components/ui';
import {
  calculateServiceFee,
  formatMoney,
  toMinorUnits,
  STANDARD_SERVICE_FEE_LABEL,
} from '@/lib/format';
import {
  Tag,
  Laptop,
  ShieldCheck,
  ArrowRight,
  Barcode,
} from '@phosphor-icons/react';

const CONDITION_LABELS: Record<SafuListing['condition'], string> = {
  new: 'Brand New',
  like_new: 'Like New',
  used: 'Used / Pre-Owned',
};

export const ListingForm: React.FC = () => {
  const { user } = useAuth();
  const [model, setModel] = useState('');
  const [condition, setCondition] = useState<SafuListing['condition']>('like_new');
  const [listings, setListings] = useState<SafuListing[]>(() => listListingsFromStore());
  const [justCreated, setJustCreated] = useState<SafuListing | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateListingFormValues>({
    resolver: zodResolver(createListingSchema),
    defaultValues: {
      deviceName: '',
      brand: '',
      condition: 'like_new',
      priceMajor: 45000,
      serialNumber: '',
      disclosure: '',
    },
  });

  const priceMajor = watch('priceMajor') || 0;
  const priceMinor = toMinorUnits(Number.isFinite(priceMajor) ? priceMajor : 0);
  const feeMinor = calculateServiceFee(priceMinor);

  const onSubmit = async (values: CreateListingFormValues) => {
    const trimmedModel = model.trim();
    const combinedName = trimmedModel && !values.deviceName.toLowerCase().includes(trimmedModel.toLowerCase())
      ? `${values.deviceName.trim()} ${trimmedModel}`
      : values.deviceName.trim();

    const created = addListingInStore({
      seller_id: user?.id || '00000000-0000-0000-0000-000000000002',
      device_name: combinedName,
      brand: values.brand.trim(),
      condition: values.condition,
      price_amount: toMinorUnits(values.priceMajor),
      price_currency: 'PHP',
      serial_number: values.serialNumber.trim().toUpperCase(),
      disclosure: values.disclosure.trim(),
      status: 'active',
    });

    setListings(listListingsFromStore());
    setJustCreated(created);
    setModel('');
    reset({
      deviceName: '',
      brand: '',
      condition: 'like_new',
      priceMajor: 45000,
      serialNumber: '',
      disclosure: '',
    });
    setCondition('like_new');
    showToast.success('Device Listing Published', `${created.device_name} is now saved and ready for escrow.`);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <Card padding="lg" className="shadow-sm">
        <Card.Header>
          <div className="flex items-center gap-2.5">
            <span className="p-2 bg-green rounded text-ink border border-ink/10">
              <Tag size={22} weight="duotone" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-ink">Create Verified Device Listing</h1>
              <p className="text-xs text-ink-muted">
                Declare the exact serial number and cosmetic/hardware disclosures for SAFU escrow protection.
              </p>
            </div>
          </div>
        </Card.Header>

        <Card.Body>
          {justCreated && (
            <div className="mb-5 p-4 bg-lime border border-ink/20 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-ink space-y-0.5">
                <p className="font-bold text-sm">Listing saved persistently!</p>
                <p>
                  {justCreated.device_name} ({formatMoney(justCreated.price_amount, justCreated.price_currency)}) — S/N:{' '}
                  <span className="font-mono font-semibold">{justCreated.serial_number}</span>
                </p>
              </div>
              <Link to={`/deals/new?listingId=${encodeURIComponent(justCreated.id)}`} className="shrink-0">
                <Button size="sm" variant="primary" rightIcon={<ArrowRight size={14} />}>
                  Start Escrow Deal
                </Button>
              </Link>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="Device Name"
                placeholder="e.g. MacBook Air M2 13-inch"
                leftIcon={<Laptop size={18} className="text-ink-muted" />}
                error={errors.deviceName?.message}
                {...register('deviceName')}
              />
              <Input
                label="Brand"
                placeholder="e.g. Apple, ASUS, Lenovo, Dell"
                error={errors.brand?.message}
                {...register('brand')}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Input
                label="Model / Variant (Optional)"
                placeholder="e.g. A2681 16GB/512GB"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                hint="Appended to device title"
              />
              <Select
                label="Condition"
                value={condition}
                onValueChange={(v) => {
                  const next = v as SafuListing['condition'];
                  setCondition(next);
                  setValue('condition', next, { shouldValidate: true });
                }}
                error={errors.condition?.message}
              >
                <SelectItem value="new">Brand New (Sealed)</SelectItem>
                <SelectItem value="like_new">Like New (Minimal Use)</SelectItem>
                <SelectItem value="used">Used / Pre-Owned</SelectItem>
              </Select>
              <Input
                label="Serial Number"
                placeholder="e.g. C02X99ABMD6R"
                leftIcon={<Barcode size={18} className="text-ink-muted" />}
                error={errors.serialNumber?.message}
                hint="Verified in live proof video"
                {...register('serialNumber')}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="Asking Price (PHP)"
                type="number"
                step="0.01"
                placeholder="45000"
                error={errors.priceMajor?.message}
                hint="Enter price in PHP (e.g., 52000 for ₱52,000.00). Stored internally in integer centavos."
                {...register('priceMajor', { valueAsNumber: true })}
              />
              <div className="p-3 bg-cream border border-border rounded-md text-xs space-y-1 flex flex-col justify-center">
                <div className="flex justify-between">
                  <span className="text-ink-muted">Seller Payout (100% of price):</span>
                  <span className="font-mono font-bold text-ink font-tabular">
                    {formatMoney(priceMinor, 'PHP')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-muted">Buyer SAFU Fee ({STANDARD_SERVICE_FEE_LABEL}):</span>
                  <span className="font-mono text-ink-muted font-tabular">
                    +{formatMoney(feeMinor, 'PHP')}
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-border font-semibold text-ink">
                  <span>Buyer Total Deposit:</span>
                  <span className="font-mono font-tabular">
                    {formatMoney(priceMinor + feeMinor, 'PHP')}
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="listing-disclosure" className="text-sm font-medium text-ink">
                Mandatory Unit &amp; Add-on Disclosures <span className="text-ink-muted">*</span>
              </label>
              <textarea
                id="listing-disclosure"
                rows={3}
                placeholder="List included charger/box/sleeve, battery health %, cycle count, and EVERY scratch, dent, or defect (or write None)."
                className="w-full rounded-md border border-border bg-white p-3 text-sm text-ink placeholder:text-ink-light focus:border-green focus-ring outline-none"
                {...register('disclosure')}
              />
              {errors.disclosure?.message && (
                <p className="text-xs text-ink bg-blush px-2 py-1 rounded-sm border border-ink/10">
                  {errors.disclosure.message}
                </p>
              )}
              <p className="text-[11px] text-ink-muted">
                Undisclosed defects shift return shipping cost to the seller under SAFU policy.
              </p>
            </div>

            <div className="p-3 bg-lime rounded-md border border-ink/20 text-xs text-ink flex items-center gap-2.5">
              <ShieldCheck size={20} className="shrink-0" />
              <span>
                Listings are persisted immediately in SAFU storage and appear on the Dashboard under{' '}
                <strong>Verified Device Listings</strong>.
              </span>
            </div>

            <Card.Footer className="px-0 pb-0">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                isLoading={isSubmitting}
                disabled={isSubmitting}
              >
                Publish Verified Listing
              </Button>
            </Card.Footer>
          </form>
        </Card.Body>
      </Card>

      {/* Persisted listings list */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-ink">
            All Device Listings ({listings.length})
          </h2>
          <Link to="/" className="text-xs font-semibold text-ink underline hover:text-ink-muted">
            View on Dashboard
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {listings.map((item) => (
            <Card key={item.id} padding="md" className="bg-white space-y-2.5 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <Badge variant={item.status === 'active' ? 'success' : 'info'} size="sm" dot>
                    {item.status === 'active' ? 'Available' : item.status.toUpperCase()}
                  </Badge>
                  <span className="text-[11px] font-mono text-ink-muted">
                    {CONDITION_LABELS[item.condition]}
                  </span>
                </div>
                <h3 className="font-bold text-sm text-ink">{item.device_name}</h3>
                <p className="text-xs text-ink-muted">
                  {item.brand} · S/N: <span className="font-mono">{item.serial_number}</span>
                </p>
                <p className="text-xs text-ink-muted line-clamp-2">{item.disclosure}</p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
                <span className="font-mono font-bold text-sm text-ink font-tabular">
                  {formatMoney(item.price_amount, item.price_currency)}
                </span>
                <Link to={`/deals/new?listingId=${encodeURIComponent(item.id)}`}>
                  <Button size="sm" variant="secondary" rightIcon={<ArrowRight size={14} />}>
                    Start Escrow Deal
                  </Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
};

export default ListingForm;
