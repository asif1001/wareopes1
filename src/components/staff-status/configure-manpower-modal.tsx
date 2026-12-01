"use client";

import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { saveManpowerConfig } from "@/app/dashboard/staff-status/actions";
import { emptyManpowerTotals, type ManpowerTotals } from "@/lib/staff-status/manpower";
import { STAFF_STATUS_WAREHOUSES } from "@/lib/staff-status/types";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTotals: ManpowerTotals;
  initialEffectiveFrom: string;
  onSaved: () => void;
};

export function ConfigureManpowerModal({ open, onOpenChange, initialTotals, initialEffectiveFrom, onSaved }: Props) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [totals, setTotals] = useState<ManpowerTotals>(initialTotals);
  const [effectiveFrom, setEffectiveFrom] = useState(initialEffectiveFrom);

  useEffect(() => {
    if (!open) return;
    setTotals({ ...emptyManpowerTotals(), ...initialTotals });
    setEffectiveFrom(initialEffectiveFrom);
  }, [open, initialTotals, initialEffectiveFrom]);

  const onSave = () => {
    startTransition(async () => {
      const result = await saveManpowerConfig({ effectiveFrom, totals });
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
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Configure manpower</DialogTitle>
          <DialogDescription>
            Set total staff headcount for each warehouse. Historical reports use the configuration effective on the
            selected date.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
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
          <div className="space-y-2">
            {STAFF_STATUS_WAREHOUSES.map((wh) => (
              <div key={wh} className="flex items-center justify-between gap-3">
                <label className="text-sm font-medium" htmlFor={`manpower-${wh}`}>
                  {wh}
                </label>
                <Input
                  id={`manpower-${wh}`}
                  type="number"
                  min={0}
                  step={1}
                  className="w-28"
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
            ))}
          </div>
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
