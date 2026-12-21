import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { resetDemoStore } from '@/lib/safu-store';
import { Button, Card, Badge, Dialog, showToast } from '@/components/ui';
import { SignOut, ArrowCounterClockwise } from '@phosphor-icons/react';

export const Profile: React.FC = () => {
  const { user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const [resetOpen, setResetOpen] = useState(false);

  const handleResetDemo = () => {
    resetDemoStore();
    setResetOpen(false);
    showToast.success('Demo Data Reset', 'Seeded Manila → Mindanao laptop deals restored.');
    navigate('/');
  };

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-ink">Account &amp; Settings</h1>

      <Card padding="lg" className="space-y-4 bg-white">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-green text-ink flex items-center justify-center font-bold text-2xl border-2 border-ink shrink-0">
            {profile?.display_name?.charAt(0).toUpperCase() || 'U'}
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-ink truncate">
              {profile?.display_name || user?.email?.split('@')[0] || 'SAFU User'}
            </h2>
            <p className="text-sm text-ink-muted truncate">{user?.email || 'Guest Session'}</p>
            <div className="mt-1">
              <Badge variant="success" size="sm" dot>
                Verified SAFU Member
              </Badge>
            </div>
          </div>
        </div>

        <div className="border-t border-border pt-4 space-y-3">
          <div className="flex justify-between py-2 border-b border-border/50 text-sm">
            <span className="text-ink-muted">Account Role</span>
            <span className="font-mono font-medium capitalize">{profile?.role || 'Buyer'}</span>
          </div>
          <div className="flex justify-between py-2 border-b border-border/50 text-sm">
            <span className="text-ink-muted">Platform Fee</span>
            <span className="font-mono font-medium">2.5% (Locked)</span>
          </div>
          <div className="flex justify-between py-2 border-b border-border/50 text-sm">
            <span className="text-ink-muted">Default Currency</span>
            <span className="font-mono font-medium">PHP (₱)</span>
          </div>
        </div>

        <div className="pt-2 space-y-2">
          <Button
            variant="secondary"
            leftIcon={<ArrowCounterClockwise size={18} />}
            onClick={() => setResetOpen(true)}
            fullWidth
          >
            Reset Demo Data
          </Button>

          {user ? (
            <Button
              variant="danger"
              leftIcon={<SignOut size={18} />}
              onClick={() => signOut()}
              fullWidth
            >
              Sign Out
            </Button>
          ) : (
            <Button variant="primary" fullWidth onClick={() => navigate('/auth')}>
              Sign In
            </Button>
          )}
        </div>
      </Card>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <Dialog.Content className="max-w-md">
          <Dialog.Header>
            <Dialog.Title>Reset SAFU demo data?</Dialog.Title>
          </Dialog.Header>
          <Dialog.Description>
            This clears all created deals, listings, disputes, payments, and video records in local storage and restores the 3 initial Manila → Mindanao laptop deals.
          </Dialog.Description>
          <Dialog.Footer>
            <Dialog.Close asChild>
              <Button variant="secondary">Cancel</Button>
            </Dialog.Close>
            <Button variant="danger" onClick={handleResetDemo}>
              Yes, Reset Demo Data
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog>
    </div>
  );
};

export default Profile;
