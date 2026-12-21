import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useDeals } from '@/hooks/useDeals';
import {
  listListingsFromStore,
  subscribeSafuStore,
  type SafuListing,
} from '@/lib/safu-store';
import { Button, Card, Badge, EmptyState, Skeleton } from '@/components/ui';
import { STATUS_META } from '@/lib/state-machine';
import {
  formatMoney,
  getDealAmounts,
  STANDARD_SERVICE_FEE_LABEL,
} from '@/lib/format';
import { getInspectionWindow } from '@/lib/inspection';
import {
  Handshake,
  Plus,
  CaretRight,
  Clock,
  Tag,
  ArrowRight,
  ShieldCheck,
  Gear,
} from '@phosphor-icons/react';

type FilterTab = 'all' | 'active' | 'disputed' | 'completed';

export const Dashboard: React.FC = () => {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<FilterTab>('all');
  const [listings, setListings] = useState<SafuListing[]>(() => listListingsFromStore());

  const { data: deals = [], isLoading } = useDeals(filter);

  useEffect(() => {
    return subscribeSafuStore(() => {
      setListings(listListingsFromStore());
    });
  }, []);

  const role = profile?.role;
  const isStaff = role === 'staff' || role === 'admin';
  const isSeller = role === 'seller';

  return (
    <div className="space-y-8">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight text-ink font-sans">
              SAFU Laptop Escrow
            </h1>
            <Badge variant="success" size="sm">
              {STANDARD_SERVICE_FEE_LABEL} Fee
            </Badge>
          </div>
          <p className="text-sm text-ink-muted">
            Verified Manila → Mindanao hardware escrow with 24h unboxing &amp; 7-day warranty SLAs.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isStaff && (
            <Button
              variant="secondary"
              leftIcon={<Gear size={16} />}
              onClick={() => navigate('/staff')}
            >
              Staff Console
            </Button>
          )}
          {isSeller && (
            <Button
              variant="secondary"
              leftIcon={<Tag size={16} />}
              onClick={() => navigate('/listings/new')}
            >
              + Sell Device
            </Button>
          )}
          <Button
            variant="primary"
            leftIcon={<Plus size={16} weight="bold" />}
            onClick={() => navigate('/deals/new')}
          >
            New Deal
          </Button>
        </div>
      </div>

      {/* Role Context Strip */}
      <div className="p-3 bg-lime/50 border border-ink/15 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-ink">
        <div className="flex items-center gap-2">
          <ShieldCheck size={18} weight="duotone" className="shrink-0" />
          <span>
            Signed in as <strong>{profile?.display_name || user?.email || 'Buyer Alex'}</strong> —
            switch personas anytime using the dropdown in the top bar to walk through the full 8-stage &amp; Four-Eyes flow.
          </span>
        </div>
        <span className="font-mono font-bold uppercase text-[11px] shrink-0">
          {role || 'buyer'}
        </span>
      </div>

      {/* Deals Section */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-ink">Escrow Deals</h2>

          {/* Working Filter Tabs */}
          <div
            role="tablist"
            aria-label="Filter escrow deals"
            className="flex gap-1.5 overflow-x-auto pb-0.5"
          >
            {(['all', 'active', 'disputed', 'completed'] as const).map((tab) => (
              <button
                key={tab}
                role="tab"
                type="button"
                aria-selected={filter === tab}
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md capitalize transition-colors whitespace-nowrap focus-ring ${
                  filter === tab
                    ? 'bg-ink text-cream'
                    : 'bg-white border border-border text-ink-muted hover:text-ink hover:bg-hover'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-3">
            <Skeleton.Card />
            <Skeleton.Card />
          </div>
        ) : deals.length === 0 ? (
          <Card padding="lg">
            <EmptyState
              icon={<Handshake size={48} />}
              title={`No ${filter === 'all' ? '' : filter + ' '}deals found`}
              description={
                filter === 'disputed'
                  ? 'No deals are currently under dispute.'
                  : filter === 'completed'
                    ? 'Completed, refunded, and cancelled deals will appear here.'
                    : 'Create your first SAFU escrow transaction to buy or sell hardware safely.'
              }
              action={
                <Button variant="primary" onClick={() => navigate('/deals/new')}>
                  Start SAFU Deal
                </Button>
              }
            />
          </Card>
        ) : (
          <div className="space-y-3">
            {deals.map((deal) => {
              const meta = STATUS_META[deal.status];
              const { price, fee, buyerDeposit } = getDealAmounts(deal);
              const win = getInspectionWindow(deal);
              const dealRoleLabel = isStaff
                ? 'STAFF'
                : user?.id === deal.seller_id
                  ? 'SELLER'
                  : 'BUYER';
              const counterpartyName =
                dealRoleLabel === 'SELLER'
                  ? deal.buyer?.display_name || 'Buyer Alex'
                  : deal.seller?.display_name || 'Seller Maria';

              return (
                <Link
                  key={deal.id}
                  to={`/deals/${deal.id}`}
                  className="block focus-ring rounded-md"
                >
                  <Card
                    padding="md"
                    className="hover:border-ink transition-colors cursor-pointer bg-white"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-mono font-bold text-ink-muted">
                            {dealRoleLabel}
                          </span>
                          <span className="text-xs text-ink-light">•</span>
                          <span className="text-xs text-ink-muted truncate">
                            {counterpartyName}
                          </span>
                          <Badge variant={meta.badgeVariant} size="sm" dot>
                            {meta.label}
                          </Badge>
                          {deal.status === 'DELIVERED' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-cream border border-border text-ink">
                              <Clock size={12} />
                              {win.isWarrantyExpired ? 'Warranty ended' : win.warrantyCountdown}
                            </span>
                          )}
                        </div>
                        <h3 className="font-semibold text-base text-ink line-clamp-1">
                          {deal.title}
                        </h3>
                        <p className="text-xs text-ink-muted font-mono">
                          2.5% Fee: {formatMoney(fee, deal.price_currency)} · Total Deposit:{' '}
                          {formatMoney(buyerDeposit, deal.price_currency)}
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-4 border-t sm:border-t-0 pt-2 sm:pt-0 border-border shrink-0">
                        <div className="text-left sm:text-right">
                          <p className="text-[11px] text-ink-muted">Item Price</p>
                          <p className="font-mono font-bold text-base text-ink font-tabular">
                            {formatMoney(price, deal.price_currency)}
                          </p>
                        </div>
                        <CaretRight size={20} className="text-ink-muted" />
                      </div>
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Verified Device Listings Section */}
      <section className="space-y-4 border-t border-border pt-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-ink">Verified Device Listings</h2>
            <p className="text-xs text-ink-muted">
              Listings with serial numbers and mandatory defect disclosures.
            </p>
          </div>
          <Link to="/listings/new">
            <Button size="sm" variant="secondary" leftIcon={<Tag size={14} />}>
              + List a Device
            </Button>
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {listings.map((listing) => (
            <Card
              key={listing.id}
              padding="md"
              className="bg-white flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={listing.status === 'active' ? 'success' : 'info'} size="sm" dot>
                    {listing.status === 'active' ? 'Verified' : listing.status.toUpperCase()}
                  </Badge>
                  <span className="text-[11px] font-mono text-ink-muted capitalize">
                    {listing.condition.replace('_', ' ')}
                  </span>
                </div>
                <h3 className="font-bold text-sm text-ink line-clamp-1">
                  {listing.device_name}
                </h3>
                <p className="text-[11px] font-mono text-ink-muted">
                  S/N: {listing.serial_number}
                </p>
                <p className="text-xs text-ink-muted line-clamp-2">{listing.disclosure}</p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
                <span className="font-mono font-bold text-sm text-ink font-tabular">
                  {formatMoney(listing.price_amount, listing.price_currency)}
                </span>
                <Link to={`/deals/new?listingId=${encodeURIComponent(listing.id)}`}>
                  <Button size="sm" variant="primary" rightIcon={<ArrowRight size={14} />}>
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

export default Dashboard;
