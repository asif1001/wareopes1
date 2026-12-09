"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { actionDenied, getAccess } from "@/lib/permissions/server";
import { can } from "@/lib/permissions/resolve";
import { appendHistory, createdHistory, diffStaffStatusFields, updatedHistory } from "@/lib/staff-status/audit";
import { canDeleteStaffStatusEntry, canEditStaffStatusEntry } from "@/lib/staff-status/ownership";
import {
  STAFF_MANPOWER_CURRENT,
  STAFF_MANPOWER_HISTORY,
  emptyManpowerTotals,
  resolveManpowerForDate,
  type ManpowerSnapshot,
  type ManpowerTotals,
  type ShortageThresholds,
} from "@/lib/staff-status/manpower";
import {
  STAFF_PLANNED_LEAVE_COLLECTION,
  calendarDaysInclusive,
  findOverlappingLeave,
  findPlannedLeaveCoveringDate,
  type PlannedLeaveInput,
  type PlannedLeaveRecord,
} from "@/lib/staff-status/planned-leave";
import {
  STAFF_MASTER_COLLECTION,
  WEEK_OFF_DAYS,
  normalizeEmpKey,
  type StaffMasterInput,
  type StaffMasterRecord,
} from "@/lib/staff-status/staff-master";
import {
  STAFF_STATUS_COLLECTION,
  STAFF_STATUS_TRACKED_FIELDS,
  STAFF_STATUS_WAREHOUSES,
  type StaffStatusEntry,
  type StaffStatusHistoryEntry,
  type StaffStatusInput,
  type StaffStatusTrackedField,
} from "@/lib/staff-status/types";

const entrySchema = z.object({
  id: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date is required"),
  warehouse: z.string().trim().min(1, "W/H is required").max(80),
  empNo: z.string().trim().min(1, "Emp No / CPR No is required").max(80),
  empName: z.string().trim().min(1, "Emp Name is required").max(160),
  source: z.string().trim().max(120).default(""),
  reason: z.string().trim().min(1, "Reason is required").max(120),
  remark: z.string().trim().max(500).default(""),
});

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "object" && value !== null && "toDate" in value && typeof (value as { toDate: () => Date }).toDate === "function") {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  return null;
}

function parseHistory(raw: unknown): StaffStatusHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const row = item as Record<string, unknown>;
      const action = row.action === "UPDATED" ? "UPDATED" : row.action === "CREATED" ? "CREATED" : null;
      if (!action) return null;
      const entry: StaffStatusHistoryEntry = {
        at: String(row.at ?? ""),
        by: String(row.by ?? ""),
        byName: String(row.byName ?? ""),
        action,
      };
      if (Array.isArray(row.changes)) {
        entry.changes = row.changes
          .filter((c): c is Record<string, unknown> => !!c && typeof c === "object")
          .map((c) => {
            const field = String(c.field ?? "") as StaffStatusTrackedField;
            if (!(STAFF_STATUS_TRACKED_FIELDS as readonly string[]).includes(field)) return null;
            return { field, from: String(c.from ?? ""), to: String(c.to ?? "") };
          })
          .filter((c): c is NonNullable<typeof c> => !!c);
      }
      return entry;
    })
    .filter((h): h is StaffStatusHistoryEntry => !!h);
}

