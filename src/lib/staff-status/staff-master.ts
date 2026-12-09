export const STAFF_MASTER_COLLECTION = "staffStatusMaster";

export const WEEK_OFF_DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export type WeekOffDay = (typeof WEEK_OFF_DAYS)[number];

export type StaffMasterRecord = {
  id: string;
  empNo: string;
  empName: string;
  /** Primary weekly off (required for 5 or 6 day schedules). */
  weekOff1: string;
  /** Second weekly off — leave blank for 6-day workers. */
  weekOff2: string;
  createdBy: string;
  createdByName: string;
  createdAt: string | null;
  updatedBy: string;
  updatedByName: string;
  updatedAt: string | null;
};

export type StaffMasterInput = {
  id?: string;
  empNo: string;
  empName: string;
  weekOff1: string;
  weekOff2?: string;
};

export function normalizeEmpKey(empNo: string): string {
  return empNo.trim().toLowerCase();
}

export function findStaffByEmpNo(records: StaffMasterRecord[], empNo: string): StaffMasterRecord | null {
  const key = normalizeEmpKey(empNo);
  if (!key) return null;
  return records.find((r) => normalizeEmpKey(r.empNo) === key) ?? null;
}

export function searchStaffMaster(records: StaffMasterRecord[], query: string, limit = 8): StaffMasterRecord[] {
  const q = query.trim().toLowerCase();
  if (!q) return records.slice(0, limit);
  return records
    .filter((r) => r.empNo.toLowerCase().includes(q) || r.empName.toLowerCase().includes(q))
    .slice(0, limit);
}

/** Working days per week: 5 if two offs set, 6 if only weekOff1. */
export function workingDaysPerWeek(record: Pick<StaffMasterRecord, "weekOff1" | "weekOff2">): 5 | 6 {
  return record.weekOff2?.trim() ? 5 : 6;
}
