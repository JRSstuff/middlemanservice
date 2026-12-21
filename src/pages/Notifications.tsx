import React, { useState } from 'react';
import { Card, Badge, EmptyState, Button } from '@/components/ui';
import { Bell } from '@phosphor-icons/react';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  time: string;
}

export const Notifications: React.FC = () => {
  const [notifications, setNotifications] = useState<NotificationItem[]>([
    {
      id: '1',
      type: 'STATUS_CHANGE',
      title: 'Deposit Verified & Protected',
      body: '₱87,125.00 (₱85,000.00 + 2.5% SAFU fee) verified by Staff Officer A for MacBook Pro M3 Max 16-inch (Manila → Davao City).',
      read: false,
      time: '2h ago',
    },
    {
      id: '2',
      type: 'DELIVERY',
      title: 'Item Delivered — Inspection SLA Started',
      body: 'Seller Maria uploaded LBC Express tracking #LBC-CDO-7845120 for ASUS ROG Zephyrus G14. Upload unboxing video within 24h.',
      read: false,
      time: '6h ago',
    },
    {
      id: '3',
      type: 'STATUS_CHANGE',
      title: 'Deal Created',
      body: 'Lenovo ThinkPad X1 Carbon Gen 11 (Makati → General Santos City) awaiting QR Ph deposit of ₱38,950.00.',
      read: true,
      time: '12h ago',
    },
  ]);

  const markAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex items-center justify-between border-b border-border pb-4 gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Notifications</h1>
          <p className="text-sm text-ink-muted">SAFU escrow milestones, SLA reminders, and payout alerts.</p>
        </div>
        <Button size="sm" variant="secondary" onClick={markAllRead}>
          Mark all as read
        </Button>
      </div>

      {notifications.length === 0 ? (
        <Card padding="lg">
          <EmptyState
            icon={<Bell size={48} />}
            title="All caught up"
            description="You will be notified here whenever your transaction status changes."
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => (
            <Card
              key={n.id}
              padding="md"
              className={n.read ? 'bg-white opacity-80' : 'bg-white border-green border-2'}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-sm text-ink">{n.title}</h3>
                    {!n.read && <Badge variant="success" size="sm">New</Badge>}
                  </div>
                  <p className="text-xs text-ink-muted">{n.body}</p>
                </div>
                <span className="text-[11px] font-mono text-ink-light shrink-0">{n.time}</span>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default Notifications;