function serialize(id: string, data: Record<string, unknown>): StaffStatusEntry {
  return {
    id,
    date: String(data.date ?? ""),
    warehouse: String(data.warehouse ?? ""),
    empNo: String(data.empNo ?? ""),
    empName: String(data.empName ?? ""),
    source: String(data.source ?? ""),
    reason: String(data.reason ?? ""),
    remark: String(data.remark ?? ""),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    createdBy: String(data.createdBy ?? ""),
    createdByName: String(data.createdByName ?? ""),
    updatedBy: String(data.updatedBy ?? data.createdBy ?? ""),
    updatedByName: String(data.updatedByName ?? data.createdByName ?? ""),
    history: parseHistory(data.history),
  };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Cap admin range queries so a mistaken wide range cannot pull the whole collection. */
const MAX_REPORT_RANGE_DAYS = 366;

export async function listStaffStatusEntries(date: string): Promise<{ success: true; entries: StaffStatusEntry[] } | { success: false; error: string }> {
  const denied = await actionDenied("staff_status", "view");
  if (denied) return { success: false, error: denied };
  if (!ISO_DATE.test(date)) return { success: false, error: "Invalid date" };

  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const snap = await adb.collection(STAFF_STATUS_COLLECTION).where("date", "==", date).get();
    const entries = snap.docs
      .map((d) => serialize(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.warehouse.localeCompare(b.warehouse) || a.empName.localeCompare(b.empName));
    return { success: true, entries };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to load entries" };
  }
}

/** Admin-only: load absence rows from `from` through `to` (inclusive) for range reports. */
export async function listStaffStatusEntriesRange(
  from: string,
  to: string,
): Promise<{ success: true; entries: StaffStatusEntry[] } | { success: false; error: string }> {
  const access = await getAccess();
  if (!access) return { success: false, error: "Not signed in" };
  if (!access.isAdmin) return { success: false, error: "Only admins can run a from–to report." };
  const denied = await actionDenied("staff_status", "view");
  if (denied) return { success: false, error: denied };
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to)) return { success: false, error: "Invalid date range" };
  if (to < from) return { success: false, error: "End date must be on or after the start date" };

  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Date.parse(`${to}T00:00:00Z`);
  const days = Math.floor((toMs - fromMs) / 86_400_000) + 1;
  if (days > MAX_REPORT_RANGE_DAYS) return { success: false, error: `Date range cannot exceed ${MAX_REPORT_RANGE_DAYS} days` };

  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const snap = await adb.collection(STAFF_STATUS_COLLECTION).where("date", ">=", from).where("date", "<=", to).get();
    const entries = snap.docs
      .map((d) => serialize(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.date.localeCompare(b.date) || a.warehouse.localeCompare(b.warehouse) || a.empName.localeCompare(b.empName));
    return { success: true, entries };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to load range" };
  }
}

export async function saveStaffStatusEntries(
  rows: StaffStatusInput[],
): Promise<{ success: true; saved: number } | { success: false; error: string }> {
  const access = await getAccess();
  if (!access) return { success: false, error: "Not signed in" };

  const canAdd = can(access, "staff_status", "add");
  const canEditModule = can(access, "staff_status", "edit");
  if (!canAdd && !canEditModule) return { success: false, error: "You do not have permission for this action" };

  const parsed = z.array(entrySchema).min(1, "Add at least one row").safeParse(rows);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid rows" };

  const actor = {
    userId: access.userId,
    isAdmin: access.isAdmin,
    canEditModule,
    canDeleteModule: can(access, "staff_status", "delete"),
  };

  const payloadDup = new Map<string, string>();
  for (const row of parsed.data) {
    const key = `${row.date}|${row.empNo.trim().toLowerCase()}`;
    if (payloadDup.has(key)) {
      return {
        success: false,
        error: `Duplicate Emp No / CPR "${row.empNo.trim()}" for ${row.date}. Only one entry is allowed per employee per day.`,
      };
    }
    payloadDup.set(key, row.id || "");
  }

  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const now = new Date();
    const nowIso = now.toISOString();
    let saved = 0;

    const dates = [...new Set(parsed.data.map((r) => r.date))];
    const existingByDate = new Map<string, Array<{ id: string; empNo: string }>>();
    for (const day of dates) {
      const snap = await adb.collection(STAFF_STATUS_COLLECTION).where("date", "==", day).limit(500).get();
      existingByDate.set(
        day,
        snap.docs.map((d) => ({
          id: d.id,
          empNo: String((d.data() as Record<string, unknown>).empNo ?? "")
            .trim()
            .toLowerCase(),
        })),
      );
    }
    for (const row of parsed.data) {
      const empKey = row.empNo.trim().toLowerCase();
      const others = (existingByDate.get(row.date) ?? []).filter((e) => e.empNo === empKey && e.id !== (row.id || ""));
      if (others.length) {
        return {
          success: false,
          error: `Emp No / CPR "${row.empNo.trim()}" already has a record for ${row.date}.`,
        };
      }
    }

    const leaveSnap = await adb.collection(STAFF_PLANNED_LEAVE_COLLECTION).limit(500).get();
    const plannedLeave = leaveSnap.docs.map((d) => serializePlannedLeave(d.id, d.data() as Record<string, unknown>));
    for (const row of parsed.data) {
      const onLeave = findPlannedLeaveCoveringDate(plannedLeave, row.empNo, row.date);
      if (onLeave) {
        return {
          success: false,
          error: `${row.empName.trim() || row.empNo.trim()} (Emp No ${row.empNo.trim()}) is already on Planned Annual Leave (${onLeave.startDate} – ${onLeave.endDate}). Do not add them to the absent list.`,
        };
      }
    }

    for (const row of parsed.data) {
      if (row.id) {
        const ref = adb.collection(STAFF_STATUS_COLLECTION).doc(row.id);
        const snap = await ref.get();
        if (!snap.exists) return { success: false, error: `Record ${row.id} was not found` };
        const existing = snap.data() as Record<string, unknown>;
        const createdBy = String(existing.createdBy ?? "");
        if (!canEditStaffStatusEntry(actor, createdBy)) {
          return { success: false, error: "You can only edit records you created (admins may edit any record)." };
        }

        const before = {
          date: String(existing.date ?? ""),
          warehouse: String(existing.warehouse ?? ""),
          empNo: String(existing.empNo ?? ""),
          empName: String(existing.empName ?? ""),
          source: String(existing.source ?? ""),
          reason: String(existing.reason ?? ""),
          remark: String(existing.remark ?? ""),
        };
        const changes = diffStaffStatusFields(before, row);
        if (!changes.length) {
          saved += 1;
          continue;
        }

        const history = appendHistory(parseHistory(existing.history), updatedHistory(nowIso, access.userId, access.name, changes));
        // Ownership fields are never rewritten.
        await ref.update({
          date: row.date,
          warehouse: row.warehouse,
          empNo: row.empNo,
          empName: row.empName,
          source: row.source,
          reason: row.reason,
          remark: row.remark,
          updatedAt: now,
          updatedBy: access.userId,
          updatedByName: access.name,
          history,
        });
      } else {
        if (!canAdd) return { success: false, error: "You do not have permission to add" };
        const history = [createdHistory(nowIso, access.userId, access.name)];
        await adb.collection(STAFF_STATUS_COLLECTION).add({
          date: row.date,
          warehouse: row.warehouse,
          empNo: row.empNo,
          empName: row.empName,
          source: row.source,
          reason: row.reason,
          remark: row.remark,
          createdAt: now,
          updatedAt: now,
          createdBy: access.userId,
          createdByName: access.name,
          updatedBy: access.userId,
          updatedByName: access.name,
          history,
        });
      }
      saved += 1;
    }

    revalidatePath("/dashboard/staff-status");
    return { success: true, saved };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to save" };
  }
}

