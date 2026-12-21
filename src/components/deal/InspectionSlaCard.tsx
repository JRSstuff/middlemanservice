import React, { useState } from 'react';
import { Card, Badge, Button, showToast } from '@/components/ui';
import { useInspection } from '@/hooks/useInspection';
import { formatDate } from '@/lib/format';
import {
  Clock,
  CheckCircle,
  Cpu,
  HardDrives,
  BatteryCharging,
  ShieldCheck,
  FilmStrip,
} from '@phosphor-icons/react';

interface InspectionSlaCardProps {
  deal: {
    id: string;
    status: string;
    delivered_at: string | null;
    received_at?: string | null;
    unbox_by_at?: string | null;
    warranty_ends_at?: string | null;
    hardware_warranty_eligible?: boolean;
  };
  userId?: string;
  isBuyer: boolean;
  onOpenUnboxingUpload?: () => void;
  onSimulateAutoRelease?: () => void;
  isSimulating?: boolean;
}

const TOOL_ICON: Record<string, React.ReactNode> = {
  furmark: <Cpu size={16} className="text-ink shrink-0" />,
  crystaldiskinfo: <HardDrives size={16} className="text-ink shrink-0" />,
  battery_report: <BatteryCharging size={16} className="text-ink shrink-0" />,
};

