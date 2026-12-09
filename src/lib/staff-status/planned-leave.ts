import { STAFF_STATUS_WAREHOUSES } from "./types";

export const STAFF_PLANNED_LEAVE_COLLECTION = "staffPlannedLeave";

export const PLANNED_LEAVE_TYPES = ["Annual Leave", "Vacation"] as const;
export type PlannedLeaveType = (typeof PLANNED_LEAVE_TYPES)[number];

export type PlannedLeaveStatus = "Upcoming" | "On Vacation" | "Completed" | "Cancelled" | "Archived";

export const PLANNED_LEAVE_STATUS_COLORS: Record<PlannedLeaveStatus, string> = {
  Upcoming: "#F59E0B",
  "On Vacation": "#3984E8",
  Completed: "#22C55E",
  Cancelled: "#94A3B8",
  Archived: "#94A3B8",
};

export const PLANNED_LEAVE_AUTO_SOURCE = "Automatic - Vacation Plan";
export const PLANNED_LEAVE_ABSENCE_TYPE = "Planned Annual Leave";

/** Days completed vacations stay in the default active table before auto-archive. */
export const COMPLETED_RETENTION_DAYS = 7;

export type PlannedLeaveRecord = {
  id: string;
  empNo: string;
  empName: string;
  source: string;
  warehouse: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  /** If set, employee returned this day — unavailable only until the day before. */
  actualReturnDate: string | null;
  remarks: string;
  isCancelled: boolean;
  cancellationReason: string;
  cancelledBy: string;
  cancelledByName: string;
  cancelledAt: string | null;
  /** Manual archive timestamp (ISO). Auto-archive is computed when this is null. */
  archivedAt: string | null;
  archivedBy: string;
  archivedByName: string;
  createdBy: string;
  createdByName: string;
  createdAt: string | null;
  updatedBy: string;
  updatedByName: string;
  updatedAt: string | null;
  history: { at: string; by: string; byName: string; action: string; note?: string }[];
};

export type PlannedLeaveInput = {
  id?: string;
  empNo: string;
  empName: string;
  source?: string;
  warehouse: string;
  leaveType?: string;
  startDate: string;
  endDate: string;
  actualReturnDate?: string | null;
  remarks?: string;
};

/** Virtual daily-status row derived from an active vacation (not persisted). */
export type PlannedLeaveDailyRow = {
  kind: "planned";
  leaveId: string;
  date: string;
  empNo: string;
  empName: string;
  source: string;
  warehouse: string;
  reason: string;
  remark: string;
  createdBy: string;
  createdByName: string;
};

export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function calendarDaysInclusive(start: string, end: string): number {
  if (!start || !end || end < start) return 0;
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  return Math.floor((b - a) / 86_400_000) + 1;
}

/** Last day the employee is unavailable (inclusive). */
export function effectiveLeaveEnd(
  record: Pick<PlannedLeaveRecord, "endDate" | "actualReturnDate" | "isCancelled">,
): string | null {
  if (record.isCancelled) return null;
  if (record.actualReturnDate) {
    return addDaysIso(record.actualReturnDate, -1);
  }
  return record.endDate;
}

export function expectedReturnDate(
  record: Pick<PlannedLeaveRecord, "endDate" | "actualReturnDate" | "isCancelled">,
): string | null {
  if (record.isCancelled) return null;
  if (record.actualReturnDate) return record.actualReturnDate;
  return addDaysIso(record.endDate, 1);
}

/**
 * First calendar date the record is considered archived (auto).
 * = effective end + 8 days (completed visible for 7 days after return day).
 */
export function autoArchiveDate(
  record: Pick<PlannedLeaveRecord, "endDate" | "actualReturnDate" | "isCancelled">,
): string | null {
  const end = effectiveLeaveEnd(record);
  if (!end) return null;
  return addDaysIso(end, COMPLETED_RETENTION_DAYS + 1);
}

export function isManuallyArchived(record: Pick<PlannedLeaveRecord, "archivedAt">): boolean {
  return !!record.archivedAt;
}

export function isArchivedAsOf(
  record: Pick<PlannedLeaveRecord, "endDate" | "actualReturnDate" | "isCancelled" | "archivedAt">,
  asOfDate: string,
): boolean {
  if (record.isCancelled) return false;
  if (record.archivedAt) {
    const day = record.archivedAt.slice(0, 10);
    return !!day && asOfDate >= day;
  }
  const auto = autoArchiveDate(record);
  return !!auto && asOfDate >= auto;
}

export function plannedLeaveStatus(record: PlannedLeaveRecord, asOfDate: string): PlannedLeaveStatus {
  if (record.isCancelled) return "Cancelled";
  const end = effectiveLeaveEnd(record);
  if (!end) return "Cancelled";
  if (asOfDate < record.startDate) return "Upcoming";
  if (asOfDate <= end) return "On Vacation";
  if (isArchivedAsOf(record, asOfDate)) return "Archived";
  return "Completed";
}