export async function deleteStaffStatusEntry(id: string): Promise<{ success: true } | { success: false; error: string }> {
  const access = await getAccess();
  if (!access) return { success: false, error: "Not signed in" };
  if (!id.trim()) return { success: false, error: "Missing id" };

  const actor = {
    userId: access.userId,
    isAdmin: access.isAdmin,
    canEditModule: can(access, "staff_status", "edit"),
    canDeleteModule: can(access, "staff_status", "delete"),
  };
  if (!actor.canDeleteModule) return { success: false, error: "You do not have permission to delete" };

  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const ref = adb.collection(STAFF_STATUS_COLLECTION).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return { success: false, error: "Record not found" };
    const createdBy = String((snap.data() as Record<string, unknown>).createdBy ?? "");
    if (!canDeleteStaffStatusEntry(actor, createdBy)) {
      return { success: false, error: "You can only delete records you created (admins may delete any record)." };
    }
    await ref.delete();
    revalidatePath("/dashboard/staff-status");
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to delete" };
  }
}

// —— Manpower configuration (admin write; anyone with view can read effective totals) ——

function parseTotals(raw: unknown): ManpowerTotals {
  const base = emptyManpowerTotals();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  for (const wh of STAFF_STATUS_WAREHOUSES) {
    const n = Number(obj[wh]);
    base[wh] = Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  }
  return base;
}

function serializeSnapshot(id: string, data: Record<string, unknown>): ManpowerSnapshot {
  return {
    id,
    effectiveFrom: String(data.effectiveFrom ?? ""),
    totals: parseTotals(data.totals),
    createdAt: toIso(data.createdAt),
    createdBy: String(data.createdBy ?? ""),
    createdByName: String(data.createdByName ?? ""),
    changes: Array.isArray(data.changes)
      ? data.changes
          .filter((c): c is Record<string, unknown> => !!c && typeof c === "object")
          .map((c) => ({
            warehouse: String(c.warehouse ?? ""),
            from: c.from == null || c.from === "" ? null : Number(c.from),
            to: Number(c.to ?? 0),
          }))
      : undefined,
    thresholds: parseThresholds(data.thresholds),
  };
}

function parseThresholds(raw: unknown): Record<string, ShortageThresholds> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, ShortageThresholds> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const v = value as Record<string, unknown>;
    const normalMin = Number(v.normalMin);
    const warningMin = Number(v.warningMin);
    if (!Number.isFinite(normalMin) || !Number.isFinite(warningMin)) continue;
    out[key] = { normalMin, warningMin };
  }
  return out;
}

export async function getManpowerConfig(asOfDate?: string): Promise<
  | {
      success: true;
      totals: ManpowerTotals;
      effectiveFrom: string | null;
      history: ManpowerSnapshot[];
      thresholds: Record<string, ShortageThresholds>;
    }
  | { success: false; error: string }
