"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { CalendarDays, Download, History, LayoutDashboard, Lock, Plus, Save, Settings, Trash2, Users } from "lucide-react";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import {
  archivePlannedLeave,
  cancelPlannedLeave,
  deleteStaffStatusEntry,
  getManpowerConfig,
  listPlannedLeave,
  listStaffMaster,
  listStaffStatusEntries,
  listStaffStatusEntriesRange,
  restorePlannedLeave,
  saveStaffStatusEntries,
} from "@/app/dashboard/staff-status/actions";
import { fieldLabel, formatHistoryWhen } from "@/lib/staff-status/audit";
import { canDeleteStaffStatusEntry, canEditStaffStatusEntry } from "@/lib/staff-status/ownership";
import { buildManpowerDashboard, type ManpowerTotals, type ShortageThresholds } from "@/lib/staff-status/manpower";
import {
  downloadManpowerReportCsv,
  downloadManpowerReportExcel,
  downloadManpowerReportPdf,
  downloadVacationReportCsv,
  downloadVacationReportExcel,
  downloadVacationReportPdf,
} from "@/lib/staff-status/export-report";
import { formatReportDate, formatReportPeriod } from "@/lib/staff-status/report";
import {
  PLANNED_LEAVE_ABSENCE_TYPE,
  findPlannedLeaveCoveringDate,
  type PlannedLeaveRecord,
} from "@/lib/staff-status/planned-leave";
import type { StaffMasterRecord } from "@/lib/staff-status/staff-master";
import {
  STAFF_STATUS_REASONS,
  STAFF_STATUS_WAREHOUSES,
  type StaffStatusEntry,
  type StaffStatusInput,
} from "@/lib/staff-status/types";
import { AvailabilityCard } from "@/components/staff-status/availability-card";
import { ConfigureManpowerModal } from "@/components/staff-status/configure-manpower-modal";
import { EmpLookupInput } from "@/components/staff-status/emp-lookup-input";
import { PlannedLeaveEntryTable } from "@/components/staff-status/planned-leave-entry-table";
import { PlannedLeaveModal } from "@/components/staff-status/planned-leave-modal";
import { PlannedLeaveSection } from "@/components/staff-status/planned-leave-section";
import { StaffMasterSection } from "@/components/staff-status/staff-master-section";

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

