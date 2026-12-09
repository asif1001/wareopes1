"use client";

import { useMemo, useState, useTransition } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { savePlannedLeave } from "@/app/dashboard/staff-status/actions";
import { EmpLookupInput } from "@/components/staff-status/emp-lookup-input";
import { addDaysIso, calendarDaysInclusive } from "@/lib/staff-status/planned-leave";
import type { StaffMasterRecord } from "@/lib/staff-status/staff-master";
import { STAFF_STATUS_WAREHOUSES } from "@/lib/staff-status/types";

type DraftLeave = {
  key: string;
  empNo: string;
  empName: string;
  source: string;
  warehouse: string;
  startDate: string;
  endDate: string;
  remarks: string;
};

const cellInput =
  "h-9 rounded-none border-0 bg-transparent px-2 shadow-none focus-visible:ring-1 focus-visible:ring-sky-500 md:text-sm";

function blankLeave(): DraftLeave {
  return {
    key: `new-${Math.random().toString(36).slice(2, 10)}`,
    empNo: "",
    empName: "",
    source: "",
    warehouse: "",
    startDate: "",
    endDate: "",
    remarks: "",
  };
}

type Props = {
  canAdd: boolean;
  staffMaster: StaffMasterRecord[];
  onSaved: () => void;
};

