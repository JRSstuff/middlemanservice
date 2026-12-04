import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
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
import { DEMO_USERS, useAuth } from '@/hooks/useAuth';
import { isDemoMode, supabase } from '@/lib/supabase';
import { saveDemoDeal } from '@/hooks/useDeals';
import { saveDemoTimelineEvent } from '@/hooks/useDeal';
import {
  toMinorUnits,
  formatMoney,
  calculateServiceFee,
  getDealAmounts,
  STANDARD_SERVICE_FEE_LABEL,
} from '@/lib/format';
import {
  Handshake,
  CurrencyCircleDollar,
  ShieldCheck,
  UserCircle,
  FileText,
} from '@phosphor-icons/react';

export const NewDealForm: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, profile } = useAuth();
  const [currency, setCurrency] = useState('PHP');
  const [role, setRole] = useState<'buyer' | 'seller'>(profile?.role === 'seller' ? 'seller' : 'buyer');
  const [hardwareWarranty, setHardwareWarranty] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<CreateDealFormValues>({
    resolver: zodResolver(createDealSchema),
    defaultValues: {
      title: '',
      description: '',
      terms: '',
      priceMajor: 5000,
      priceCurrency: 'PHP',
      counterpartyEmail: '',
      creatorRole: 'buyer',
    },
  });

  const priceMajor = watch('priceMajor') || 0;
  const priceMinor = toMinorUnits(priceMajor);
  const serviceFeeMinor = calculateServiceFee(priceMinor);
  const { buyerDeposit, sellerPayout } = getDealAmounts({ price_amount: priceMinor, service_fee_amount: serviceFeeMinor });

  const onSubmit = async (values: CreateDealFormValues) => {
    if (!user || profile?.role === 'staff' || profile?.role === 'admin') return;
    setIsSubmitting(true);
    try {
      const now = new Date().toISOString();
      const dealId = crypto.randomUUID();
      const email = values.counterpartyEmail.trim().toLowerCase();
      const demoAccount = role === 'buyer' ? DEMO_USERS.seller.profile : DEMO_USERS.buyer.profile;
      const counterparty = isDemoMode
        ? (demoAccount.email === email ? demoAccount : null)
        : (await supabase.from('profiles').select('id,email,display_name,role').eq('email', email).maybeSingle()).data;
      if (!counterparty || counterparty.id === user.id || counterparty.role === 'staff' || counterparty.role === 'admin') {
        throw new Error(isDemoMode ? 'Use the other demo persona’s email from the README.' : 'Enter the email of a registered buyer or seller.');
      }
      const data = {
        id: dealId,
        buyer_id: role === 'buyer' ? user.id : counterparty.id,
        seller_id: role === 'seller' ? user.id : counterparty.id,
        title: values.title,
        description: values.description || null,
        terms: values.terms,
        status: 'CREATED' as const,
        price_amount: priceMinor,
        price_currency: currency,
        service_fee_amount: serviceFeeMinor,
        hardware_warranty_eligible: hardwareWarranty,
        expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      };
      if (isDemoMode) {
        const participant = { display_name: profile?.display_name || 'Demo user', email: user.email || '' };
        const deal = {
          ...data, received_at: null, delivered_at: null, confirmed_at: null, created_at: now, updated_at: now,
          payment_provider_ref: null, payment_session_id: null,
          buyer: role === 'buyer' ? participant : counterparty,
          seller: role === 'seller' ? participant : counterparty,
        };
        saveDemoDeal(deal);
        saveDemoTimelineEvent(deal, {
          id: crypto.randomUUID(), deal_id: dealId, actor_id: user.id, from_status: null, to_status: 'CREATED',
          action: 'Deal terms established', note: 'Deal created and awaiting funding', created_at: now,
        });
      } else {
        const { error } = await supabase.from('deals').insert(data);
        if (error) throw error;
      }
      await queryClient.invalidateQueries({ queryKey: ['deals'] });

      showToast.success('Deal Created!', 'Transaction terms are now locked for review.');
      navigate(`/deals/${dealId}`);
    } catch (err: any) {
      showToast.error('Failed to create deal', err.message || 'Please check your inputs.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card padding="lg" className="max-w-2xl mx-auto shadow-sm">
      <Card.Header>
        <div className="flex items-center gap-2.5">
          <span className="p-2 bg-green rounded text-ink">
            <Handshake size={24} weight="duotone" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-ink">New Escrow Transaction</h2>
            <p className="text-xs text-ink-muted">
              Funds will be protected by our regulated escrow partner.
            </p>
          </div>
        </div>
      </Card.Header>

      <Card.Body>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          {/* Role selector */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-ink">My Role in this Transaction</label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setRole('buyer')}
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
                onClick={() => setRole('seller')}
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
                  <p className="text-[11px] text-ink-muted">I will deliver goods/work</p>
                </div>
              </button>
            </div>
          </div>

          {/* Title & Counterparty */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Item or Service Title"
              placeholder="e.g. MacBook Pro M3 or Web Design"
              error={errors.title?.message}
              {...register('title')}
            />
            <Input
              label="Counterparty Email"
              placeholder={role === 'buyer' ? 'seller@domain.com' : 'buyer@domain.com'}
              type="email"
              error={errors.counterpartyEmail?.message}
              hint="We will notify them to review terms"
              {...register('counterpartyEmail')}
            />
          </div>

          {/* Pricing & Currency */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <Input
                label="Agreed Price"
                type="number"
                step="0.01"
                placeholder="5000.00"
                leftIcon={<CurrencyCircleDollar size={18} className="text-ink-muted" />}
                error={errors.priceMajor?.message}
                hint="Stored as minor units (centavos)"
                {...register('priceMajor', { valueAsNumber: true })}
              />
            </div>
            <div>
              <Select
                label="Currency"
                value={currency}
                onValueChange={setCurrency}
              >
                <SelectItem value="PHP">PHP - Philippine Peso (₱)</SelectItem>
                <SelectItem value="USD">USD - US Dollar ($)</SelectItem>
                <SelectItem value="EUR">EUR - Euro (€)</SelectItem>
              </Select>
            </div>
          </div>

          {/* Fee Breakdown Card */}
          <div className="p-4 bg-cream border border-border rounded-md space-y-2 text-sm">
            <div className="flex justify-between items-center text-xs font-bold uppercase tracking-wide text-ink-muted">
              <span>Upfront Escrow Fee Disclosure</span>
              <Badge variant="success" size="sm">{STANDARD_SERVICE_FEE_LABEL} service fee</Badge>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-ink-muted">Item Subtotal:</span>
              <span className="font-mono font-medium font-tabular">{formatMoney(priceMinor, currency)}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-ink-muted">Escrow protection fee:</span>
              <span className="font-mono font-medium font-tabular">{formatMoney(serviceFeeMinor, currency)}</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-border font-bold text-sm">
              <span>{role === 'buyer' ? 'Total Required Deposit:' : 'Net Payout to You:'}</span>
              <span className="font-mono font-tabular">
                {role === 'buyer' ? formatMoney(buyerDeposit, currency) : formatMoney(sellerPayout, currency)}
              </span>
            </div>
          </div>

          {/* Terms & Inspection */}
          <div className="space-y-1.5">
            <Input
              label="Terms of Acceptance"
              placeholder="e.g. Buyer must verify serial number and battery health."
              error={errors.terms?.message}
              hint="Specify condition requirements and delivery milestones"
              {...register('terms')}
            />
          </div>

          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={hardwareWarranty} onChange={(event) => setHardwareWarranty(event.target.checked)} />
            <span>Hardware sale with a 7-day warranty. The 24-hour unboxing window starts at receipt.</span>
          </label>

          <div className="p-3 bg-lime rounded border border-ink/20 text-xs text-ink flex items-center gap-2.5">
            <ShieldCheck size={24} className="shrink-0" />
            <span>
              <strong>SafeSwap Guarantee:</strong> We never hold or move money in our database. The escrow partner holds all funds securely in trust.
            </span>
          </div>

          <Card.Footer className="px-0 pb-0">
            <Button
              type="submit"
              variant="primary"
              fullWidth
              size="lg"
              isLoading={isSubmitting}
            >
              Create Escrow Deal
            </Button>
          </Card.Footer>
        </form>
      </Card.Body>
    </Card>
  );
};
