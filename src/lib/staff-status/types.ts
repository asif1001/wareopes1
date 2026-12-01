/** Staff Status / Absence — supervisors record who is absent / on leave / unavailable.
 *  Independent of GPS attendance; stored in its own Firestore collection. */

export const STAFF_STATUS_COLLECTION = "staffStatusEntries";

export const STAFF_STATUS_WAREHOUSES = ["Tubli", "CPD", "Manama"] as const;
export type StaffStatusWarehouse = (typeof STAFF_STATUS_WAREHOUSES)[number];

export const STAFF_STATUS_REASONS = [
  "Absent",
  "Vacation",
  "Annual Leave",
  "Sick leave",
  "Medical Leave",
  "Emergency Leave",
  "Not available",
  "No information",
  "Other",
] as const;
export type StaffStatusReason = (typeof STAFF_STATUS_REASONS)[number];

export const STAFF_STATUS_TRACKED_FIELDS = ["date", "warehouse", "empNo", "empName", "source", "reason", "remark"] as const;
export type StaffStatusTrackedField = (typeof STAFF_STATUS_TRACKED_FIELDS)[number];

export type StaffStatusFieldChange = {
  field: StaffStatusTrackedField;
  from: string;
  to: string;
};

export type StaffStatusHistoryEntry = {
  at: string;
  by: string;
  byName: string;
  action: "CREATED" | "UPDATED";
  changes?: StaffStatusFieldChange[];
};

export type StaffStatusEntry = {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  warehouse: string;
  empNo: string;
  empName: string;
  source: string;
  reason: string;
  remark: string;
  createdAt: string | null;
  updatedAt: string | null;
  /** Immutable owner user id — never overwritten on update. */
  createdBy: string;
  createdByName: string;
  updatedBy: string;
  updatedByName: string;
  history: StaffStatusHistoryEntry[];
};

export type StaffStatusInput = {
  id?: string;
  date: string;
  warehouse: string;
  empNo: string;
  empName: string;
  source: string;
  reason: string;
  remark: string;
};

export type StaffStatusLocationSummary = {
  warehouse: string;
  count: number;
  entries: StaffStatusEntry[];
};

export type StaffStatusDailyReport = {
  /** Start date (YYYY-MM-DD). */
  date: string;
  /** End date for a range report; same as `date` for a single day. */
  dateTo: string;
  total: number;
  byLocation: StaffStatusLocationSummary[];
};
