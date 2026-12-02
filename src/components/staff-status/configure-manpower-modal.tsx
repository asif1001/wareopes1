"use client";

import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { saveManpowerConfig } from "@/app/dashboard/staff-status/actions";
import {
  DEFAULT_SHORTAGE_THRESHOLDS,
  emptyManpowerTotals,
  type ManpowerTotals,
  type ShortageThresholds,
} from "@/lib/staff-status/manpower";
import { STAFF_STATUS_WAREHOUSES } from "@/lib/staff-status/types";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTotals: ManpowerTotals;
  initialEffectiveFrom: string;
  initialThresholds?: Record<string, ShortageThresholds>;
  onSaved: () => void;
};

export function ConfigureManpowerModal({
  open,
  onOpenChange,
  initialTotals,
  initialEffectiveFrom,
  initialThresholds,
  onSaved,
}: Props) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [totals, setTotals] = useState<ManpowerTotals>(initialTotals);
  const [effectiveFrom, setEffectiveFrom] = useState(initialEffectiveFrom);
  const [thresholds, setThresholds] = useState<Record<string, ShortageThresholds>>({});

  useEffect(() => {
    if (!open) return;
    setTotals({ ...emptyManpowerTotals(), ...initialTotals });
    setEffectiveFrom(initialEffectiveFrom);
    const next: Record<string, ShortageThresholds> = {};
    for (const wh of STAFF_STATUS_WAREHOUSES) {
      next[wh] = initialThresholds?.[wh] ?? { ...DEFAULT_SHORTAGE_THRESHOLDS };
    }
    setThresholds(next);
  }, [open, initialTotals, initialEffectiveFrom, initialThresholds]);

  const onSave = () => {
    startTransition(async () => {
      const result = await saveManpowerConfig({ effectiveFrom, totals, thresholds });
      if (!result.success) {
        toast({ title: "Save failed", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: "Manpower saved", description: `Effective from ${effectiveFrom}.` });
      onOpenChange(false);
      onSaved();
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Configure manpower</DialogTitle>
          <DialogDescription>
            Set headcount and shortage thresholds per warehouse. Warning band is below Normal % and at/above Warning %.
            Critical is below Warning %.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-4 overflow-y-auto py-2">
          <div>
            <label className="text-sm font-medium" htmlFor="manpower-effective">
              Effective from
            </label>
            <Input
              id="manpower-effective"
              type="date"
              className="mt-1"
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
              disabled={pending}
            />
          </div>
          {STAFF_STATUS_WAREHOUSES.map((wh) => (
            <div key={wh} className="rounded-md border p-3">
              <div className="mb-2 font-medium">{wh}</div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-xs text-muted-foreground" htmlFor={`manpower-${wh}`}>
                    Total manpower
                  </label>
                  <Input
                    id={`manpower-${wh}`}
                    type="number"
                    min={0}
                    step={1}
                    className="mt-1"
                    value={totals[wh] ?? 0}
                    disabled={pending}
                    onChange={(e) =>
                      setTotals((prev) => ({
                        ...prev,
                        [wh]: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      }))
                    }
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Normal ≥ %</label>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    className="mt-1"
                    value={thresholds[wh]?.normalMin ?? 80}
                    disabled={pending}
                    onChange={(e) =>
                      setThresholds((prev) => ({
                        ...prev,
                        [wh]: {
                          ...(prev[wh] ?? DEFAULT_SHORTAGE_THRESHOLDS),
                          normalMin: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                        },
                      }))
                    }
                  />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Warning ≥ %</label>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    className="mt-1"
                    value={thresholds[wh]?.warningMin ?? 60}
                    disabled={pending}
                    onChange={(e) =>
                      setThresholds((prev) => ({
                        ...prev,
                        [wh]: {
                          ...(prev[wh] ?? DEFAULT_SHORTAGE_THRESHOLDS),
                          warningMin: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                        },
                      }))
                    }
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button type="button" onClick={onSave} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
