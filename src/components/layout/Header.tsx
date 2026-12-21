import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth, type DemoPersona } from '@/hooks/useAuth';
import { SEED_USER_IDS } from '@/lib/safu-store';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { Button, Badge, showToast } from '@/components/ui';
import {
  ShieldCheck,
  Bell,
  SignOut,
  Gear,
  Plus,
  Tag,
} from '@phosphor-icons/react';

function resolveActivePersonaKey(userId?: string, role?: string): DemoPersona {
  if (userId === SEED_USER_IDS.staffB) return 'staffB';
  if (userId === SEED_USER_IDS.staffA || role === 'staff' || role === 'admin') return 'staffA';
  if (userId === SEED_USER_IDS.seller || role === 'seller') return 'seller';
  return 'buyer';
}

export const Header: React.FC = () => {
  const { user, profile, signOut, signInAsDemo } = useAuth();
  const { isOnline, pendingQueueCount } = useOnlineStatus();
  const navigate = useNavigate();

  const role = profile?.role;
  const isStaff = role === 'staff' || role === 'admin';
  const isSeller = role === 'seller';
  const activePersona = resolveActivePersonaKey(user?.id, role);

  const handlePersonaChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const next = e.target.value as DemoPersona;
    const demo = signInAsDemo(next);
    showToast.success(`Switched to ${demo.profile.display_name}`, `Active role: ${demo.profile.role.toUpperCase()}`);
  };

  return (
    <header className="sticky top-0 z-30 bg-cream/95 border-b border-border safe-top">
      <div className="max-w-6xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
        {/* Brand */}
        <Link to="/" className="flex items-center gap-2 focus-ring rounded-md p-1 shrink-0">
          <span className="p-1.5 bg-green rounded text-ink flex items-center justify-center border border-ink/10">
            <ShieldCheck size={20} weight="duotone" />
          </span>
          <span className="font-bold text-base sm:text-lg tracking-tight text-ink font-sans">
            SAFU
          </span>
        </Link>

        {/* Network status (hidden on very small screens if online) */}
        <div className="hidden lg:flex items-center gap-2 shrink-0">
          {!isOnline ? (
            <Badge variant="danger" size="sm" dot>
              Offline
            </Badge>
          ) : pendingQueueCount > 0 ? (
            <Badge variant="warning" size="sm" dot>
              Syncing ({pendingQueueCount})
            </Badge>
          ) : null}
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          {/* Quick + Sell link for Sellers */}
          {isSeller && (
            <Link to="/listings/new" className="hidden sm:inline-flex focus-ring rounded-md">
              <Button size="sm" variant="secondary" leftIcon={<Tag size={14} />}>
                + Sell
              </Button>
            </Link>
          )}

          {/* Quick + New Deal link on desktop */}
          {user && !isStaff && (
            <Link to="/deals/new" className="hidden md:inline-flex focus-ring rounded-md">
              <Button size="sm" variant="primary" leftIcon={<Plus size={14} weight="bold" />}>
                New Deal
              </Button>
            </Link>
          )}

          {/* Staff Console — COMPLETELY HIDDEN for non-staff roles (DEF-01) */}
          {isStaff && (
            <Link
              to="/staff"
              aria-label="Staff Console"
              className="focus-ring rounded-md shrink-0"
            >
              <Button size="sm" variant="secondary" className="px-2 sm:px-3 h-9 text-xs">
                <Gear size={18} weight="duotone" className="sm:mr-1.5" />
                <span className="hidden sm:inline">Staff Console</span>
              </Button>
            </Link>
          )}

          {/* Compact 1-click Demo Persona Switcher (DEF-05) */}
          <div className="shrink-0">
            <label htmlFor="demo-persona-switcher" className="sr-only">
              Switch demo persona
            </label>
            <select
              id="demo-persona-switcher"
              aria-label="Switch demo persona"
              value={activePersona}
              onChange={handlePersonaChange}
              className="h-9 max-w-[128px] sm:max-w-[170px] rounded-md border border-border bg-white px-2 text-xs font-semibold text-ink focus:border-green focus-ring truncate cursor-pointer"
            >
              <option value="buyer">Buyer Alex</option>
              <option value="seller">Seller Maria</option>
              <option value="staffA">Staff Officer A</option>
              <option value="staffB">Staff Officer B</option>
            </select>
          </div>

          {user ? (
            <>
              <Link
                to="/notifications"
                aria-label="Notifications"
                className="hidden sm:inline-flex focus-ring rounded-md shrink-0"
              >
                <Button size="sm" variant="ghost" className="p-2 h-9 w-9">
                  <Bell size={18} />
                </Button>
              </Link>

              <div className="flex items-center gap-1 sm:gap-1.5 pl-1.5 border-l border-border shrink-0">
                <Link
                  to="/profile"
                  aria-label="Profile"
                  className="flex items-center gap-1.5 focus-ring rounded-md p-0.5"
                >
                  <div className="w-7 h-7 rounded-full bg-green text-ink flex items-center justify-center font-bold text-xs border border-ink/15">
                    {profile?.display_name?.charAt(0).toUpperCase() || 'U'}
                  </div>
                  <span className="text-xs font-medium text-ink hidden xl:inline-block max-w-[120px] truncate">
                    {profile?.display_name || user.email?.split('@')[0]}
                  </span>
                </Link>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => signOut()}
                  className="p-1.5 h-8 w-8 text-ink-muted hover:text-ink hidden sm:inline-flex"
                  aria-label="Sign out"
                >
                  <SignOut size={16} />
                </Button>
              </div>
            </>
          ) : (
            <Button size="sm" variant="primary" onClick={() => navigate('/auth')}>
              Sign In
            </Button>
          )}
        </div>
      </div>
    </header>
  );
};
