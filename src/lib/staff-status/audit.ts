import {
  STAFF_STATUS_TRACKED_FIELDS,
  type StaffStatusFieldChange,
  type StaffStatusHistoryEntry,
  type StaffStatusInput,
  type StaffStatusTrackedField,
} from "./types";

const FIELD_LABELS: Record<StaffStatusTrackedField, string> = {
  date: "Date",
  warehouse: "W/H",
  empNo: "Emp No / CPR No",
  empName: "Emp Name",
  source: "Source",
  reason: "Reason",
  remark: "Remark",
};

export function fieldLabel(field: StaffStatusTrackedField): string {
  return FIELD_LABELS[field];
}

export function diffStaffStatusFields(
  before: Record<string, string>,
  after: Pick<StaffStatusInput, StaffStatusTrackedField>,
): StaffStatusFieldChange[] {
  const changes: StaffStatusFieldChange[] = [];
  for (const field of STAFF_STATUS_TRACKED_FIELDS) {
    const from = String(before[field] ?? "");
    const to = String(after[field] ?? "");
    if (from !== to) changes.push({ field, from, to });
  }
  return changes;
}

export function createdHistory(at: string, by: string, byName: string): StaffStatusHistoryEntry {
  return { at, by, byName, action: "CREATED" };
}

export function updatedHistory(
  at: string,
  by: string,
  byName: string,
  changes: StaffStatusFieldChange[],
): StaffStatusHistoryEntry {
  return { at, by, byName, action: "UPDATED", changes };
}

/** Keep the newest entries; Firestore docs stay small. */
export function appendHistory(
  existing: StaffStatusHistoryEntry[] | undefined,
  next: StaffStatusHistoryEntry,
  limit = 40,
): StaffStatusHistoryEntry[] {
  return [...(existing ?? []), next].slice(-limit);
}

export function formatHistoryWhen(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}