> {
  const denied = await actionDenied("staff_status", "view");
  if (denied) return { success: false, error: denied };

  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const currentSnap = await adb.collection(STAFF_MANPOWER_CURRENT).doc("current").get();
    let historySnap;
    try {
      historySnap = await adb.collection(STAFF_MANPOWER_HISTORY).orderBy("effectiveFrom", "desc").limit(100).get();
    } catch {
      historySnap = await adb.collection(STAFF_MANPOWER_HISTORY).limit(100).get();
    }
    const history = historySnap.docs.map((d) => serializeSnapshot(d.id, d.data() as Record<string, unknown>));
    const asOf = asOfDate && ISO_DATE.test(asOfDate) ? asOfDate : null;
    if (asOf) {
      const resolved = resolveManpowerForDate(history, asOf);
      if (resolved) {
        return {
          success: true,
          totals: resolved.totals,
          effectiveFrom: resolved.effectiveFrom,
          history,
          thresholds: resolved.thresholds ?? (currentSnap.exists ? parseThresholds((currentSnap.data() as Record<string, unknown>).thresholds) : {}),
        };
      }
    }
    if (currentSnap.exists) {
      const data = currentSnap.data() as Record<string, unknown>;
      return {
        success: true,
        totals: parseTotals(data.totals),
        effectiveFrom: String(data.effectiveFrom ?? "") || null,
        history,
        thresholds: parseThresholds(data.thresholds),
      };
    }
    return { success: true, totals: emptyManpowerTotals(), effectiveFrom: null, history, thresholds: {} };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to load manpower" };
  }
}

const manpowerSaveSchema = z.object({
  effectiveFrom: z.string().regex(ISO_DATE, "Effective date is required"),
  totals: z.record(z.string(), z.number().int().min(0).max(100000)),
  thresholds: z
    .record(
      z.string(),
      z.object({
        normalMin: z.number().min(0).max(100),
        warningMin: z.number().min(0).max(100),
      }),
    )
    .optional(),
});

/** Admin-only: save location manpower totals with an effective date and history entry. */
export async function saveManpowerConfig(input: {
  effectiveFrom: string;
  totals: ManpowerTotals;
  thresholds?: Record<string, { normalMin: number; warningMin: number }>;
}): Promise<{ success: true } | { success: false; error: string }> {
  const access = await getAccess();
  if (!access) return { success: false, error: "Not signed in" };
  if (!access.isAdmin) return { success: false, error: "Only administrators can configure manpower." };

  const parsed = manpowerSaveSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid manpower" };

  const totals = emptyManpowerTotals();
  for (const wh of STAFF_STATUS_WAREHOUSES) {
    totals[wh] = Math.max(0, Math.floor(Number(parsed.data.totals[wh] ?? 0)));
  }

  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const currentRef = adb.collection(STAFF_MANPOWER_CURRENT).doc("current");
    const prevSnap = await currentRef.get();
    const previous = prevSnap.exists ? parseTotals((prevSnap.data() as Record<string, unknown>).totals) : emptyManpowerTotals();
    const changes = STAFF_STATUS_WAREHOUSES.filter((wh) => previous[wh] !== totals[wh]).map((wh) => ({
      warehouse: wh,
      from: previous[wh] ?? null,
      to: totals[wh],
    }));

    const now = new Date();
    const historyRef = adb.collection(STAFF_MANPOWER_HISTORY).doc();
    const batch = adb.batch();
    batch.set(currentRef, {
      totals,
      thresholds: parsed.data.thresholds ?? {},
      effectiveFrom: parsed.data.effectiveFrom,
      updatedAt: now,
      updatedBy: access.userId,
      updatedByName: access.name,
    });
    batch.set(historyRef, {
      effectiveFrom: parsed.data.effectiveFrom,
      totals,
      thresholds: parsed.data.thresholds ?? {},
      createdAt: now,
      createdBy: access.userId,
      createdByName: access.name,
      changes,
      action: prevSnap.exists ? "UPDATED" : "CREATED",
    });
    await batch.commit();
    revalidatePath("/dashboard/staff-status");
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to save manpower" };
  }
}

// —— Planned annual leave ——

