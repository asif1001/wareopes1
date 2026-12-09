"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { deleteStaffMasterEntry, saveStaffMasterEntries } from "@/app/dashboard/staff-status/actions";
import { canDeleteStaffStatusEntry, canEditStaffStatusEntry } from "@/lib/staff-status/ownership";
import {
  WEEK_OFF_DAYS,
  workingDaysPerWeek,
  type StaffMasterRecord,
} from "@/lib/staff-status/staff-master";

type Draft = {
  key: string;
  id?: string;
  empNo: string;
  empName: string;
  weekOff1: string;
  weekOff2: string;
  createdBy?: string;
};

const cellInput =
  "h-9 rounded-none border-0 bg-transparent px-2 shadow-none focus-visible:ring-1 focus-visible:ring-sky-500 md:text-sm";

function blankDraft(): Draft {
  return {
    key: `new-${Math.random().toString(36).slice(2, 10)}`,
    empNo: "",
    empName: "",
    weekOff1: "",
    weekOff2: "",
  };
}

function fromSaved(r: StaffMasterRecord): Draft {
  return {
    key: r.id,
    id: r.id,
    empNo: r.empNo,
    empName: r.empName,
    weekOff1: r.weekOff1,
    weekOff2: r.weekOff2,
    createdBy: r.createdBy,
  };
}

type Props = {
  records: StaffMasterRecord[];
  currentUserId: string;
  isAdmin: boolean;
  canAdd: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onChanged: () => void;
};

