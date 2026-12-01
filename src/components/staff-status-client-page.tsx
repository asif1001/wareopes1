"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { Download, History, Lock, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { deleteStaffStatusEntry, listStaffStatusEntries, saveStaffStatusEntries } from "@/app/dashboard/staff-status/actions";
import { fieldLabel, formatHistoryWhen } from "@/lib/staff-status/audit";
import { canDeleteStaffStatusEntry, canEditStaffStatusEntry } from "@/lib/staff-status/ownership";
import {
  buildDailyAbsenceReport,
  downloadAbsenceReportCsv,
  downloadAbsenceReportExcel,
  downloadAbsenceReportPdf,
  formatReportDate,
} from "@/lib/staff-status/report";
import {
  STAFF_STATUS_REASONS,
  STAFF_STATUS_WAREHOUSES,
  type StaffStatusEntry,
  type StaffStatusInput,
} from "@/lib/staff-status/types";

type DraftRow = StaffStatusInput & {
  key: string;
  createdBy?: string;
  createdByName?: string;
  updatedBy?: string;
  updatedByName?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  history?: StaffStatusEntry["history"];
};

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function blankRow(date: string, warehouse = ""): DraftRow {
  return {
    key: `new-${Math.random().toString(36).slice(2, 10)}`,
    date,
    warehouse,
    empNo: "",
    empName: "",
    source: "",
    reason: "",
    remark: "",
  };
}

function fromSaved(entry: StaffStatusEntry): DraftRow {
  return {
    key: entry.id,
    id: entry.id,
    date: entry.date,
    warehouse: entry.warehouse,
    empNo: entry.empNo,
    empName: entry.empName,
    source: entry.source,
    reason: entry.reason,
    remark: entry.remark,
    createdBy: entry.createdBy,
    createdByName: entry.createdByName,
    updatedBy: entry.updatedBy,
    updatedByName: entry.updatedByName,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    history: entry.history,
  };
}

const cellInput =
  "h-9 rounded-none border-0 bg-transparent px-2 shadow-none focus-visible:ring-1 focus-visible:ring-sky-500 md:text-sm";

type Props = {
  initialDate: string;
  initialEntries: StaffStatusEntry[];
  currentUserId: string;
  isAdmin: boolean;
  canAdd: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canExport: boolean;
};

