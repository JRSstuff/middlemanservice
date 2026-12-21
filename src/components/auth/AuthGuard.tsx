import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { SignInForm } from '@/components/auth/SignInForm';
import { Button, Card, Skeleton, showToast } from '@/components/ui';
import { LockKey, ShieldCheck, ArrowLeft } from '@phosphor-icons/react';

interface AuthGuardProps {
  children: React.ReactNode;
  fallback?: React.ReactNode;
  requireStaff?: boolean;
}

export const AuthGuard: React.FC<AuthGuardProps> = ({
  children,
  fallback,
  requireStaff = false,
}) => {
  const { user, profile, isLoading, signInAsDemo } = useAuth();
  const navigate = useNavigate();

  if (isLoading) {
    return (
      <div className="min-h-[60vh] bg-cream flex items-center justify-center p-4">
        <div className="w-full max-w-md space-y-4">
          <Skeleton.Card />
        </div>
      </div>
    );
  }

  if (!user) {
    return fallback ? (
      <>{fallback}</>
    ) : (
      <div className="min-h-[60vh] bg-cream flex items-center justify-center p-4">
        <SignInForm />
      </div>
    );
  }

  if (requireStaff) {
    const role = profile?.role;
    const isStaff = role === 'staff' || role === 'admin';
    if (!isStaff) {
      const handleSwitch = (persona: 'staffA' | 'staffB') => {
        const demo = signInAsDemo(persona);
        showToast.success(`Switched to ${demo.profile.display_name}`, 'Staff Console unlocked.');
      };

      return (
        <div className="py-12 max-w-lg mx-auto px-2">
          <Card padding="lg" className="space-y-5 border-2 border-ink/20 bg-white text-center">
            <div className="w-14 h-14 mx-auto rounded-full bg-blush border border-ink/20 flex items-center justify-center text-ink">
              <LockKey size={28} weight="duotone" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-ink">Staff Access Only</h1>
              <p className="text-sm text-ink-muted">
                You are currently signed in as{' '}
                <strong className="text-ink">{profile?.display_name || user.email}</strong> (
                <span className="uppercase font-mono text-xs">{role || 'buyer'}</span>). The SAFU
                Staff Verification Console is restricted to authorized escrow officers.
              </p>
            </div>

            <div className="p-3 bg-cream rounded-md border border-border text-left space-y-2">
              <p className="text-xs font-semibold text-ink">Demo Evaluator Quick Switch:</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  leftIcon={<ShieldCheck size={16} />}
                  onClick={() => handleSwitch('staffA')}
                >
                  Staff Officer A
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<ShieldCheck size={16} />}
                  onClick={() => handleSwitch('staffB')}
                >
                  Staff Officer B
                </Button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 justify-center pt-1">
              <Button
                variant="secondary"
                leftIcon={<ArrowLeft size={16} />}
                onClick={() => navigate('/')}
              >
                Return to Dashboard
              </Button>
              <Link to="/auth">
                <Button variant="ghost" fullWidth>
                  Open Sign-In Page
                </Button>
              </Link>
            </div>
          </Card>
        </div>
      );
    }
  }

  return <>{children}</>;
};