function serializePlannedLeave(id: string, data: Record<string, unknown>): PlannedLeaveRecord {
  return {
    id,
    empNo: String(data.empNo ?? ""),
    empName: String(data.empName ?? ""),
    source: String(data.source ?? ""),
    warehouse: String(data.warehouse ?? ""),
    leaveType: String(data.leaveType ?? "Annual Leave"),
    startDate: String(data.startDate ?? ""),
    endDate: String(data.endDate ?? ""),
    actualReturnDate: data.actualReturnDate ? String(data.actualReturnDate) : null,
    remarks: String(data.remarks ?? ""),
    isCancelled: !!data.isCancelled,
    cancellationReason: String(data.cancellationReason ?? ""),
    cancelledBy: String(data.cancelledBy ?? ""),
    cancelledByName: String(data.cancelledByName ?? ""),
    cancelledAt: toIso(data.cancelledAt),
    archivedAt: toIso(data.archivedAt),
    archivedBy: String(data.archivedBy ?? ""),
    archivedByName: String(data.archivedByName ?? ""),
    createdBy: String(data.createdBy ?? ""),
    createdByName: String(data.createdByName ?? ""),
    createdAt: toIso(data.createdAt),
    updatedBy: String(data.updatedBy ?? data.createdBy ?? ""),
    updatedByName: String(data.updatedByName ?? data.createdByName ?? ""),
    updatedAt: toIso(data.updatedAt),
    history: Array.isArray(data.history)
      ? data.history
          .filter((h): h is Record<string, unknown> => !!h && typeof h === "object")
          .map((h) => {
            const entry: PlannedLeaveRecord["history"][number] = {
              at: String(h.at ?? ""),
              by: String(h.by ?? ""),
              byName: String(h.byName ?? ""),
              action: String(h.action ?? ""),
            };
            if (h.note != null && String(h.note).trim()) entry.note = String(h.note);
            return entry;
          })
      : [],
  };
}

/** Firestore rejects undefined field values — omit optional note when empty. */
function plannedLeaveHistoryForFirestore(
  history: PlannedLeaveRecord["history"],
): Array<{ at: string; by: string; byName: string; action: string; note?: string }> {
  return history.map((h) => {
    const entry: { at: string; by: string; byName: string; action: string; note?: string } = {
      at: h.at,
      by: h.by,
      byName: h.byName,
      action: h.action,
    };
    if (h.note != null && String(h.note).trim()) entry.note = String(h.note);
    return entry;
  });
}

export async function listPlannedLeave(): Promise<{ success: true; records: PlannedLeaveRecord[] } | { success: false; error: string }> {
  const denied = await actionDenied("staff_status", "view");
  if (denied) return { success: false, error: denied };
  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const snap = await adb.collection(STAFF_PLANNED_LEAVE_COLLECTION).limit(500).get();
    const records = snap.docs
      .map((d) => serializePlannedLeave(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.empName.localeCompare(b.empName));
    return { success: true, records };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to load planned leave" };
  }
}

const plannedLeaveSchema = z.object({
  id: z.string().optional(),
  empNo: z.string().trim().min(1).max(80),
  empName: z.string().trim().min(1).max(160),
  source: z.string().trim().max(120).optional(),
  warehouse: z.string().trim().min(1).max(80),
  leaveType: z.string().trim().min(1).max(80).optional(),
  startDate: z.string().regex(ISO_DATE),
  endDate: z.string().regex(ISO_DATE),
  actualReturnDate: z.string().regex(ISO_DATE).nullable().optional(),
  remarks: z.string().trim().max(500).optional(),
});