export function StaffStatusClientPage({
  initialDate,
  initialEntries,
  currentUserId,
  isAdmin,
  canAdd,
  canEdit,
  canDelete,
  canExport,
}: Props) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [date, setDate] = useState(initialDate || todayIso());
  const [entries, setEntries] = useState<StaffStatusEntry[]>(initialEntries);
  const [rows, setRows] = useState<DraftRow[]>(() => {
    if (initialEntries.length) return [...initialEntries.map(fromSaved), blankRow(initialDate || todayIso())];
    return [blankRow(initialDate || todayIso()), blankRow(initialDate || todayIso()), blankRow(initialDate || todayIso())];
  });
  const [loading, setLoading] = useState(false);
  const [warehouseFilter, setWarehouseFilter] = useState<string>("all");
  const [historyEntry, setHistoryEntry] = useState<StaffStatusEntry | null>(null);
  const [exporting, setExporting] = useState(false);

  const actor = useMemo(
    () => ({
      userId: currentUserId,
      isAdmin,
      canEditModule: canEdit,
      canDeleteModule: canDelete,
    }),
    [currentUserId, isAdmin, canEdit, canDelete],
  );

  const applyLoaded = useCallback((nextDate: string, list: StaffStatusEntry[]) => {
    setEntries(list);
        if (list.length) {
          setRows([...list.map(fromSaved), blankRow(nextDate)]);
        } else {
          setRows([blankRow(nextDate), blankRow(nextDate), blankRow(nextDate)]);
        }
  }, []);

  const loadDate = useCallback(
    async (nextDate: string) => {
      setLoading(true);
      try {
        const result = await listStaffStatusEntries(nextDate);
        if (!result.success) {
          toast({ title: "Could not load", description: result.error, variant: "destructive" });
          return;
        }
        applyLoaded(nextDate, result.entries);
      } finally {
        setLoading(false);
      }
    },
    [applyLoaded, toast],
  );

  useEffect(() => {
    if (date === initialDate) return;
    void loadDate(date);
  }, [date, initialDate, loadDate]);

  const report = useMemo(
    () => buildDailyAbsenceReport(date, entries, warehouseFilter === "all" ? undefined : warehouseFilter),
    [date, entries, warehouseFilter],
  );

  const updateRow = (key: string, patch: Partial<DraftRow>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const filledRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.empNo.trim() ||
          r.empName.trim() ||
          r.source.trim() ||
          r.reason.trim() ||
          r.remark.trim() ||
          (r.id && (r.warehouse.trim() || r.date)),
      ),
    [rows],
  );

  const onSave = () => {
    // Only submit new rows or rows this user is allowed to edit — never send locked rows.
    const mutable = filledRows.filter((r) => (!r.id && canAdd) || (r.id && canEditStaffStatusEntry(actor, r.createdBy)));
    const payload = mutable.map(({ key: _k, createdBy: _c, createdByName: _cn, updatedBy: _u, updatedByName: _un, createdAt: _ca, updatedAt: _ua, history: _h, ...rest }) => ({
      ...rest,
      date: rest.date || date,
    }));
    if (!payload.length) {
      toast({ title: "Nothing to save", description: "Enter at least one staff row you can edit.", variant: "destructive" });
      return;
    }
    for (const row of payload) {
      if (!row.warehouse.trim() || !row.empNo.trim() || !row.empName.trim() || !row.reason.trim()) {
        toast({
          title: "Missing fields",
          description: "Each filled row needs W/H, Emp No / CPR No, Emp Name, and Reason. Remark is optional.",
          variant: "destructive",
        });
        return;
      }
    }

    startTransition(async () => {
      const result = await saveStaffStatusEntries(payload);
      if (!result.success) {
        toast({ title: "Save failed", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: "Saved", description: `${result.saved} row(s) saved.` });
      await loadDate(date);
    });
  };

  const onDelete = (row: DraftRow) => {
    if (!row.id) {
      setRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.key !== row.key)));
      return;
    }
    if (!canDeleteStaffStatusEntry(actor, row.createdBy)) {
      toast({ title: "Not allowed", description: "You can only delete records you created.", variant: "destructive" });
      return;
    }
    startTransition(async () => {
      const result = await deleteStaffStatusEntry(row.id!);
      if (!result.success) {
        toast({ title: "Delete failed", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: "Deleted" });
      await loadDate(date);
    });
  };

  const onDownload = async (format: "pdf" | "xlsx" | "csv") => {
    if (!canExport) {
      toast({ title: "Not allowed", description: "You do not have export permission.", variant: "destructive" });
      return;
    }
    setExporting(true);
    try {
      if (format === "csv") downloadAbsenceReportCsv(report);
      else if (format === "xlsx") await downloadAbsenceReportExcel(report);
      else await downloadAbsenceReportPdf(report);
    } catch (error) {
      toast({
        title: "Download failed",
        description: error instanceof Error ? error.message : "Could not generate the file.",
        variant: "destructive",
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      {/* —— Daily report (summary only) —— */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Report</div>
            <h2 className="text-xl font-semibold">Daily location-wise absence</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {formatReportDate(date)} · Total absent: <span className="font-semibold text-foreground">{report.total}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-sm font-medium" htmlFor="staff-status-date">
              Date
            </label>
            <Input
              id="staff-status-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-9 w-[11rem]"
              disabled={pending || loading}
            />
            <Select value={warehouseFilter} onValueChange={setWarehouseFilter}>
              <SelectTrigger className="h-9 w-[10rem]">
                <SelectValue placeholder="All locations" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All locations</SelectItem>
                {STAFF_STATUS_WAREHOUSES.map((wh) => (
                  <SelectItem key={wh} value={wh}>
                    {wh}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {canExport && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5" disabled={exporting || loading}>
                    <Download className="h-4 w-4" />
                    Download Report
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => void onDownload("pdf")}>PDF (.pdf)</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void onDownload("xlsx")}>Excel (.xlsx)</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void onDownload("csv")}>CSV (.csv)</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {report.byLocation.map((loc) => (
            <div key={loc.warehouse} className="rounded-lg border bg-card p-4 shadow-sm">
              <div className="text-sm text-muted-foreground">{loc.warehouse}</div>
              <div className="mt-1 text-3xl font-semibold tabular-nums">{loc.count}</div>
              <div className="text-xs text-muted-foreground">absent</div>
            </div>
          ))}
          <div className="rounded-lg border border-sky-200 bg-sky-50 p-4 shadow-sm">
            <div className="text-sm text-sky-800/80">All locations</div>
            <div className="mt-1 text-3xl font-semibold tabular-nums text-sky-950">{report.total}</div>
            <div className="text-xs text-sky-800/80">total absent</div>
          </div>
        </div>
      </section>

      {/* —— Form —— */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Form</div>
            <h2 className="text-xl font-semibold">Staff unavailable / leave</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Record who is absent, on vacation, or not available. You can edit or delete only your own rows (admins can
              change any row).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(canAdd || canEdit) && (
              <Button type="button" onClick={onSave} disabled={pending || loading} className="gap-1.5">
                <Save className="h-4 w-4" />
                Save
              </Button>
            )}
            {canAdd && (
              <Button
                type="button"
                variant="outline"
                disabled={pending || loading}
                className="gap-1.5"
                onClick={() => setRows((prev) => [...prev, blankRow(date)])}
              >
                <Plus className="h-4 w-4" />
                Add row
              </Button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto rounded-md border border-slate-300 bg-white shadow-sm">
          <table className="w-full min-w-[1080px] border-collapse text-sm">
            <thead>
              <tr className="bg-slate-100 text-left">
                <th className="border border-slate-300 px-2 py-2 font-semibold">Date</th>
                <th className="border border-slate-300 px-2 py-2 font-semibold">W/H</th>
                <th className="border border-slate-300 px-2 py-2 font-semibold">Emp No / CPR No</th>
                <th className="border border-slate-300 px-2 py-2 font-semibold">Emp Name</th>
                <th className="border border-slate-300 px-2 py-2 font-semibold">Source</th>
                <th className="border border-slate-300 px-2 py-2 font-semibold">Reason</th>
                <th className="border border-slate-300 px-2 py-2 font-semibold">Remark</th>
                <th className="border border-slate-300 px-2 py-2 font-semibold">Owner</th>
                <th className="border border-slate-300 px-2 py-2 font-semibold w-20" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const rowEditable = row.id ? canEditStaffStatusEntry(actor, row.createdBy) : canAdd;
                const rowDeletable = row.id ? canDeleteStaffStatusEntry(actor, row.createdBy) : true;
                const locked = !!row.id && !rowEditable;
                return (
                  <tr key={row.key} className={`odd:bg-white even:bg-slate-50/60 ${locked ? "opacity-90" : ""}`}>
                    <td className="border border-slate-300 p-0 align-middle">
                      <Input
                        type="date"
                        value={row.date || date}
                        disabled={!rowEditable || pending}
                        onChange={(e) => updateRow(row.key, { date: e.target.value })}
                        className={cellInput}
                        aria-label="Date"
                      />
                    </td>
                    <td className="border border-slate-300 p-0 align-middle">
                      <Select
                        value={row.warehouse || undefined}
                        disabled={!rowEditable || pending}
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
                        value={row.empNo}
                        disabled={!rowEditable || pending}
                        onChange={(e) => updateRow(row.key, { empNo: e.target.value })}
                        className={cellInput}
                        placeholder="Emp / CPR No"
                      />
                    </td>
                    <td className="border border-slate-300 p-0 align-middle">
                      <Input
                        value={row.empName}
                        disabled={!rowEditable || pending}
                        onChange={(e) => updateRow(row.key, { empName: e.target.value })}
                        className={cellInput}
                        placeholder="Employee name"
                      />
                    </td>
                    <td className="border border-slate-300 p-0 align-middle">
                      <Input
                        value={row.source}
                        disabled={!rowEditable || pending}
                        onChange={(e) => updateRow(row.key, { source: e.target.value })}
                        className={cellInput}
                        placeholder="Source"
                      />
                    </td>
                    <td className="border border-slate-300 p-0 align-middle">
                      <Select
                        value={row.reason || undefined}
                        disabled={!rowEditable || pending}
                        onValueChange={(v) => updateRow(row.key, { reason: v })}
                      >
                        <SelectTrigger className="h-9 rounded-none border-0 bg-transparent shadow-none focus:ring-1 focus:ring-sky-500">
                          <SelectValue placeholder="Reason" />
                        </SelectTrigger>
                        <SelectContent>
                          {STAFF_STATUS_REASONS.map((reason) => (
                            <SelectItem key={reason} value={reason}>
                              {reason}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="border border-slate-300 p-0 align-middle">
                      <Input
                        value={row.remark}
                        disabled={!rowEditable || pending}
                        onChange={(e) => updateRow(row.key, { remark: e.target.value })}
                        className={cellInput}
                        placeholder="Remark (optional)"
                      />
                    </td>
                    <td className="border border-slate-300 px-2 py-1 align-middle text-xs text-muted-foreground">
                      {row.id ? (
                        <div className="flex items-center gap-1">
                          {locked && <Lock className="h-3 w-3 shrink-0" />}
                          <span className="truncate max-w-[7rem]" title={row.createdByName}>
                            {row.createdByName || "—"}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground/70">New</span>
                      )}
                    </td>
                    <td className="border border-slate-300 p-1 text-center align-middle">
                      <div className="flex items-center justify-center gap-0.5">
                        {row.id && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-muted-foreground"
                            disabled={pending}
                            onClick={() => {
                              const full = entries.find((e) => e.id === row.id);
                              if (full) setHistoryEntry(full);
                            }}
                            aria-label="View history"
                          >
                            <History className="h-4 w-4" />
                          </Button>
                        )}
                        {rowDeletable && (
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
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {(loading || pending) && <p className="text-sm text-muted-foreground">{loading ? "Loading…" : "Saving…"}</p>}
      </section>

      <Dialog open={!!historyEntry} onOpenChange={(open) => !open && setHistoryEntry(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Activity history</DialogTitle>
            <DialogDescription>
              {historyEntry ? `${historyEntry.empName} · ${historyEntry.empNo} · ${formatReportDate(historyEntry.date)}` : ""}
            </DialogDescription>
          </DialogHeader>
          {historyEntry && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2 rounded-md border bg-muted/40 p-3">
                <div>
                  <div className="text-xs text-muted-foreground">Created by</div>
                  <div className="font-medium">{historyEntry.createdByName || "—"}</div>
                  <div className="text-xs text-muted-foreground">{formatHistoryWhen(historyEntry.createdAt)}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Last modified by</div>
                  <div className="font-medium">{historyEntry.updatedByName || historyEntry.createdByName || "—"}</div>
                  <div className="text-xs text-muted-foreground">{formatHistoryWhen(historyEntry.updatedAt || historyEntry.createdAt)}</div>
                </div>
              </div>
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {(historyEntry.history?.length ? [...historyEntry.history].reverse() : []).map((h, i) => (
                  <div key={`${h.at}-${i}`} className="rounded-md border px-3 py-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium">{h.action === "CREATED" ? "Created" : "Updated"}</span>
                      <span className="text-xs text-muted-foreground">{formatHistoryWhen(h.at)}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">by {h.byName || h.by || "—"}</div>
                    {h.changes && h.changes.length > 0 && (
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                        {h.changes.map((c, j) => (
                          <li key={`${c.field}-${j}`}>
                            <span className="font-medium">{fieldLabel(c.field)}</span>: “{c.from || "—"}” → “{c.to || "—"}”
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
                {!historyEntry.history?.length && (
                  <p className="text-muted-foreground">No detailed change history stored for this record yet.</p>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
