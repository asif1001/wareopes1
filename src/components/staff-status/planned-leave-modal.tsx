"use client";

import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { savePlannedLeave } from "@/app/dashboard/staff-status/actions";
import { addDaysIso, calendarDaysInclusive, type PlannedLeaveRecord } from "@/lib/staff-status/planned-leave";
import { STAFF_STATUS_WAREHOUSES } from "@/lib/staff-status/types";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing?: PlannedLeaveRecord | null;
  mode?: "edit" | "extend" | "early-return" | "view";
  onSaved: () => void;
};

export function PlannedLeaveModal({ open, onOpenChange, editing, mode = "edit", onSaved }: Props) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [empNo, setEmpNo] = useState("");
  const [empName, setEmpName] = useState("");
  const [source, setSource] = useState("");
  const [warehouse, setWarehouse] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [actualReturnDate, setActualReturnDate] = useState("");
  const [remarks, setRemarks] = useState("");
  const readOnly = mode === "view";

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setEmpNo(editing.empNo);
      setEmpName(editing.empName);
      setSource(editing.source || "");
      setWarehouse(editing.warehouse);
      setStartDate(editing.startDate);
      setEndDate(editing.endDate);
      setActualReturnDate(editing.actualReturnDate || "");
      setRemarks(editing.remarks || "");
    } else {
      setEmpNo("");
      setEmpName("");
      setSource("");
      setWarehouse("");
      setStartDate("");
      setEndDate("");
      setActualReturnDate("");
      setRemarks("");
    }
  }, [open, editing]);

  const totalDays = startDate && endDate && endDate >= startDate ? calendarDaysInclusive(startDate, endDate) : 0;
  const expectedReturn = actualReturnDate || (endDate ? addDaysIso(endDate, 1) : "");

  const title =
    mode === "view"
      ? "View vacation plan"
      : mode === "extend"
        ? "Extend vacation"
        : mode === "early-return"
          ? "Record early return"
          : editing
            ? "Edit vacation plan"
            : "Add vacation plan";

  const onSave = () => {
    if (readOnly) {
      onOpenChange(false);
      return;
    }
    startTransition(async () => {
      const result = await savePlannedLeave({
        id: editing?.id,
        empNo,
        empName,
        source,
        warehouse,
        leaveType: "Annual Leave",
        startDate,
        endDate,
        actualReturnDate: actualReturnDate || null,
        remarks,
      });
      if (!result.success) {
        toast({ title: "Save failed", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: editing ? "Vacation plan updated" : "Vacation plan saved" });
      onOpenChange(false);
      onSaved();
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Update vacation dates or remarks. Changes apply immediately to daily manpower availability.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-1">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium">Emp No / CPR No</label>
              <Input className="mt-1" value={empNo} onChange={(e) => setEmpNo(e.target.value)} disabled={pending || readOnly} />
            </div>
            <div>
              <label className="text-sm font-medium">Emp Name</label>
              <Input className="mt-1" value={empName} onChange={(e) => setEmpName(e.target.value)} disabled={pending || readOnly} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium">Source</label>
              <Input className="mt-1" value={source} onChange={(e) => setSource(e.target.value)} disabled={pending || readOnly} />
            </div>
            <div>
              <label className="text-sm font-medium">W/H</label>
              <Select value={warehouse || undefined} onValueChange={setWarehouse} disabled={pending || readOnly}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Select location" />
                </SelectTrigger>
                <SelectContent>
                  {STAFF_STATUS_WAREHOUSES.map((wh) => (
                    <SelectItem key={wh} value={wh}>
                      {wh}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium">Vacation Start Date</label>
              <Input
                className="mt-1"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                disabled={pending || readOnly || mode === "extend" || mode === "early-return"}
              />
            </div>
            <div>
              <label className="text-sm font-medium">Vacation End Date</label>
              <Input
                className="mt-1"
                type="date"
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => setEndDate(e.target.value)}
                disabled={pending || readOnly || mode === "early-return"}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-md border bg-muted/40 px-3 py-2">
              <div className="text-xs text-muted-foreground">Total Calendar Days</div>
              <div className="font-semibold tabular-nums">{totalDays || "-"}</div>
            </div>
            <div className="rounded-md border bg-muted/40 px-3 py-2">
              <div className="text-xs text-muted-foreground">Expected Return Date</div>
              <div className="font-semibold tabular-nums">{expectedReturn || "-"}</div>
            </div>
          </div>
          {(editing || mode === "early-return") && (
            <div>
              <label className="text-sm font-medium">Early return date (optional)</label>
              <Input
                className="mt-1"
                type="date"
                value={actualReturnDate}
                min={startDate || undefined}
                onChange={(e) => setActualReturnDate(e.target.value)}
                disabled={pending || readOnly}
              />
            </div>
          )}
          <div>
            <label className="text-sm font-medium">Remarks</label>
            <Input
              className="mt-1"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              disabled={pending || readOnly}
              placeholder="Optional"
            />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            {readOnly ? "Close" : "Cancel"}
          </Button>
          {!readOnly && (
            <Button
              type="button"
              onClick={onSave}
              disabled={pending || !empNo || !empName || !source.trim() || !warehouse || !startDate || !endDate}
            >
              {pending ? "Saving…" : "Save"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
