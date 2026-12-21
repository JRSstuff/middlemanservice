import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button, Input, Card, showToast } from '@/components/ui';
import { useAuth, type DemoPersona } from '@/hooks/useAuth';
import {
  ShieldCheck,
  EnvelopeSimple,
  Lock,
  UserCircle,
  Handshake,
  Scales,
} from '@phosphor-icons/react';

const passwordSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(4, 'Password must be at least 4 characters'),
});

const signUpSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(4, 'Password must be at least 4 characters'),
  displayName: z.string().min(2, 'Name must be at least 2 characters'),
  role: z.enum(['buyer', 'seller', 'staff']),
});

type PasswordFormValues = z.infer<typeof passwordSchema>;
type SignUpFormValues = z.infer<typeof signUpSchema>;

export const SignInForm: React.FC<{ onSuccess?: () => void }> = ({ onSuccess }) => {
  const [tab, setTab] = useState<'demo' | 'password' | 'signup'>('demo');
  const { signInAsDemo, signInWithPassword, signUp, isLoading } = useAuth();

  const passwordForm = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { email: 'buyer@safu.dev', password: 'password123' },
  });

  const signUpForm = useForm<SignUpFormValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { email: '', password: '', displayName: '', role: 'buyer' },
  });

  const handleDemoSelect = (persona: DemoPersona) => {
    const demo = signInAsDemo(persona);
    showToast.success(`Signed in as ${demo.profile.display_name}`, `Active role: ${demo.profile.role.toUpperCase()}`);
    onSuccess?.();
  };

  const handlePasswordSubmit = async (values: PasswordFormValues) => {
    try {
      await signInWithPassword(values.email, values.password);
      showToast.success('Signed in', `Welcome back, ${values.email}!`);
      onSuccess?.();
    } catch (err: any) {
      showToast.error('Authentication failed', err.message || 'Incorrect credentials.');
    }
  };

  const handleSignUpSubmit = async (values: SignUpFormValues) => {
    try {
      await signUp(values.email, values.password, values.displayName, values.role);
      showToast.success('Account Created', `Welcome to SAFU, ${values.displayName}!`);
      onSuccess?.();
    } catch (err: any) {
      showToast.error('Registration failed', err.message || 'Could not register account.');
    }
  };

  return (
    <Card padding="lg" className="w-full max-w-md mx-auto shadow-md">
      <Card.Header>
        <div className="flex items-center gap-2.5">
          <span className="p-1.5 bg-green rounded text-ink border border-ink/10">
            <ShieldCheck size={22} weight="duotone" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-ink">Access SAFU</h2>
            <p className="text-xs text-ink-muted">Escrow &amp; Hardware Verification (2.5% Fee)</p>
          </div>
        </div>
      </Card.Header>

      <Card.Body className="space-y-4">
        <div className="grid grid-cols-3 gap-1 p-1 bg-cream border border-border rounded-md">
          <button
            type="button"
            onClick={() => setTab('demo')}
            className={`py-1.5 text-xs font-medium rounded-sm transition-colors ${
              tab === 'demo' ? 'bg-white shadow-sm text-ink border border-border font-bold' : 'text-ink-muted hover:text-ink'
            }`}
          >
            1-Click Demo
          </button>
          <button
            type="button"
            onClick={() => setTab('password')}
            className={`py-1.5 text-xs font-medium rounded-sm transition-colors ${
              tab === 'password' ? 'bg-white shadow-sm text-ink border border-border font-bold' : 'text-ink-muted hover:text-ink'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setTab('signup')}
            className={`py-1.5 text-xs font-medium rounded-sm transition-colors ${
              tab === 'signup' ? 'bg-white shadow-sm text-ink border border-border font-bold' : 'text-ink-muted hover:text-ink'
            }`}
          >
            Register
          </button>
        </div>

        {tab === 'demo' && (
          <div className="space-y-2.5">
            <p className="text-xs text-ink-muted">
              Switch instantly between the 4 official SAFU personas to test the full 8-stage and Four-Eyes flow:
            </p>

            <button
              type="button"
              onClick={() => handleDemoSelect('buyer')}
              className="w-full p-3 text-left border border-border rounded-md bg-white hover:bg-hover active:bg-pressed transition-colors flex items-center justify-between focus-ring"
            >
              <div>
                <p className="text-sm font-bold text-ink">Buyer Alex</p>
                <p className="text-xs text-ink-muted font-mono">buyer@safu.dev</p>
                <span className="inline-block mt-1 text-[10px] font-semibold bg-lime text-ink px-1.5 py-0.5 rounded">
                  Deposits QR Ph, unboxes &amp; approves payout
                </span>
              </div>
              <Handshake size={24} className="text-ink-muted shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => handleDemoSelect('seller')}
              className="w-full p-3 text-left border border-border rounded-md bg-white hover:bg-hover active:bg-pressed transition-colors flex items-center justify-between focus-ring"
            >
              <div>
                <p className="text-sm font-bold text-ink">Seller Maria</p>
                <p className="text-xs text-ink-muted font-mono">seller@safu.dev</p>
                <span className="inline-block mt-1 text-[10px] font-semibold bg-cream border border-border text-ink px-1.5 py-0.5 rounded">
                  Lists devices, records proof video &amp; ships
                </span>
              </div>
              <UserCircle size={24} className="text-ink-muted shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => handleDemoSelect('staffA')}
              className="w-full p-3 text-left border border-border rounded-md bg-white hover:bg-hover active:bg-pressed transition-colors flex items-center justify-between focus-ring"
            >
              <div>
                <p className="text-sm font-bold text-ink">Staff Officer A</p>
                <p className="text-xs text-ink-muted font-mono">staff-a@safu.dev</p>
                <span className="inline-block mt-1 text-[10px] font-semibold bg-ink text-cream px-1.5 py-0.5 rounded">
                  Deposit Verifier &amp; Dispute Proposer
                </span>
              </div>
              <ShieldCheck size={24} className="text-ink shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => handleDemoSelect('staffB')}
              className="w-full p-3 text-left border border-border rounded-md bg-white hover:bg-hover active:bg-pressed transition-colors flex items-center justify-between focus-ring"
            >
              <div>
                <p className="text-sm font-bold text-ink">Staff Officer B</p>
                <p className="text-xs text-ink-muted font-mono">staff-b@safu.dev</p>
                <span className="inline-block mt-1 text-[10px] font-semibold bg-green text-ink px-1.5 py-0.5 rounded">
                  Four-Eyes Payout &amp; Dispute Approver
                </span>
              </div>
              <Scales size={24} className="text-ink shrink-0" />
            </button>
          </div>
        )}

        {tab === 'password' && (
          <form onSubmit={passwordForm.handleSubmit(handlePasswordSubmit)} className="space-y-4">
            <Input
              label="Email Address"
              placeholder="e.g. buyer@safu.dev"
              type="email"
              autoComplete="email"
              leftIcon={<EnvelopeSimple size={18} className="text-ink-muted" />}
              error={passwordForm.formState.errors.email?.message}
              {...passwordForm.register('email')}
            />
            <Input
              label="Password"
              placeholder="••••••••"
              type="password"
              autoComplete="current-password"
              leftIcon={<Lock size={18} className="text-ink-muted" />}
              error={passwordForm.formState.errors.password?.message}
              {...passwordForm.register('password')}
            />
            <Button type="submit" variant="primary" fullWidth isLoading={isLoading}>
              Sign In
            </Button>
          </form>
        )}

        {tab === 'signup' && (
          <form onSubmit={signUpForm.handleSubmit(handleSignUpSubmit)} className="space-y-3">
            <Input
              label="Full Name or Store Name"
              placeholder="e.g. Juan dela Cruz"
              leftIcon={<UserCircle size={18} className="text-ink-muted" />}
              error={signUpForm.formState.errors.displayName?.message}
              {...signUpForm.register('displayName')}
            />
            <Input
              label="Email Address"
              placeholder="e.g. juan@email.com"
              type="email"
              autoComplete="email"
              leftIcon={<EnvelopeSimple size={18} className="text-ink-muted" />}
              error={signUpForm.formState.errors.email?.message}
              {...signUpForm.register('email')}
            />
            <Input
              label="Password"
              placeholder="At least 4 characters"
              type="password"
              autoComplete="new-password"
              leftIcon={<Lock size={18} className="text-ink-muted" />}
              error={signUpForm.formState.errors.password?.message}
              {...signUpForm.register('password')}
            />

            <div>
              <label className="text-sm font-medium text-ink select-none block mb-1">
                Account Role
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center gap-2 p-2 border border-border rounded-md bg-white cursor-pointer hover:bg-hover text-xs font-medium">
                  <input type="radio" value="buyer" defaultChecked {...signUpForm.register('role')} />
                  <span>Buyer</span>
                </label>
                <label className="flex items-center gap-2 p-2 border border-border rounded-md bg-white cursor-pointer hover:bg-hover text-xs font-medium">
                  <input type="radio" value="seller" {...signUpForm.register('role')} />
                  <span>Seller</span>
                </label>
              </div>
            </div>

            <Button type="submit" variant="primary" fullWidth isLoading={isLoading} className="mt-2">
              Create SAFU Account
            </Button>
          </form>
        )}
      </Card.Body>

      <Card.Footer className="text-center justify-center">
        <p className="text-xs text-ink-muted">
          SAFU local-first demo mode — switch personas anytime in the header.
        </p>
      </Card.Footer>
    </Card>
  );
};

export default SignInForm;