type LeaveModalMode = "edit" | "extend" | "early-return" | "view";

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
  initialManpower: ManpowerTotals;
  initialManpowerEffectiveFrom: string | null;
  initialThresholds?: Record<string, ShortageThresholds>;
  initialPlannedLeave?: PlannedLeaveRecord[];
  initialStaffMaster?: StaffMasterRecord[];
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
  initialManpower,
  initialManpowerEffectiveFrom,
  initialThresholds = {},
  initialPlannedLeave = [],
  initialStaffMaster = [],
  currentUserId,
  isAdmin,
  canAdd,
  canEdit,
  canDelete,
  canExport,
}: Props) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [tab, setTab] = useState("daily");
  const [date, setDate] = useState(initialDate || todayIso());
  const [reportFrom, setReportFrom] = useState(initialDate || todayIso());
  const [reportTo, setReportTo] = useState(initialDate || todayIso());
  const [entries, setEntries] = useState<StaffStatusEntry[]>(initialEntries);
  const [reportEntries, setReportEntries] = useState<StaffStatusEntry[]>(initialEntries);
  const [manpowerTotals, setManpowerTotals] = useState<ManpowerTotals>(initialManpower);
  const [manpowerEffectiveFrom, setManpowerEffectiveFrom] = useState(initialManpowerEffectiveFrom || initialDate);
  const [thresholds, setThresholds] = useState<Record<string, ShortageThresholds>>(initialThresholds);
  const [plannedLeave, setPlannedLeave] = useState<PlannedLeaveRecord[]>(initialPlannedLeave);
  const [staffMaster, setStaffMaster] = useState<StaffMasterRecord[]>(initialStaffMaster);
  const [rows, setRows] = useState<DraftRow[]>(() => {
    if (initialEntries.length) return [blankRow(initialDate || todayIso()), ...initialEntries.map(fromSaved)];
    return [blankRow(initialDate || todayIso()), blankRow(initialDate || todayIso()), blankRow(initialDate || todayIso())];
  });
  const [loading, setLoading] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [warehouseFilter, setWarehouseFilter] = useState<string>("all");
  const [absenceTypeFilter, setAbsenceTypeFilter] = useState<string>("all");
  const [historyEntry, setHistoryEntry] = useState<StaffStatusEntry | null>(null);
  const [exporting, setExporting] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [focusWarehouse, setFocusWarehouse] = useState<string | null>(null);
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [editingLeave, setEditingLeave] = useState<PlannedLeaveRecord | null>(null);
  const [leaveMode, setLeaveMode] = useState<LeaveModalMode>("edit");
  const [highlightLeaveId, setHighlightLeaveId] = useState<string | null>(null);

  const actor = useMemo(
    () => ({
      userId: currentUserId,
      isAdmin,
      canEditModule: canEdit,
      canDeleteModule: canDelete,
    }),
    [currentUserId, isAdmin, canEdit, canDelete],
  );

  const dashboardDate = isAdmin ? reportTo : date;

  const applyLoaded = useCallback(
    (nextDate: string, list: StaffStatusEntry[]) => {
      setEntries(list);
      if (!isAdmin) setReportEntries(list);
      if (list.length) setRows([blankRow(nextDate), ...list.map(fromSaved)]);
      else setRows([blankRow(nextDate), blankRow(nextDate), blankRow(nextDate)]);
    },
    [isAdmin],
  );

  const loadManpower = useCallback(
    async (asOf: string) => {
      const result = await getManpowerConfig(asOf);
      if (!result.success) {
        toast({ title: "Manpower", description: result.error, variant: "destructive" });
        return;
      }
      setManpowerTotals(result.totals);
      setManpowerEffectiveFrom(result.effectiveFrom || asOf);
      setThresholds(result.thresholds ?? {});
    },
    [toast],
  );

  const loadPlanned = useCallback(async () => {
    const result = await listPlannedLeave();
    if (!result.success) {
      toast({ title: "Planned leave", description: result.error, variant: "destructive" });
      return;
    }
    setPlannedLeave(result.records);
  }, [toast]);

  const loadStaffMaster = useCallback(async () => {
    const result = await listStaffMaster();
    if (!result.success) {
      toast({ title: "Staff master", description: result.error, variant: "destructive" });
      return;
    }
    setStaffMaster(result.records);
  }, [toast]);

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
        await Promise.all([loadManpower(nextDate), loadPlanned()]);
      } finally {
        setLoading(false);
      }
    },
    [applyLoaded, loadManpower, loadPlanned, toast],
  );

  const loadReportRange = useCallback(
    async (from: string, to: string) => {
      if (!isAdmin) return;
      setReportLoading(true);
      try {
        const result = await listStaffStatusEntriesRange(from, to);
        if (!result.success) {
          toast({ title: "Could not load report", description: result.error, variant: "destructive" });
          return;
        }
        setReportEntries(result.entries);
        await Promise.all([loadManpower(to), loadPlanned()]);
      } finally {
        setReportLoading(false);
      }
    },
    [isAdmin, loadManpower, loadPlanned, toast],
  );

  useEffect(() => {
    if (date === initialDate) return;
    void loadDate(date);
  }, [date, initialDate, loadDate]);

  useEffect(() => {
    if (!isAdmin) return;
    if (reportFrom === initialDate && reportTo === initialDate) return;
    void loadReportRange(reportFrom, reportTo);
  }, [isAdmin, reportFrom, reportTo, initialDate, loadReportRange]);

  const dashboard = useMemo(
    () =>
      buildManpowerDashboard(dashboardDate, isAdmin ? reportEntries : entries, manpowerTotals, {
        warehouseFilter: warehouseFilter === "all" ? undefined : warehouseFilter,
        plannedLeave,
        thresholdsByLocation: thresholds,
      }),
    [dashboardDate, isAdmin, reportEntries, entries, manpowerTotals, warehouseFilter, plannedLeave, thresholds],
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

  const refreshAfterChange = async () => {
    await loadDate(date);
    if (isAdmin) await loadReportRange(reportFrom, reportTo);
    else await loadPlanned();
  };

  const onSave = () => {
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

    const seen = new Map<string, true>();
    for (const row of payload) {
      const day = (row.date || date).trim();
      const empKey = row.empNo.trim().toLowerCase();
      const dupKey = `${day}|${empKey}`;
      if (seen.has(dupKey)) {
        toast({
          title: "Duplicate Emp No / CPR",
          description: `Emp No / CPR "${row.empNo.trim()}" is entered more than once for ${day}.`,
          variant: "destructive",
        });
        return;
      }
      seen.set(dupKey, true);
    }
    for (const entry of entries) {
      const empKey = entry.empNo.trim().toLowerCase();
      if (!empKey) continue;
      const conflicting = payload.find(
        (row) =>
          (row.date || date) === entry.date &&
          row.empNo.trim().toLowerCase() === empKey &&
          (!row.id || row.id !== entry.id),
      );
      if (conflicting) {
        toast({
          title: "Duplicate Emp No / CPR",
          description: `Emp No / CPR "${entry.empNo}" already has a record for ${entry.date}.`,
          variant: "destructive",
        });
        return;
      }
    }

    for (const row of payload) {
      const day = (row.date || date).trim();
      const onLeave = findPlannedLeaveCoveringDate(plannedLeave, row.empNo, day);
      if (onLeave) {
        toast({
          title: "Already on annual leave",
          description: `${row.empName.trim() || row.empNo.trim()} (Emp No ${row.empNo.trim()}) is already on Planned Annual Leave (${onLeave.startDate} – ${onLeave.endDate}). Do not add them to the absent list.`,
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
      await refreshAfterChange();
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
      await refreshAfterChange();
    });
  };

  const exportFilters = {
    dateFrom: isAdmin ? reportFrom : date,
    dateTo: isAdmin ? reportTo : date,
    location: warehouseFilter === "all" ? ("all" as const) : warehouseFilter,
    absenceType: absenceTypeFilter === "all" ? ("all" as const) : absenceTypeFilter,
    companyName: "WareOps",
  };

  const onDownloadDaily = async (format: "pdf" | "xlsx" | "csv") => {
    if (!canExport) {
      toast({ title: "Not allowed", description: "You do not have export permission.", variant: "destructive" });
      return;
    }
    setExporting(true);
    try {
      const sourceEntries = isAdmin ? reportEntries : entries;
      if (format === "csv") downloadManpowerReportCsv(dashboard, sourceEntries, exportFilters, plannedLeave);
      else if (format === "xlsx") await downloadManpowerReportExcel(dashboard, sourceEntries, exportFilters, plannedLeave);
      else await downloadManpowerReportPdf(dashboard, sourceEntries, exportFilters, plannedLeave);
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

  const onDownloadVacation = async (format: "pdf" | "xlsx" | "csv") => {
    if (!canExport) {
      toast({ title: "Not allowed", description: "You do not have export permission.", variant: "destructive" });
      return;
    }
    setExporting(true);
    try {
      const filters = {
        asOfDate: dashboardDate,
        location: warehouseFilter === "all" ? ("all" as const) : warehouseFilter,
        companyName: "WareOps",
      };
      if (format === "csv") downloadVacationReportCsv(plannedLeave, filters);
      else if (format === "xlsx") await downloadVacationReportExcel(plannedLeave, filters, manpowerTotals);
      else await downloadVacationReportPdf(plannedLeave, filters);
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

  const onCardClick = (warehouse: string) => {
    if (warehouse === "Overall Manpower") {
      setWarehouseFilter("all");
      setFocusWarehouse(null);
      return;
    }
    setWarehouseFilter(warehouse);
    setFocusWarehouse(warehouse);
  };

  const openLeave = (record: PlannedLeaveRecord, mode: LeaveModalMode) => {
    setEditingLeave(record);
    setLeaveMode(mode);
    setLeaveModalOpen(true);
  };

  const onCancelLeave = (record: PlannedLeaveRecord) => {
    if (!window.confirm(`Cancel vacation for ${record.empName}?`)) return;
    startTransition(async () => {
      const result = await cancelPlannedLeave(record.id, "Cancelled by user");
      if (!result.success) {
        toast({ title: "Cancel failed", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: "Vacation cancelled" });
      await loadPlanned();
    });
  };

  const onArchiveLeave = (record: PlannedLeaveRecord) => {
    if (!window.confirm(`Archive vacation for ${record.empName}? Historical reports remain accurate.`)) return;
    startTransition(async () => {
      const result = await archivePlannedLeave(record.id);
      if (!result.success) {
        toast({ title: "Archive failed", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: "Vacation archived" });
      await loadPlanned();
    });
  };

  const onRestoreLeave = (record: PlannedLeaveRecord) => {
    startTransition(async () => {
      const result = await restorePlannedLeave(record.id);
      if (!result.success) {
        toast({ title: "Restore failed", description: result.error, variant: "destructive" });
        return;
      }
      toast({ title: "Vacation restored" });
      await loadPlanned();
    });
  };

  const statusTableManual = useMemo(() => {
    const source = (isAdmin ? reportEntries : entries).filter((e) => e.date === dashboardDate);
    return warehouseFilter === "all" ? source : source.filter((e) => e.warehouse === warehouseFilter);
  }, [isAdmin, reportEntries, entries, dashboardDate, warehouseFilter]);

  return (
    <div className="flex flex-col gap-4">
      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 sm:w-auto">
          <TabsTrigger value="daily" className="gap-1.5">
            <LayoutDashboard className="h-4 w-4" />
            Daily Staff Status
          </TabsTrigger>
          <TabsTrigger value="vacation" className="gap-1.5">
            <CalendarDays className="h-4 w-4" />
            Planned Annual Leave
          </TabsTrigger>
          <TabsTrigger value="staff-master" className="gap-1.5">
            <Users className="h-4 w-4" />
            Staff Master
          </TabsTrigger>
        </TabsList>

        <TabsContent value="daily" className="mt-6 flex flex-col gap-8">
          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Dashboard</div>
                <h2 className="text-xl font-semibold">Daily staff absence & manpower</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {formatReportPeriod(exportFilters.dateFrom, exportFilters.dateTo)}
                  {manpowerEffectiveFrom ? ` · Manpower effective ${formatReportDate(manpowerEffectiveFrom)}` : ""}
                  {(loading || reportLoading) && <span className="ml-2 text-xs">(updating…)</span>}
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                {isAdmin ? (
                  <>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-medium text-muted-foreground" htmlFor="staff-report-from">
                        From
                      </label>
                      <Input
                        id="staff-report-from"
                        type="date"
                        value={reportFrom}
                        max={reportTo}
                        onChange={(e) => setReportFrom(e.target.value)}
                        className="h-9 w-[11rem]"
                        disabled={pending || reportLoading}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-medium text-muted-foreground" htmlFor="staff-report-to">
                        To
                      </label>
                      <Input
                        id="staff-report-to"
                        type="date"
                        value={reportTo}
                        min={reportFrom}
                        onChange={(e) => setReportTo(e.target.value)}
                        className="h-9 w-[11rem]"
                        disabled={pending || reportLoading}
                      />
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-muted-foreground" htmlFor="staff-status-date">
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
                  </div>
                )}
                <Select
                  value={warehouseFilter}
                  onValueChange={(v) => {
                    setWarehouseFilter(v);
                    setFocusWarehouse(v === "all" ? null : v);
                  }}
                >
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
                <Select value={absenceTypeFilter} onValueChange={setAbsenceTypeFilter}>
                  <SelectTrigger className="h-9 w-[11rem]">
                    <SelectValue placeholder="All types" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All types</SelectItem>
                    {STAFF_STATUS_REASONS.map((reason) => (
                      <SelectItem key={reason} value={reason}>
                        {reason}
                      </SelectItem>
                    ))}
                    <SelectItem value={PLANNED_LEAVE_ABSENCE_TYPE}>{PLANNED_LEAVE_ABSENCE_TYPE}</SelectItem>
                  </SelectContent>
                </Select>
                {isAdmin && (
                  <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => setConfigOpen(true)}>
                    <Settings className="h-4 w-4" />
                    Configure Manpower
                  </Button>
                )}
                {canExport && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5" disabled={exporting || loading || reportLoading}>
                        <Download className="h-4 w-4" />
                        Download Report
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => void onDownloadDaily("pdf")}>PDF (.pdf)</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void onDownloadDaily("xlsx")}>Excel (.xlsx)</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void onDownloadDaily("csv")}>CSV (.csv)</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {dashboard.locations.map((loc) => (
                <AvailabilityCard
                  key={loc.warehouse}
                  data={loc}
                  highlighted={focusWarehouse === loc.warehouse}
                  onClick={() => onCardClick(loc.warehouse)}
                />
              ))}
              <AvailabilityCard data={dashboard.overall} onClick={() => onCardClick("Overall Manpower")} />
            </div>
            <p className="text-xs text-muted-foreground">
              Availability for {formatReportDate(dashboardDate)} = configured − (active planned leave + unplanned absences
              not already on leave). Upcoming vacations are excluded until the start date.
            </p>
          </section>

          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Form</div>
                <h2 className="text-xl font-semibold">Staff unavailable / leave</h2>
                <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                  Record unplanned absences (sick, emergency, etc.). Planned annual leave is managed on the Planned Annual
                  Leave tab and still counts in the doughnut charts and downloadable reports.
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                {isAdmin && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-muted-foreground" htmlFor="staff-form-date">
                      Form date
                    </label>
                    <Input
                      id="staff-form-date"
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="h-9 w-[11rem]"
                      disabled={pending || loading}
                    />
                  </div>
                )}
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
                    onClick={() => setRows((prev) => [blankRow(date), ...prev])}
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
                    <th className="border border-slate-300 px-2 py-2 font-semibold w-28" />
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
                          <EmpLookupInput
                            mode="empNo"
                            value={row.empNo}
                            staffMaster={staffMaster}
                            disabled={!rowEditable || pending}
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
                            disabled={!rowEditable || pending}
                            className={cellInput}
                            placeholder="Employee name"
                            onChange={(v) => updateRow(row.key, { empName: v })}
                            onPick={(p) => updateRow(row.key, { empNo: p.empNo, empName: p.empName })}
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
                                  const full = entries.find((e) => e.id === row.id) || statusTableManual.find((e) => e.id === row.id);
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
        </TabsContent>

        <TabsContent value="vacation" className="mt-6 flex flex-col gap-8">
          <PlannedLeaveEntryTable
            canAdd={canAdd}
            staffMaster={staffMaster}
            onSaved={() => void loadPlanned()}
          />
          <PlannedLeaveSection
            asOfDate={dashboardDate}
            records={plannedLeave}
            currentUserId={currentUserId}
            isAdmin={isAdmin}
            canEdit={canEdit}
            canDelete={canDelete}
            canExport={canExport}
            highlightLeaveId={highlightLeaveId}
            onOpen={openLeave}
            onCancel={onCancelLeave}
            onArchive={onArchiveLeave}
            onRestore={onRestoreLeave}
            onDownload={(format) => void onDownloadVacation(format)}
          />
        </TabsContent>

        <TabsContent value="staff-master" className="mt-6 flex flex-col gap-8">
          <StaffMasterSection
            records={staffMaster}
            currentUserId={currentUserId}
            isAdmin={isAdmin}
            canAdd={canAdd}
            canEdit={canEdit}
            canDelete={canDelete}
            onChanged={() => void loadStaffMaster()}
          />
        </TabsContent>
      </Tabs>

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

      <PlannedLeaveModal
        open={leaveModalOpen}
        onOpenChange={setLeaveModalOpen}
        editing={editingLeave}
        mode={leaveMode}
        onSaved={() => void loadPlanned()}
      />

      {isAdmin && (
        <ConfigureManpowerModal
          open={configOpen}
          onOpenChange={setConfigOpen}
          initialTotals={manpowerTotals}
          initialEffectiveFrom={manpowerEffectiveFrom || todayIso()}
          initialThresholds={thresholds}
          onSaved={() => void refreshAfterChange()}
        />
      )}
    </div>
  );
}