export const InspectionSlaCard: React.FC<InspectionSlaCardProps> = ({
  deal,
  userId,
  isBuyer,
  onOpenUnboxingUpload,
  onSimulateAutoRelease,
  isSimulating = false,
}) => {
  const { windowState, benchmarkTools, claims, submitClaim } = useInspection(deal);

  const [checks, setChecks] = useState({
    physicalMatch: false,
    serialMatch: false,
    displayAndPorts: false,
    furmarkPassed: false,
    crystalDiskPassed: false,
    batteryReportPassed: false,
  });
  const [notes, setNotes] = useState('');

  if (!windowState || !windowState.deliveredAt) return null;

  const toggle = (key: keyof typeof checks) => {
    setChecks((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSaveChecklist = async () => {
    try {
      await submitClaim.mutateAsync({
        submittedBy: userId || '00000000-0000-0000-0000-000000000001',
        checklist: checks,
        notes: notes.trim(),
      });
      setNotes('');
      showToast.success('Hardware Inspection Saved', 'Benchmark results logged to deal record.');
    } catch (err: any) {
      showToast.error('Could not save inspection', err.message);
    }
  };

  return (
    <Card padding="md" className="bg-white border-2 border-green space-y-4">
      <Card.Header>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <ShieldCheck size={20} weight="duotone" className="text-ink" />
            <h3 className="font-bold text-sm text-ink">
              24h Unboxing &amp; 7-Day Hardware Warranty SLA
            </h3>
          </div>
          {windowState.receivedAt ? (
            <Badge variant="success" size="sm" dot>
              Receipt Verified
            </Badge>
          ) : (
            <Badge variant="warning" size="sm" dot>
              Awaiting Confirm Receipt
            </Badge>
          )}
        </div>
      </Card.Header>

      <Card.Body className="space-y-4 text-xs">
        {/* Two SLA Countdown Tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3 bg-cream border border-border rounded-md space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-ink">24h Unboxing Proof</span>
              <span className="inline-flex items-center gap-1 font-mono font-bold text-ink">
                <Clock size={12} /> {windowState.unboxCountdown}
              </span>
            </div>
            <p className="text-[11px] text-ink-muted">
              Deadline: {formatDate(windowState.unboxByAt)}
            </p>
            {isBuyer && onOpenUnboxingUpload && deal.status === 'DELIVERED' && (
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<FilmStrip size={14} />}
                onClick={onOpenUnboxingUpload}
                className="mt-1"
              >
                Upload Unboxing Video
              </Button>
            )}
          </div>

          <div className="p-3 bg-cream border border-border rounded-md space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-ink">7-Day Hardware Warranty</span>
              <span className="inline-flex items-center gap-1 font-mono font-bold text-ink">
                <Clock size={12} /> {windowState.warrantyCountdown}
              </span>
            </div>
            <p className="text-[11px] text-ink-muted">
              Auto-release: {formatDate(windowState.warrantyEndsAt)}
            </p>
            {windowState.receivedAt && (
              <p className="text-[11px] text-ink font-medium">
                Confirmed at: {formatDate(windowState.receivedAt)}
              </p>
            )}
          </div>
        </div>

        {/* Benchmark Tools Guide */}
        <div className="space-y-2">
          <p className="font-bold text-ink uppercase tracking-wide text-[11px]">
            Required Hardware Verification Checks
          </p>
          <div className="grid grid-cols-1 gap-2">
            {benchmarkTools.map((tool) => (
              <div
                key={tool.id}
                className="p-2.5 bg-cream/60 border border-border rounded flex items-start gap-2.5"
              >
                <div className="mt-0.5">{TOOL_ICON[tool.id]}</div>
                <div className="space-y-0.5 min-w-0">
                  <p className="font-semibold text-ink">
                    {tool.name}{' '}
                    <span className="font-normal text-ink-muted">({tool.category})</span>
                  </p>
                  <p className="text-[11px] text-ink-muted">{tool.passCriteria}</p>
                  <p className="text-[11px] font-mono text-ink/80">{tool.commandOrHint}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Buyer interactive checklist */}
        {isBuyer && deal.status === 'DELIVERED' && (
          <div className="p-3 bg-white border border-border rounded-md space-y-3">
            <p className="font-semibold text-ink">Log Inspection Results</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(
                [
                  ['physicalMatch', 'Exterior matches disclosures'],
                  ['serialMatch', 'Serial number matches listing'],
                  ['displayAndPorts', 'Screen, keyboard & ports OK'],
                  ['furmarkPassed', 'FurMark 10-min test passed'],
                  ['crystalDiskPassed', 'CrystalDiskInfo SMART Good'],
                  ['batteryReportPassed', 'Battery Report matches specs'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 p-2 rounded border border-border bg-cream/40 cursor-pointer hover:bg-hover"
                >
                  <input
                    type="checkbox"
                    checked={checks[key]}
                    onChange={() => toggle(key)}
                    className="accent-green h-4 w-4"
                  />
                  <span className="text-ink">{label}</span>
                </label>
              ))}
            </div>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional benchmark notes (e.g., FurMark max 84°C, SSD health 98%, Battery 94%)..."
              className="w-full rounded-md border border-border bg-white p-2 text-xs text-ink placeholder:text-ink-light focus:border-green focus-ring outline-none"
            />
            <div className="flex flex-wrap gap-2 justify-between items-center">
              <Button
                size="sm"
                variant="secondary"
                onClick={handleSaveChecklist}
                isLoading={submitClaim.isPending}
              >
                Save Inspection Log
              </Button>
              {onSimulateAutoRelease && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={onSimulateAutoRelease}
                  isLoading={isSimulating}
                >
                  Demo: Simulate 7-Day Auto-Release
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Saved inspection logs */}
        {claims.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-border">
            <p className="font-semibold text-ink">Recorded Inspection Logs ({claims.length})</p>
            {claims.map((claim) => {
              const passedCount = Object.values(claim.checklist).filter(Boolean).length;
              return (
                <div
                  key={claim.id}
                  className="p-2 bg-lime/40 border border-ink/15 rounded flex items-start justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <p className="font-medium text-ink flex items-center gap-1">
                      <CheckCircle size={14} weight="fill" /> {passedCount}/6 checks passed
                    </p>
                    {claim.notes && <p className="text-[11px] text-ink-muted">{claim.notes}</p>}
                  </div>
                  <span className="text-[10px] font-mono text-ink-muted shrink-0">
                    {formatDate(claim.createdAt)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Card.Body>
    </Card>
  );
};

export default InspectionSlaCard;