export function remainingLeaveDays(record: PlannedLeaveRecord, asOfDate: string): number {
  const status = plannedLeaveStatus(record, asOfDate);
  const end = effectiveLeaveEnd(record);
  if (!end || status === "Cancelled" || status === "Completed" || status === "Archived") return 0;
  if (status === "Upcoming") return calendarDaysInclusive(record.startDate, end);
  return calendarDaysInclusive(asOfDate, end);
}

export function isOnPlannedLeave(record: PlannedLeaveRecord, asOfDate: string): boolean {
  return plannedLeaveStatus(record, asOfDate) === "On Vacation";
}

/** Active (On Vacation) planned leave for this emp on asOfDate, if any. */
export function findPlannedLeaveCoveringDate(
  records: PlannedLeaveRecord[],
  empNo: string,
  asOfDate: string,
): PlannedLeaveRecord | null {
  const key = empNo.trim().toLowerCase();
  if (!key || !asOfDate) return null;
  for (const r of records) {
    if (r.empNo.trim().toLowerCase() !== key) continue;
    if (isOnPlannedLeave(r, asOfDate)) return r;
  }
  return null;
}

export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

export function findOverlappingLeave(
  records: PlannedLeaveRecord[],
  empNo: string,
  startDate: string,
  endDate: string,
  excludeId?: string,
): PlannedLeaveRecord | null {
  const key = empNo.trim().toLowerCase();
  for (const r of records) {
    if (excludeId && r.id === excludeId) continue;
    if (r.isCancelled) continue;
    if (r.empNo.trim().toLowerCase() !== key) continue;
    const rEnd = effectiveLeaveEnd(r) || r.endDate;
    if (rangesOverlap(startDate, endDate, r.startDate, rEnd)) return r;
  }
  return null;
}

/** Unique empNos on active planned leave for a warehouse on asOfDate. */
export function plannedLeaveEmpNosOnDate(records: PlannedLeaveRecord[], asOfDate: string, warehouse: string): string[] {
  const seen = new Set<string>();
  for (const r of records) {
    if (r.warehouse !== warehouse) continue;
    if (!isOnPlannedLeave(r, asOfDate)) continue;
    const key = r.empNo.trim().toLowerCase();
    if (key) seen.add(key);
  }
  return [...seen];
}

function formatLeaveRemark(record: PlannedLeaveRecord): string {
  if (record.remarks?.trim()) return record.remarks.trim();
  return `Annual leave from ${record.startDate} to ${record.endDate}`;
}

/** Dynamic daily-status rows for employees on vacation on asOfDate (no DB duplicates). */
export function plannedLeaveDailyRows(
  records: PlannedLeaveRecord[],
  asOfDate: string,
  warehouseFilter?: string,
): PlannedLeaveDailyRow[] {
  const rows: PlannedLeaveDailyRow[] = [];
  for (const r of records) {
    if (warehouseFilter && r.warehouse !== warehouseFilter) continue;
    if (!isOnPlannedLeave(r, asOfDate)) continue;
    rows.push({
      kind: "planned",
      leaveId: r.id,
      date: asOfDate,
      empNo: r.empNo,
      empName: r.empName,
      source: PLANNED_LEAVE_AUTO_SOURCE,
      warehouse: r.warehouse,
      reason: PLANNED_LEAVE_ABSENCE_TYPE,
      remark: formatLeaveRemark(r),
      createdBy: r.createdBy,
      createdByName: r.createdByName,
    });
  }
  return rows.sort((a, b) => a.empName.localeCompare(b.empName) || a.empNo.localeCompare(b.empNo));
}

export function summarizePlannedLeave(
  records: PlannedLeaveRecord[],
  asOfDate: string,
  warehouseFilter?: string,
) {
  const list = warehouseFilter ? records.filter((r) => r.warehouse === warehouseFilter) : records;
  let onVacation = 0;
  let upcoming = 0;
  let returningToday = 0;
  let returningWithin7 = 0;
  let recentlyCompleted = 0;
  const in7 = addDaysIso(asOfDate, 7);

  for (const r of list) {
    const status = plannedLeaveStatus(r, asOfDate);
    if (status === "On Vacation") onVacation += 1;
    if (status === "Upcoming") upcoming += 1;
    const ret = expectedReturnDate(r);
    if (!r.isCancelled && ret === asOfDate) returningToday += 1;
    if (!r.isCancelled && ret && ret > asOfDate && ret <= in7) returningWithin7 += 1;
    if (status === "Completed") recentlyCompleted += 1;
  }

  return { onVacation, upcoming, returningToday, returningWithin7, recentlyCompleted };
}

/** Default vacation table: Upcoming and On Vacation only (completed hidden). */
export function isDefaultVacationView(record: PlannedLeaveRecord, asOfDate: string): boolean {
  const status = plannedLeaveStatus(record, asOfDate);
  return status === "Upcoming" || status === "On Vacation";
}

export function defaultWarehouseFromBranch(branch?: string | null): string {
  if (!branch) return "";
  const b = branch.trim().toLowerCase();
  for (const wh of STAFF_STATUS_WAREHOUSES) {
    if (b === wh.toLowerCase() || b.includes(wh.toLowerCase())) return wh;
  }
  return "";
}