export async function savePlannedLeave(
  input: PlannedLeaveInput,
): Promise<{ success: true; id: string } | { success: false; error: string }> {
  const access = await getAccess();
  if (!access) return { success: false, error: "Not signed in" };
  const canAdd = can(access, "staff_status", "add");
  const canEditModule = can(access, "staff_status", "edit");
  if (!canAdd && !canEditModule) return { success: false, error: "You do not have permission for this action" };

  const parsed = plannedLeaveSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid leave" };
  if (parsed.data.endDate < parsed.data.startDate) return { success: false, error: "End date cannot be before start date" };
  if (parsed.data.actualReturnDate && parsed.data.actualReturnDate < parsed.data.startDate) {
    return { success: false, error: "Return date cannot be before start date" };
  }

  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const existingSnap = await adb.collection(STAFF_PLANNED_LEAVE_COLLECTION).limit(500).get();
    const existing = existingSnap.docs.map((d) => serializePlannedLeave(d.id, d.data() as Record<string, unknown>));
    const overlap = findOverlappingLeave(
      existing,
      parsed.data.empNo,
      parsed.data.startDate,
      parsed.data.endDate,
      parsed.data.id,
    );
    if (overlap) {
      return {
        success: false,
        error: `Overlaps existing leave for ${overlap.empName} (${overlap.startDate} – ${overlap.endDate}).`,
      };
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const actor = {
      userId: access.userId,
      isAdmin: access.isAdmin,
      canEditModule,
      canDeleteModule: can(access, "staff_status", "delete"),
    };

    if (parsed.data.id) {
      const ref = adb.collection(STAFF_PLANNED_LEAVE_COLLECTION).doc(parsed.data.id);
      const snap = await ref.get();
      if (!snap.exists) return { success: false, error: "Leave record not found" };
      const prev = serializePlannedLeave(snap.id, snap.data() as Record<string, unknown>);
      if (!canEditStaffStatusEntry(actor, prev.createdBy)) {
        return { success: false, error: "You can only edit leave records you created (admins may edit any)." };
      }
      const history = plannedLeaveHistoryForFirestore(
        [
          ...(prev.history ?? []),
          {
            at: nowIso,
            by: access.userId,
            byName: access.name,
            action: "UPDATED",
            note: `Period ${parsed.data.startDate}-${parsed.data.endDate} (${calendarDaysInclusive(parsed.data.startDate, parsed.data.endDate)} days)`,
          },
        ].slice(-40),
      );
      await ref.update({
        empNo: parsed.data.empNo,
        empName: parsed.data.empName,
        source: parsed.data.source ?? prev.source ?? "",
        warehouse: parsed.data.warehouse,
        leaveType: parsed.data.leaveType ?? prev.leaveType ?? "Annual Leave",
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        actualReturnDate: parsed.data.actualReturnDate ?? null,
        remarks: parsed.data.remarks ?? "",
        updatedAt: now,
        updatedBy: access.userId,
        updatedByName: access.name,
        history,
      });
      revalidatePath("/dashboard/staff-status");
      return { success: true, id: parsed.data.id };
    }

    if (!canAdd) return { success: false, error: "You do not have permission to add" };
    const ref = adb.collection(STAFF_PLANNED_LEAVE_COLLECTION).doc();
    await ref.set({
      empNo: parsed.data.empNo,
      empName: parsed.data.empName,
      source: parsed.data.source ?? "",
      warehouse: parsed.data.warehouse,
      leaveType: parsed.data.leaveType ?? "Annual Leave",
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
      actualReturnDate: parsed.data.actualReturnDate ?? null,
      remarks: parsed.data.remarks ?? "",
      isCancelled: false,
      cancellationReason: "",
      cancelledBy: "",
      cancelledByName: "",
      cancelledAt: null,
      archivedAt: null,
      archivedBy: "",
      archivedByName: "",
      createdAt: now,
      createdBy: access.userId,
      createdByName: access.name,
      updatedAt: now,
      updatedBy: access.userId,
      updatedByName: access.name,
      history: [{ at: nowIso, by: access.userId, byName: access.name, action: "CREATED" }],
    });
    revalidatePath("/dashboard/staff-status");
    return { success: true, id: ref.id };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to save leave" };
  }
}

export async function cancelPlannedLeave(
  id: string,
  reason = "",
): Promise<{ success: true } | { success: false; error: string }> {
  const access = await getAccess();
  if (!access) return { success: false, error: "Not signed in" };
  const canDeleteModule = can(access, "staff_status", "delete");
  if (!canDeleteModule) return { success: false, error: "You do not have permission to cancel leave" };

  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const ref = adb.collection(STAFF_PLANNED_LEAVE_COLLECTION).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return { success: false, error: "Leave record not found" };
    const prev = serializePlannedLeave(snap.id, snap.data() as Record<string, unknown>);
    const actor = {
      userId: access.userId,
      isAdmin: access.isAdmin,
      canEditModule: can(access, "staff_status", "edit"),
      canDeleteModule,
    };
    if (!canDeleteStaffStatusEntry(actor, prev.createdBy)) {
      return { success: false, error: "You can only cancel leave records you created (admins may cancel any)." };
    }
    const now = new Date();
    const cancelEntry: PlannedLeaveRecord["history"][number] = {
      at: now.toISOString(),
      by: access.userId,
      byName: access.name,
      action: "CANCELLED",
    };
    if (reason.trim()) cancelEntry.note = reason.trim();
    await ref.update({
      isCancelled: true,
      cancellationReason: reason,
      cancelledBy: access.userId,
      cancelledByName: access.name,
      cancelledAt: now,
      updatedAt: now,
      updatedBy: access.userId,
      updatedByName: access.name,
      history: plannedLeaveHistoryForFirestore([...(prev.history ?? []), cancelEntry].slice(-40)),
    });
    revalidatePath("/dashboard/staff-status");
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to cancel leave" };
  }
}

