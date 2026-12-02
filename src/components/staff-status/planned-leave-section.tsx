"use client";

import { useMemo, useState } from "react";
import { Archive, Download, Eye, Pencil, RotateCcw, Undo2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import {
  PLANNED_LEAVE_STATUS_COLORS,
  addDaysIso,
  calendarDaysInclusive,
  expectedReturnDate,
  isDefaultVacationView,
  plannedLeaveStatus,
  remainingLeaveDays,
  summarizePlannedLeave,
  type PlannedLeaveRecord,
  type PlannedLeaveStatus,
} from "@/lib/staff-status/planned-leave";
import { STAFF_STATUS_WAREHOUSES } from "@/lib/staff-status/types";
import { formatReportDate } from "@/lib/staff-status/report";
import { canDeleteStaffStatusEntry, canEditStaffStatusEntry } from "@/lib/staff-status/ownership";

type LeaveMode = "edit" | "extend" | "early-return" | "view";

type Props = {
  asOfDate: string;
  records: PlannedLeaveRecord[];
  currentUserId: string;
  isAdmin: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canExport: boolean;
  highlightLeaveId?: string | null;
  onOpen: (record: PlannedLeaveRecord, mode: LeaveMode) => void;
  onCancel: (record: PlannedLeaveRecord) => void;
  onArchive: (record: PlannedLeaveRecord) => void;
  onRestore: (record: PlannedLeaveRecord) => void;
  onDownload: (format: "pdf" | "xlsx" | "csv") => void;
};

const STATUS_FILTERS: Array<"default" | PlannedLeaveStatus | "all"> = [
  "default",
  "On Vacation",
  "Upcoming",
  "Completed",
  "Cancelled",
  "Archived",
  "all",
];

export function PlannedLeaveSection({
  asOfDate,
  records,
  currentUserId,
  isAdmin,
  canEdit,
  canDelete,
  canExport,
  highlightLeaveId,
  onOpen,
  onCancel,
  onArchive,
  onRestore,
  onDownload,
}: Props) {
  const [warehouse, setWarehouse] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>("default");
  const [search, setSearch] = useState("");
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
  const [page, setPage] = useState(0);
  const pageSize = 10;

  const summary = useMemo(
    () => summarizePlannedLeave(records, asOfDate, warehouse === "all" ? undefined : warehouse),
    [records, asOfDate, warehouse],
  );

  const sources = useMemo(() => {
    const set = new Set<string>();
    for (const r of records) if (r.source.trim()) set.add(r.source.trim());
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [records]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records
      .filter((r) => (warehouse === "all" ? true : r.warehouse === warehouse))
      .filter((r) => (sourceFilter === "all" ? true : r.source === sourceFilter))
      .filter((r) => {
        const status = plannedLeaveStatus(r, asOfDate);
        if (statusFilter === "all") return true;
        if (statusFilter === "default") return isDefaultVacationView(r, asOfDate);
        return status === statusFilter;
      })
      .filter((r) => {
        if (!rangeFrom && !rangeTo) return true;
        const end = r.actualReturnDate || r.endDate;
        if (rangeFrom && end < rangeFrom) return false;
        if (rangeTo && r.startDate > rangeTo) return false;
        return true;
      })
      .filter((r) => !q || r.empNo.toLowerCase().includes(q) || r.empName.toLowerCase().includes(q))
      .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.empName.localeCompare(b.empName));
  }, [records, warehouse, sourceFilter, statusFilter, search, asOfDate, rangeFrom, rangeTo]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageRows = filtered.slice(page * pageSize, page * pageSize + pageSize);

  const actor = {
    userId: currentUserId,
    isAdmin,
    canEditModule: canEdit,
    canDeleteModule: canDelete,
  };

  const cards = [
    { label: "Currently on Vacation", value: summary.onVacation },
    { label: "Upcoming Vacations", value: summary.upcoming },
    { label: "Returning Today", value: summary.returningToday },
    { label: "Returning Within 7 Days", value: summary.returningWithin7 },
    { label: "Recently Completed", value: summary.recentlyCompleted },
  ];

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Vacation planning</div>
          <h2 className="text-xl font-semibold">Planned annual leave</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            As of {formatReportDate(asOfDate)}. Active vacations feed the Daily Staff Status dashboard automatically.
          </p>
        </div>
        {canExport && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5">
                <Download className="h-4 w-4" />
                Download Vacation Report
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onDownload("pdf")}>PDF (.pdf)</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onDownload("xlsx")}>Excel (.xlsx)</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onDownload("csv")}>CSV (.csv)</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {cards.map((c) => (
          <div key={c.label} className="rounded-lg border bg-card p-3 shadow-sm">
            <div className="text-xs text-muted-foreground">{c.label}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{c.value}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Input
          className="h-9 max-w-xs"
          placeholder="Search name or emp no…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
        />
        <Select
          value={warehouse}
          onValueChange={(v) => {
            setWarehouse(v);
            setPage(0);
          }}
        >
          <SelectTrigger className="h-9 w-[10rem]">
            <SelectValue />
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
        <Select
          value={sourceFilter}
          onValueChange={(v) => {
            setSourceFilter(v);
            setPage(0);
          }}
        >
          <SelectTrigger className="h-9 w-[11rem]">
            <SelectValue placeholder="Source" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sources</SelectItem>
            {sources.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={statusFilter}
          onValueChange={(v) => {
            setStatusFilter(v as (typeof STATUS_FILTERS)[number]);
            setPage(0);
          }}
        >
          <SelectTrigger className="h-9 w-[13rem]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="default">Active + recent completed</SelectItem>
            <SelectItem value="On Vacation">On Vacation</SelectItem>
            <SelectItem value="Upcoming">Upcoming</SelectItem>
            <SelectItem value="Completed">Completed</SelectItem>
            <SelectItem value="Cancelled">Cancelled</SelectItem>
            <SelectItem value="Archived">Archived</SelectItem>
            <SelectItem value="all">All statuses</SelectItem>
          </SelectContent>
        </Select>
        <Input
          type="date"
          className="h-9 w-[10rem]"
          value={rangeFrom}
          onChange={(e) => {
            setRangeFrom(e.target.value);
            setPage(0);
          }}
          aria-label="Vacation from"
        />
        <Input
          type="date"
          className="h-9 w-[10rem]"
          value={rangeTo}
          onChange={(e) => {
            setRangeTo(e.target.value);
            setPage(0);
          }}
          aria-label="Vacation to"
        />
      </div>

      <div className="overflow-x-auto rounded-md border bg-white shadow-sm">
        <table className="w-full min-w-[1180px] border-collapse text-sm">
          <thead>
            <tr className="bg-slate-100 text-left">
              {[
                "Emp No",
                "Emp Name",
                "Source",
                "W/H",
                "Start",
                "End",
                "Days",
                "Return",
                "Remaining",
                "Status",
                "Remarks",
                "Created by",
                "",
              ].map((h) => (
                <th key={h || "actions"} className="border px-2 py-2 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={13} className="border px-3 py-6 text-center text-muted-foreground">
                  No vacation plans match these filters.
                </td>
              </tr>
            ) : (
              pageRows.map((r) => {
                const status = plannedLeaveStatus(r, asOfDate);
                const end = r.actualReturnDate ? addDaysIso(r.actualReturnDate, -1) : r.endDate;
                const days = calendarDaysInclusive(r.startDate, end >= r.startDate ? end : r.startDate);
                const canEditRow = canEditStaffStatusEntry(actor, r.createdBy);
                const canCancelRow = canDeleteStaffStatusEntry(actor, r.createdBy) && !r.isCancelled;
                const canArchiveRow = canEditRow && !r.isCancelled && status !== "Archived";
                const highlighted = highlightLeaveId === r.id;
                return (
                  <tr
                    key={r.id}
                    id={`vacation-${r.id}`}
                    className={`odd:bg-white even:bg-slate-50/60 ${highlighted ? "bg-sky-50 ring-2 ring-sky-300" : ""}`}
                  >
                    <td className="border px-2 py-1.5">{r.empNo}</td>
                    <td className="border px-2 py-1.5 font-medium">{r.empName}</td>
                    <td className="border px-2 py-1.5 text-muted-foreground">{r.source || "—"}</td>
                    <td className="border px-2 py-1.5">{r.warehouse}</td>
                    <td className="border px-2 py-1.5 tabular-nums">{formatReportDate(r.startDate)}</td>
                    <td className="border px-2 py-1.5 tabular-nums">{formatReportDate(r.endDate)}</td>
                    <td className="border px-2 py-1.5 tabular-nums">{days}</td>
                    <td className="border px-2 py-1.5 tabular-nums">
                      {expectedReturnDate(r) ? formatReportDate(expectedReturnDate(r)!) : "—"}
                    </td>
                    <td className="border px-2 py-1.5 tabular-nums">{remainingLeaveDays(r, asOfDate)}</td>
                    <td className="border px-2 py-1.5">
                      <Badge
                        variant="outline"
                        style={{
                          borderColor: PLANNED_LEAVE_STATUS_COLORS[status],
                          color: PLANNED_LEAVE_STATUS_COLORS[status],
                        }}
                      >
                        {status}
                      </Badge>
                    </td>
                    <td className="border px-2 py-1.5 text-muted-foreground">{r.remarks || "—"}</td>
                    <td className="border px-2 py-1.5 text-muted-foreground">{r.createdByName || "—"}</td>
                    <td className="border px-1 py-1">
                      <div className="flex items-center justify-center gap-0.5">
                        <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => onOpen(r, "view")}>
                          <Eye className="h-4 w-4" />
                        </Button>
                        {canEditRow && status !== "Cancelled" && (
                          <>
                            <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => onOpen(r, "edit")}>
                              <Pencil className="h-4 w-4" />
                            </Button>
                            {(status === "Upcoming" || status === "On Vacation") && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                title="Extend"
                                onClick={() => onOpen(r, "extend")}
                              >
                                <RotateCcw className="h-4 w-4" />
                              </Button>
                            )}
                            {status === "On Vacation" && (
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                title="Early return"
                                onClick={() => onOpen(r, "early-return")}
                              >
                                <Undo2 className="h-4 w-4" />
                              </Button>
                            )}
                          </>
                        )}
                        {canArchiveRow && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            title="Archive"
                            onClick={() => onArchive(r)}
                          >
                            <Archive className="h-4 w-4" />
                          </Button>
                        )}
                        {isAdmin && status === "Archived" && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            title="Restore"
                            onClick={() => onRestore(r)}
                          >
                            <RotateCcw className="h-4 w-4" />
                          </Button>
                        )}
                        {canCancelRow && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive"
                            onClick={() => onCancel(r)}
                          >
                            <XCircle className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {pageCount > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button type="button" variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <span className="text-muted-foreground">
            Page {page + 1} / {pageCount}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= pageCount - 1}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </section>
  );
}
