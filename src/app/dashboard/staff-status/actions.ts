"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { actionDenied, getAccess } from "@/lib/permissions/server";
import { can } from "@/lib/permissions/resolve";
import { appendHistory, createdHistory, diffStaffStatusFields, updatedHistory } from "@/lib/staff-status/audit";
import { canDeleteStaffStatusEntry, canEditStaffStatusEntry } from "@/lib/staff-status/ownership";
import {
  STAFF_STATUS_COLLECTION,
  STAFF_STATUS_TRACKED_FIELDS,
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

export async function listStaffStatusEntries(date: string): Promise<{ success: true; entries: StaffStatusEntry[] } | { success: false; error: string }> {
  const denied = await actionDenied("staff_status", "view");
  if (denied) return { success: false, error: denied };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { success: false, error: "Invalid date" };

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