export async function archivePlannedLeave(
  id: string,
): Promise<{ success: true } | { success: false; error: string }> {
  const access = await getAccess();
  if (!access) return { success: false, error: "Not signed in" };
  const canEditModule = can(access, "staff_status", "edit");
  if (!canEditModule) return { success: false, error: "You do not have permission to archive leave" };

  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const ref = adb.collection(STAFF_PLANNED_LEAVE_COLLECTION).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return { success: false, error: "Leave record not found" };
    const prev = serializePlannedLeave(snap.id, snap.data() as Record<string, unknown>);
    const actor = {
      userId: access.userId,
      isAdmin: access.isAdmin,
      canEditModule,
      canDeleteModule: can(access, "staff_status", "delete"),
    };
    if (!canEditStaffStatusEntry(actor, prev.createdBy)) {
      return { success: false, error: "You can only archive leave records you created (admins may archive any)." };
    }
    if (prev.isCancelled) return { success: false, error: "Cancelled leave cannot be archived." };
    const now = new Date();
    await ref.update({
      archivedAt: now,
      archivedBy: access.userId,
      archivedByName: access.name,
      updatedAt: now,
      updatedBy: access.userId,
      updatedByName: access.name,
      history: plannedLeaveHistoryForFirestore(
        [
          ...(prev.history ?? []),
          { at: now.toISOString(), by: access.userId, byName: access.name, action: "ARCHIVED" },
        ].slice(-40),
      ),
    });
    revalidatePath("/dashboard/staff-status");
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to archive leave" };
  }
}

export async function restorePlannedLeave(
  id: string,
): Promise<{ success: true } | { success: false; error: string }> {
  const access = await getAccess();
  if (!access) return { success: false, error: "Not signed in" };
  if (!access.isAdmin) return { success: false, error: "Only administrators can restore archived leave." };

  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const ref = adb.collection(STAFF_PLANNED_LEAVE_COLLECTION).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return { success: false, error: "Leave record not found" };
    const prev = serializePlannedLeave(snap.id, snap.data() as Record<string, unknown>);
    const now = new Date();
    await ref.update({
      archivedAt: null,
      archivedBy: "",
      archivedByName: "",
      updatedAt: now,
      updatedBy: access.userId,
      updatedByName: access.name,
      history: plannedLeaveHistoryForFirestore(
        [
          ...(prev.history ?? []),
          { at: now.toISOString(), by: access.userId, byName: access.name, action: "RESTORED" },
        ].slice(-40),
      ),
    });
    revalidatePath("/dashboard/staff-status");
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to restore leave" };
  }
}

export type StaffDirectoryPerson = { id: string; employeeNo: string; fullName: string; branch: string };

export async function listStaffDirectory(): Promise<
  { success: true; people: StaffDirectoryPerson[] } | { success: false; error: string }
> {
  const denied = await actionDenied("staff_status", "view");
  if (denied) return { success: false, error: denied };
  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const snap = await adb.collection("Users").limit(1000).get();
    const people = snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          employeeNo: String(data.employeeNo ?? ""),
          fullName: String(data.fullName ?? data.name ?? ""),
          branch: String(data.branch ?? ""),
        };
      })
      .filter((p) => p.employeeNo || p.fullName)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    return { success: true, people };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to load directory" };
  }
}

// —— Staff master (Emp No, Name, week offs) ——

function serializeStaffMaster(id: string, data: Record<string, unknown>): StaffMasterRecord {
  return {
    id,
    empNo: String(data.empNo ?? ""),
    empName: String(data.empName ?? ""),
    weekOff1: String(data.weekOff1 ?? ""),
    weekOff2: String(data.weekOff2 ?? ""),
    createdBy: String(data.createdBy ?? ""),
    createdByName: String(data.createdByName ?? ""),
    createdAt: toIso(data.createdAt),
    updatedBy: String(data.updatedBy ?? data.createdBy ?? ""),
    updatedByName: String(data.updatedByName ?? data.createdByName ?? ""),
    updatedAt: toIso(data.updatedAt),
  };
}

export async function listStaffMaster(): Promise<
  { success: true; records: StaffMasterRecord[] } | { success: false; error: string }
> {
  const denied = await actionDenied("staff_status", "view");
  if (denied) return { success: false, error: denied };
  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const snap = await adb.collection(STAFF_MASTER_COLLECTION).limit(2000).get();
    const records = snap.docs
      .map((d) => serializeStaffMaster(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.empName.localeCompare(b.empName) || a.empNo.localeCompare(b.empNo));
    return { success: true, records };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to load staff master" };
  }
}

const weekOffSchema = z.enum(WEEK_OFF_DAYS);
const staffMasterRowSchema = z.object({
  id: z.string().optional(),
  empNo: z.string().trim().min(1).max(80),
  empName: z.string().trim().min(1).max(160),
  weekOff1: weekOffSchema,
  weekOff2: z.union([weekOffSchema, z.literal("")]).optional(),
});