export function PlannedLeaveEntryTable({ canAdd, staffMaster, onSaved }: Props) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [rows, setRows] = useState<DraftLeave[]>(() => [blankLeave(), blankLeave(), blankLeave()]);

  const updateRow = (key: string, patch: Partial<DraftLeave>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const filled = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.empNo.trim() ||
          r.empName.trim() ||
          r.source.trim() ||
          r.warehouse.trim() ||
          r.startDate ||
          r.endDate ||
          r.remarks.trim(),
      ),
    [rows],
  );

  const onSave = () => {
    if (!canAdd) {
      toast({ title: "Not allowed", description: "You do not have permission to add vacation plans.", variant: "destructive" });
      return;
    }
    if (!filled.length) {
      toast({ title: "Nothing to save", description: "Enter at least one vacation row.", variant: "destructive" });
      return;
    }
    for (const row of filled) {
      if (!row.empNo.trim() || !row.empName.trim() || !row.source.trim() || !row.warehouse.trim() || !row.startDate || !row.endDate) {
        toast({
          title: "Missing fields",
          description: "Each filled row needs Emp No, Emp Name, Source, W/H, Start and End dates.",
          variant: "destructive",
        });
        return;
      }
      if (row.endDate < row.startDate) {
        toast({ title: "Invalid dates", description: "End date cannot be before start date.", variant: "destructive" });
        return;
      }
    }

    startTransition(async () => {
      let saved = 0;
      for (const row of filled) {
        const result = await savePlannedLeave({
          empNo: row.empNo,
          empName: row.empName,
          source: row.source,
          warehouse: row.warehouse,
          leaveType: "Annual Leave",
          startDate: row.startDate,
          endDate: row.endDate,
          remarks: row.remarks,
        });
        if (!result.success) {
          toast({ title: "Save failed", description: result.error, variant: "destructive" });
          if (saved) onSaved();
          return;
        }
        saved += 1;
      }
      toast({ title: "Saved", description: `${saved} vacation plan(s) saved.` });
      setRows([blankLeave(), blankLeave(), blankLeave()]);
      onSaved();
    });
  };

  if (!canAdd) return null;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Form</div>
          <h2 className="text-xl font-semibold">Add vacation plans</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Enter vacation rows the same way as daily absences. Total days and expected return are calculated
            automatically.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={onSave} disabled={pending} className="gap-1.5">
            <Save className="h-4 w-4" />
            Save
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            className="gap-1.5"
            onClick={() => setRows((prev) => [...prev, blankLeave()])}
          >
            <Plus className="h-4 w-4" />
            Add row
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-md border border-slate-300 bg-white shadow-sm">
        <table className="w-full min-w-[1100px] border-collapse text-sm">
          <thead>
            <tr className="bg-slate-100 text-left">
              <th className="border border-slate-300 px-2 py-2 font-semibold">Emp No / CPR No</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold">Emp Name</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold">Source</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold">W/H</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold">Start</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold">End</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold">Days</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold">Return</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold">Remarks</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold w-12" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const days =
                row.startDate && row.endDate && row.endDate >= row.startDate
                  ? calendarDaysInclusive(row.startDate, row.endDate)
                  : "";
              const ret = row.endDate ? addDaysIso(row.endDate, 1) : "";
              return (
                <tr key={row.key} className="odd:bg-white even:bg-slate-50/60">
                  <td className="border border-slate-300 p-0 align-middle">
                    <EmpLookupInput
                      mode="empNo"
                      value={row.empNo}
                      staffMaster={staffMaster}
                      disabled={pending}
                      className={cellInput}
                      placeholder="Emp / CPR No"
                      onChange={(v) => updateRow(row.key, { empNo: v })}
                      onPick={(p) => updateRow(row.key, { empNo: p.empNo, empName: p.empName })}
                    />
                  </td>
                  <td className="border border-slate-300 p-0 align-middle">
                    <EmpLookupInput
                      mode="empName"
                      value={row.empName}
                      staffMaster={staffMaster}
                      disabled={pending}
                      className={cellInput}
                      placeholder="Employee name"
                      onChange={(v) => updateRow(row.key, { empName: v })}
                      onPick={(p) => updateRow(row.key, { empNo: p.empNo, empName: p.empName })}
                    />
                  </td>
                  <td className="border border-slate-300 p-0 align-middle">
                    <Input
                      value={row.source}
                      disabled={pending}
                      className={cellInput}
                      placeholder="Source"
                      onChange={(e) => updateRow(row.key, { source: e.target.value })}
                    />
                  </td>
                  <td className="border border-slate-300 p-0 align-middle">
                    <Select
                      value={row.warehouse || undefined}
                      disabled={pending}
                      onValueChange={(v) => updateRow(row.key, { warehouse: v })}
                    >
                      <SelectTrigger className="h-9 rounded-none border-0 bg-transparent shadow-none focus:ring-1 focus:ring-sky-500">
                        <SelectValue placeholder="W/H" />
                      </SelectTrigger>
                      <SelectContent>
                        {STAFF_STATUS_WAREHOUSES.map((wh) => (
                          <SelectItem key={wh} value={wh}>
                            {wh}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="border border-slate-300 p-0 align-middle">
                    <Input
                      type="date"
                      value={row.startDate}
                      disabled={pending}
                      className={cellInput}
                      onChange={(e) => updateRow(row.key, { startDate: e.target.value })}
                    />
                  </td>
                  <td className="border border-slate-300 p-0 align-middle">
                    <Input
                      type="date"
                      value={row.endDate}
                      min={row.startDate || undefined}
                      disabled={pending}
                      className={cellInput}
                      onChange={(e) => updateRow(row.key, { endDate: e.target.value })}
                    />
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 tabular-nums text-muted-foreground">{days || "-"}</td>
                  <td className="border border-slate-300 px-2 py-1.5 tabular-nums text-muted-foreground">{ret || "-"}</td>
                  <td className="border border-slate-300 p-0 align-middle">
                    <Input
                      value={row.remarks}
                      disabled={pending}
                      className={cellInput}
                      placeholder="Remark (optional)"
                      onChange={(e) => updateRow(row.key, { remarks: e.target.value })}
                    />
                  </td>
                  <td className="border border-slate-300 p-1 text-center">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      disabled={pending || rows.length <= 1}
                      onClick={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
                      aria-label="Remove row"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {pending && <p className="text-sm text-muted-foreground">Saving…</p>}
    </section>
  );
}
