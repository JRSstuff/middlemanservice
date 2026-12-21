import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { createDealSchema, type CreateDealFormValues } from '@/lib/validation';
import {
  Card,
  Input,
  Select,
  SelectItem,
  Button,
  Badge,
  showToast,
} from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';
import { useCreateDeal } from '@/hooks/useDeals';
import { listListingsFromStore, SEED_USER_IDS } from '@/lib/safu-store';
import {
  toMinorUnits,
  toMajorUnits,
  formatMoney,
  calculateServiceFee,
  STANDARD_SERVICE_FEE_LABEL,
} from '@/lib/format';
import {
  Handshake,
  CurrencyCircleDollar,
  ShieldCheck,
  UserCircle,
} from '@phosphor-icons/react';

export const NewDealForm: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const listingIdParam = searchParams.get('listingId');
  const { user, profile } = useAuth();
  const createDealMutation = useCreateDeal();

  const [currency, setCurrency] = useState('PHP');
  const [role, setRole] = useState<'buyer' | 'seller'>(
    profile?.role === 'seller' ? 'seller' : 'buyer',
  );
  const [matchedListingId, setMatchedListingId] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `deal-key-${Date.now()}`,
  );

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<CreateDealFormValues>({
    resolver: zodResolver(createDealSchema),
    defaultValues: {
      title: '',
      description: '',
      terms:
        '24h continuous unboxing video required. 7-day hardware warranty SLA (FurMark, CrystalDiskInfo, Windows Battery Report). Insured courier required.',
      priceMajor: 52000,
      priceCurrency: 'PHP',
      counterpartyEmail: profile?.role === 'seller' ? 'buyer@safu.dev' : 'seller@safu.dev',
      creatorRole: profile?.role === 'seller' ? 'seller' : 'buyer',
    },
  });

  // Pre-fill from ?listingId= when navigating from a Verified Device Listing card
  useEffect(() => {
    if (!listingIdParam) return;
    const found = listListingsFromStore().find((l) => l.id === listingIdParam);
    if (found) {
      setMatchedListingId(found.id);
      setValue('title', found.device_name);
      setValue('priceMajor', toMajorUnits(found.price_amount));
      setValue(
        'description',
        `${found.brand} (${found.condition.replace('_', ' ')}) · S/N: ${found.serial_number}. Disclosure: ${found.disclosure}`,
      );
      setValue(
        'terms',
        `Verify serial number ${found.serial_number} via live proof video. 24h continuous unboxing video & 7-day hardware warranty SLA (FurMark, CrystalDiskInfo, Windows Battery Report). Insured courier required.`,
      );
      setCurrency(found.price_currency || 'PHP');
      setValue('priceCurrency', found.price_currency || 'PHP');
    }
  }, [listingIdParam, setValue]);

  const handleRoleChange = (nextRole: 'buyer' | 'seller') => {
    setRole(nextRole);
    setValue('creatorRole', nextRole);
    setValue('counterpartyEmail', nextRole === 'buyer' ? 'seller@safu.dev' : 'buyer@safu.dev');
  };

  const priceMajor = watch('priceMajor') || 0;
  const priceMinor = toMinorUnits(Number.isFinite(priceMajor) ? priceMajor : 0);
  const serviceFeeMinor = calculateServiceFee(priceMinor); // locked 2.5%
  const totalBuyerDeposit = priceMinor + serviceFeeMinor;
  const netSellerPayout = priceMinor;

  const onSubmit = async (values: CreateDealFormValues) => {
    if (createDealMutation.isPending) return; // BUG-03 guard
    try {
      const currentUserId =
        user?.id || (role === 'buyer' ? SEED_USER_IDS.buyer : SEED_USER_IDS.seller);
      const isBuyerCreator = role === 'buyer';
      const buyerId = isBuyerCreator ? currentUserId : SEED_USER_IDS.buyer;
      const sellerId = isBuyerCreator ? SEED_USER_IDS.seller : currentUserId;

      const created = await createDealMutation.mutateAsync({
        idempotencyKey: idempotencyKeyRef.current,
        listing_id: matchedListingId,
        buyer_id: buyerId,
        seller_id: sellerId,
        title: values.title,
        description: values.description || null,
        terms: values.terms,
        price_amount: toMinorUnits(values.priceMajor),
        price_currency: currency,
        buyer: {
          display_name: isBuyerCreator
            ? profile?.display_name || 'Buyer Alex'
            : values.counterpartyEmail.split('@')[0],
          email: isBuyerCreator ? user?.email || 'buyer@safu.dev' : values.counterpartyEmail,
        },
        seller: {
          display_name: !isBuyerCreator
            ? profile?.display_name || 'Seller Maria'
            : values.counterpartyEmail.split('@')[0],
          email: !isBuyerCreator ? user?.email || 'seller@safu.dev' : values.counterpartyEmail,
        },
      });

      showToast.success('Escrow Deal Created!', 'Proceed to QR Ph deposit or review the deal timeline.');
      navigate(`/deals/${created.id}`);
    } catch (err: any) {
      showToast.error('Failed to create deal', err.message || 'Please check your inputs.');
    }
  };

  return (
    <Card padding="lg" className="max-w-2xl mx-auto shadow-sm">
      <Card.Header>
        <div className="flex items-center gap-2.5">
          <span className="p-2 bg-green rounded text-ink border border-ink/10">
            <Handshake size={24} weight="duotone" />
          </span>
          <div>
            <h1 className="text-lg font-bold text-ink">New SAFU Escrow Transaction</h1>
            <p className="text-xs text-ink-muted">
              Protected Manila-to-Mindanao hardware escrow with locked {STANDARD_SERVICE_FEE_LABEL} fee.
            </p>
          </div>
        </div>
      </Card.Header>

      <Card.Body>
        {matchedListingId && (
          <div className="mb-4 p-3 bg-lime/60 border border-ink/20 rounded-md text-xs text-ink">
            <strong>Pre-filled from Verified Listing</strong> — review terms and submit to initialize escrow.
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
          {/* Role selector */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-ink">My Role in this Transaction</label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleRoleChange('buyer')}
                className={`p-3 rounded-md border text-left flex items-center gap-2.5 transition-all focus-ring ${
                  role === 'buyer'
                    ? 'border-green bg-cream ring-2 ring-green'
                    : 'border-border bg-white hover:bg-hover'
                }`}
              >
                <span className="p-1.5 rounded-full bg-lime text-ink">
                  <UserCircle size={18} />
                </span>
                <div>
                  <p className="text-xs font-bold text-ink">I am Buying</p>
                  <p className="text-[11px] text-ink-muted">I will fund escrow</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleRoleChange('seller')}
                className={`p-3 rounded-md border text-left flex items-center gap-2.5 transition-all focus-ring ${
                  role === 'seller'
                    ? 'border-green bg-cream ring-2 ring-green'
                    : 'border-border bg-white hover:bg-hover'
                }`}
              >
                <span className="p-1.5 rounded-full bg-lime text-ink">
                  <UserCircle size={18} />
                </span>
                <div>
                  <p className="text-xs font-bold text-ink">I am Selling</p>
                  <p className="text-[11px] text-ink-muted">I will record proof &amp; ship</p>
                </div>
              </button>
            </div>
          </div>

          {/* Title & Counterparty */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Device / Item Title"
              placeholder="e.g. MacBook Pro M3 Max 16-inch"
              error={errors.title?.message}
              {...register('title')}
            />
            <Input
              label="Counterparty Email"
              placeholder={role === 'buyer' ? 'seller@safu.dev' : 'buyer@safu.dev'}
              type="email"
              error={errors.counterpartyEmail?.message}
              hint="Links the other party to this deal"
              {...register('counterpartyEmail')}
            />
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <label htmlFor="deal-description" className="text-sm font-medium text-ink">
              Specifications &amp; Disclosures (Optional)
            </label>
            <textarea
              id="deal-description"
              rows={2}
              placeholder="Specs, battery health, serial number, included accessories..."
              className="w-full rounded-md border border-border bg-white p-3 text-sm text-ink placeholder:text-ink-light focus:border-green focus-ring outline-none"
              {...register('description')}
            />
          </div>

          {/* Pricing & Currency */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <Input
                label="Agreed Price (PHP)"
                type="number"
                step="0.01"
                placeholder="52000"
                leftIcon={<CurrencyCircleDollar size={18} className="text-ink-muted" />}
                error={errors.priceMajor?.message}
                hint="Enter price in PHP (e.g., 52000 for ₱52,000.00). Stored internally in integer centavos."
                {...register('priceMajor', { valueAsNumber: true })}
              />
            </div>
            <div>
              <Select
                label="Currency"
                value={currency}
                onValueChange={(val) => {
                  setCurrency(val);
                  setValue('priceCurrency', val);
                }}
              >
                <SelectItem value="PHP">PHP - Philippine Peso (₱)</SelectItem>
                <SelectItem value="USD">USD - US Dollar ($)</SelectItem>
                <SelectItem value="EUR">EUR - Euro (€)</SelectItem>
              </Select>
            </div>
          </div>

          {/* Fee Breakdown Card — Locked 2.5% */}
          <div className="p-4 bg-cream border border-border rounded-md space-y-2 text-sm">
            <div className="flex justify-between items-center text-xs font-bold uppercase tracking-wide text-ink-muted flex-wrap gap-2">
              <span>Upfront SAFU Fee Disclosure</span>
              <Badge variant="success" size="sm">
                {STANDARD_SERVICE_FEE_LABEL} Locked Fee
              </Badge>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-ink-muted">Item Price (Subtotal):</span>
              <span className="font-mono font-medium font-tabular">
                {formatMoney(priceMinor, currency)}
              </span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-ink-muted">
                SAFU Escrow Fee ({STANDARD_SERVICE_FEE_LABEL}):
              </span>
              <span className="font-mono font-medium font-tabular">
                {formatMoney(serviceFeeMinor, currency)}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-border font-bold text-sm">
              <span>Buyer Deposit (Price + {STANDARD_SERVICE_FEE_LABEL}):</span>
              <span className="font-mono font-tabular">
                {formatMoney(totalBuyerDeposit, currency)}
              </span>
            </div>
            <div className="flex justify-between text-xs text-ink-muted">
              <span>Seller Payout (100% of Price):</span>
              <span className="font-mono font-semibold text-ink font-tabular">
                {formatMoney(netSellerPayout, currency)}
              </span>
            </div>
          </div>

          {/* Terms & Inspection */}
          <div className="space-y-1.5">
            <label htmlFor="deal-terms" className="text-sm font-medium text-ink">
              Inspection Window &amp; Terms of Acceptance
            </label>
            <textarea
              id="deal-terms"
              rows={3}
              placeholder="e.g. 24h continuous unboxing video, 7-day hardware warranty SLA..."
              className="w-full rounded-md border border-border bg-white p-3 text-sm text-ink placeholder:text-ink-light focus:border-green focus-ring outline-none"
              {...register('terms')}
            />
            {errors.terms?.message && (
              <p className="text-xs text-ink bg-blush px-2 py-1 rounded-sm border border-ink/10">
                {errors.terms.message}
              </p>
            )}
          </div>

          <div className="p-3 bg-lime rounded border border-ink/20 text-xs text-ink flex items-center gap-2.5">
            <ShieldCheck size={24} className="shrink-0" />
            <span>
              <strong>SAFU Guarantee:</strong> Funds are held in trust until delivery &amp; hardware verification pass, protected by Four-Eyes staff approval.
            </span>
          </div>

          <Card.Footer className="px-0 pb-0">
            <Button
              type="submit"
              variant="primary"
              fullWidth
              size="lg"
              isLoading={createDealMutation.isPending}
              disabled={createDealMutation.isPending}
            >
              Create Escrow Deal
            </Button>
          </Card.Footer>
        </form>
      </Card.Body>
    </Card>
  );
};