export async function saveStaffMasterEntries(
  rows: StaffMasterInput[],
): Promise<{ success: true; saved: number } | { success: false; error: string }> {
  const access = await getAccess();
  if (!access) return { success: false, error: "Not signed in" };
  const canAdd = can(access, "staff_status", "add");
  const canEditModule = can(access, "staff_status", "edit");
  if (!canAdd && !canEditModule) return { success: false, error: "You do not have permission for this action" };

  const parsed = z.array(staffMasterRowSchema).min(1).safeParse(rows);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid staff rows" };

  const payloadKeys = new Map<string, number>();
  for (const row of parsed.data) {
    const key = normalizeEmpKey(row.empNo);
    if (payloadKeys.has(key)) {
      return { success: false, error: `Duplicate Emp No / CPR "${row.empNo.trim()}" in the form.` };
    }
    payloadKeys.set(key, 1);
  }

  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const existingSnap = await adb.collection(STAFF_MASTER_COLLECTION).limit(2000).get();
    const existing = existingSnap.docs.map((d) => serializeStaffMaster(d.id, d.data() as Record<string, unknown>));
    const byEmp = new Map(existing.map((r) => [normalizeEmpKey(r.empNo), r]));

    const actor = {
      userId: access.userId,
      isAdmin: access.isAdmin,
      canEditModule,
      canDeleteModule: can(access, "staff_status", "delete"),
    };
    const now = new Date();
    let saved = 0;

    for (const row of parsed.data) {
      const weekOff2 = row.weekOff2?.trim() || "";
      if (weekOff2 && weekOff2 === row.weekOff1) {
        return { success: false, error: `Week off 1 and week off 2 cannot be the same day for ${row.empNo}.` };
      }
      const key = normalizeEmpKey(row.empNo);
      const match = row.id ? existing.find((e) => e.id === row.id) : byEmp.get(key);

      if (match) {
        if (row.id && match.id !== row.id) {
          return { success: false, error: `Emp No / CPR "${row.empNo}" already exists.` };
        }
        if (!row.id && match) {
          // Creating with emp that exists — treat as update of that record if allowed
        }
        if (!canEditStaffStatusEntry(actor, match.createdBy)) {
          return { success: false, error: `You can only edit staff master rows you created (${row.empNo}).` };
        }
        const other = byEmp.get(key);
        if (other && other.id !== match.id) {
          return { success: false, error: `Emp No / CPR "${row.empNo}" already exists.` };
        }
        await adb.collection(STAFF_MASTER_COLLECTION).doc(match.id).update({
          empNo: row.empNo.trim(),
          empName: row.empName.trim(),
          weekOff1: row.weekOff1,
          weekOff2,
          updatedAt: now,
          updatedBy: access.userId,
          updatedByName: access.name,
        });
      } else {
        if (!canAdd) return { success: false, error: "You do not have permission to add" };
        if (byEmp.has(key)) {
          return { success: false, error: `Emp No / CPR "${row.empNo}" already exists.` };
        }
        await adb.collection(STAFF_MASTER_COLLECTION).add({
          empNo: row.empNo.trim(),
          empName: row.empName.trim(),
          weekOff1: row.weekOff1,
          weekOff2,
          createdAt: now,
          createdBy: access.userId,
          createdByName: access.name,
          updatedAt: now,
          updatedBy: access.userId,
          updatedByName: access.name,
        });
      }
      saved += 1;
    }

    revalidatePath("/dashboard/staff-status");
    return { success: true, saved };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to save staff master" };
  }
}

export async function deleteStaffMasterEntry(
  id: string,
): Promise<{ success: true } | { success: false; error: string }> {
  const access = await getAccess();
  if (!access) return { success: false, error: "Not signed in" };
  const canDeleteModule = can(access, "staff_status", "delete");
  if (!canDeleteModule) return { success: false, error: "You do not have permission to delete" };

  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const ref = adb.collection(STAFF_MASTER_COLLECTION).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return { success: false, error: "Staff record not found" };
    const prev = serializeStaffMaster(snap.id, snap.data() as Record<string, unknown>);
    const actor = {
      userId: access.userId,
      isAdmin: access.isAdmin,
      canEditModule: can(access, "staff_status", "edit"),
      canDeleteModule,
    };
    if (!canDeleteStaffStatusEntry(actor, prev.createdBy)) {
      return { success: false, error: "You can only delete staff master rows you created (admins may delete any)." };
    }
    await ref.delete();
    revalidatePath("/dashboard/staff-status");
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to delete staff master" };
  }
}