export function StaffMasterSection({
  records,
  currentUserId,
  isAdmin,
  canAdd,
  canEdit,
  canDelete,
  onChanged,
}: Props) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<Draft[]>(() =>
    records.length ? [blankDraft(), ...records.map(fromSaved)] : [blankDraft(), blankDraft(), blankDraft()],
  );

  const recordSig = records.map((r) => `${r.id}:${r.updatedAt}`).join("|");
  useEffect(() => {
    setRows(records.length ? [blankDraft(), ...records.map(fromSaved)] : [blankDraft(), blankDraft(), blankDraft()]);
    // Sync when server list changes after save/delete.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordSig]);

  const actor = {
    userId: currentUserId,
    isAdmin,
    canEditModule: canEdit,
    canDeleteModule: canDelete,
  };

  const filteredKeys = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return null;
    return new Set(
      rows.filter((r) => r.empNo.toLowerCase().includes(q) || r.empName.toLowerCase().includes(q)).map((r) => r.key),
    );
  }, [rows, search]);

  const updateRow = (key: string, patch: Partial<Draft>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const filled = useMemo(
    () =>
      rows.filter(
        (r) => r.empNo.trim() || r.empName.trim() || r.weekOff1.trim() || r.weekOff2.trim() || r.id,
      ),
    [rows],
  );

  const onSave = () => {
    const mutable = filled.filter(
      (r) => (!r.id && canAdd) || (r.id && canEditStaffStatusEntry(actor, r.createdBy)),
    );
    const payload = mutable
      .filter((r) => r.empNo.trim() || r.empName.trim() || r.weekOff1)
      .map((r) => ({
        id: r.id,
        empNo: r.empNo,
        empName: r.empName,
        weekOff1: r.weekOff1,
        weekOff2: r.weekOff2 || "",
      }));
    if (!payload.length) {
      toast({ title: "Nothing to save", description: "Enter at least one staff row.", variant: "destructive" });
      return;
    }
    for (const row of payload) {
      if (!row.empNo.trim() || !row.empName.trim() || !row.weekOff1) {
        toast({
          title: "Missing fields",
          description: "Each filled row needs Emp No, Emp Name, and Week Off 1. Week Off 2 is optional (blank = 6-day week).",
          variant: "destructive",
        });
        return;
      }
    }
    startTransition(async () => {
      const result = await saveStaffMasterEntries(payload);
      if (!result.success) {
        toast({ title: "Save failed", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: "Saved", description: `${result.saved} staff master row(s) saved.` });
      onChanged();
    });
  };

  const onDelete = (row: Draft) => {
    if (!row.id) {
      setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.key !== row.key)));
      return;
    }
    if (!canDeleteStaffStatusEntry(actor, row.createdBy)) {
      toast({ title: "Not allowed", description: "You can only delete rows you created.", variant: "destructive" });
      return;
    }
    if (!window.confirm(`Delete ${row.empName || row.empNo} from staff master?`)) return;
    startTransition(async () => {
      const result = await deleteStaffMasterEntry(row.id!);
      if (!result.success) {
        toast({ title: "Delete failed", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: "Deleted" });
      onChanged();
    });
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Staff master</div>
          <h2 className="text-xl font-semibold">Employee week-off register</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Upload Emp No, Name, Week Off 1 and optional Week Off 2. Leave Week Off 2 blank for 6-day workers. This list
            powers Emp No / Name lookup on Daily Status and Vacation forms.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input
            className="h-9 w-[14rem]"
            placeholder="Search emp no or name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {(canAdd || canEdit) && (
            <Button type="button" onClick={onSave} disabled={pending} className="gap-1.5">
              <Save className="h-4 w-4" />
              Save
            </Button>
          )}
          {canAdd && (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              className="gap-1.5"
              onClick={() => setRows((prev) => [blankDraft(), ...prev])}
            >
              <Plus className="h-4 w-4" />
              Add row
            </Button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-md border border-slate-300 bg-white shadow-sm">
        <table className="w-full min-w-[820px] border-collapse text-sm">
          <thead>
            <tr className="bg-slate-100 text-left">
              <th className="border border-slate-300 px-2 py-2 font-semibold">Emp No / CPR No</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold">Emp Name</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold">Week Off 1</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold">Week Off 2</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold">Schedule</th>
              <th className="border border-slate-300 px-2 py-2 font-semibold w-12" />
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((r) => !filteredKeys || filteredKeys.has(r.key))
              .map((row) => {
                const editable = row.id ? canEditStaffStatusEntry(actor, row.createdBy) : canAdd;
                const deletable = row.id ? canDeleteStaffStatusEntry(actor, row.createdBy) : true;
                const schedule =
                  row.weekOff1
                    ? `${workingDaysPerWeek({ weekOff1: row.weekOff1, weekOff2: row.weekOff2 })}-day`
                    : "-";
                return (
                  <tr key={row.key} className="odd:bg-white even:bg-slate-50/60">
                    <td className="border border-slate-300 p-0 align-middle">
                      <Input
                        value={row.empNo}
                        disabled={!editable || pending}
                        className={cellInput}
                        placeholder="Emp / CPR No"
                        onChange={(e) => updateRow(row.key, { empNo: e.target.value })}
                      />
                    </td>
                    <td className="border border-slate-300 p-0 align-middle">
                      <Input
                        value={row.empName}
                        disabled={!editable || pending}
                        className={cellInput}
                        placeholder="Employee name"
                        onChange={(e) => updateRow(row.key, { empName: e.target.value })}
                      />
                    </td>
                    <td className="border border-slate-300 p-0 align-middle">
                      <Select
                        value={row.weekOff1 || undefined}
                        disabled={!editable || pending}
                        onValueChange={(v) => updateRow(row.key, { weekOff1: v })}
                      >
                        <SelectTrigger className="h-9 rounded-none border-0 bg-transparent shadow-none focus:ring-1 focus:ring-sky-500">
                          <SelectValue placeholder="Week Off 1" />
                        </SelectTrigger>
                        <SelectContent>
                          {WEEK_OFF_DAYS.map((d) => (
                            <SelectItem key={d} value={d}>
                              {d}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="border border-slate-300 p-0 align-middle">
                      <Select
                        value={row.weekOff2 || "__none__"}
                        disabled={!editable || pending}
                        onValueChange={(v) => updateRow(row.key, { weekOff2: v === "__none__" ? "" : v })}
                      >
                        <SelectTrigger className="h-9 rounded-none border-0 bg-transparent shadow-none focus:ring-1 focus:ring-sky-500">
                          <SelectValue placeholder="Optional" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">None (6-day week)</SelectItem>
                          {WEEK_OFF_DAYS.map((d) => (
                            <SelectItem key={d} value={d}>
                              {d}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-muted-foreground tabular-nums">{schedule}</td>
                    <td className="border border-slate-300 p-1 text-center">
                      {deletable && (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          disabled={pending}
                          onClick={() => onDelete(row)}
                          aria-label="Remove row"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
      {pending && <p className="text-sm text-muted-foreground">Saving…</p>}
      <p className="text-xs text-muted-foreground">{records.length} staff in master list.</p>
    </section>
  );
}
