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
} from "@/lib/staff-status/manpower";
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

  try {
    const { getAdminDb } = await import("@/lib/firebase/admin");
    const adb = await getAdminDb();
    const now = new Date();
    const nowIso = now.toISOString();
    let saved = 0;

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
  };
}

export async function getManpowerConfig(asOfDate?: string): Promise<
  | { success: true; totals: ManpowerTotals; effectiveFrom: string | null; history: ManpowerSnapshot[] }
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
        return { success: true, totals: resolved.totals, effectiveFrom: resolved.effectiveFrom, history };
      }
    }
    if (currentSnap.exists) {
      const data = currentSnap.data() as Record<string, unknown>;
      return {
        success: true,
        totals: parseTotals(data.totals),
        effectiveFrom: String(data.effectiveFrom ?? "") || null,
        history,
      };
    }
    return { success: true, totals: emptyManpowerTotals(), effectiveFrom: null, history };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to load manpower" };
  }
}

const manpowerSaveSchema = z.object({
  effectiveFrom: z.string().regex(ISO_DATE, "Effective date is required"),
  totals: z.record(z.string(), z.number().int().min(0).max(100000)),
});

/** Admin-only: save location manpower totals with an effective date and history entry. */
export async function saveManpowerConfig(input: {
  effectiveFrom: string;
  totals: ManpowerTotals;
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
      effectiveFrom: parsed.data.effectiveFrom,
      updatedAt: now,
      updatedBy: access.userId,
      updatedByName: access.name,
    });
    batch.set(historyRef, {
      effectiveFrom: parsed.data.effectiveFrom,
      totals,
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
