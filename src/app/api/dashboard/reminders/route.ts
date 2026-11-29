export const runtime = "nodejs";
import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { getCurrentUserPermissions, hasPermission, isAdmin } from "@/lib/server-permissions";
import type { DashboardReminderItem } from "@/lib/types";
import { daysUntilExpiry } from "@/lib/dashboard/snapshot";

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof (value as any)?.toDate === "function") {
    try {
      return (value as any).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

function pushUnique(
  map: Map<string, DashboardReminderItem>,
  item: DashboardReminderItem,
) {
  const existing = map.get(item.id);
  if (!existing || item.daysRemaining < existing.daysRemaining) {
    map.set(item.id, item);
  }
}

export async function GET() {
  try {
    const { ok, role, permissions } = await getCurrentUserPermissions();
    const canView =
      ok &&
      (isAdmin(role) ||
        hasPermission(permissions, "dashboard", "view") ||
        hasPermission(permissions, "maintenance", "view") ||
        hasPermission(permissions, "licenses", "view"));
    if (!canView) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const adb = await getAdminDb();
    const items = new Map<string, DashboardReminderItem>();

    const [vehiclesSnap, mhesSnap, gatepassesSnap, licensesSnap] = await Promise.all([
      adb.collection("vehicles").get().catch(() => null),
      adb.collection("mhes").get().catch(() => null),
      adb.collection("gatepasses").get().catch(() => null),
      adb.collection("licenses").get().catch(() => null),
    ]);

    vehiclesSnap?.docs.forEach((doc) => {
      const data = doc.data() || {};
      const name = String(data.plateNo || data.vehicleType || data.make || doc.id);
      const fields: Array<{ detail: string; date: string | null }> = [
        { detail: "Registration expiry", date: toIso(data.registrationExpiry) },
        { detail: "Insurance expiry", date: toIso(data.insuranceExpiry) },
        { detail: "Next service due", date: toIso(data.nextServiceDueDate) },
      ];
      for (const field of fields) {
        if (!field.date) continue;
        const days = daysUntilExpiry(field.date);
        if (days > 30) continue;
        pushUnique(items, {
          id: `vehicle-${doc.id}-${field.detail}`,
          category: "Vehicle",
          name,
          detail: field.detail,
          expiryDate: field.date,
          daysRemaining: days,
          href: "/dashboard/maintenance",
        });
      }
    });

    mhesSnap?.docs.forEach((doc) => {
      const data = doc.data() || {};
      const name = String(data.equipmentInfo || data.assetTag || doc.id);
      const fields: Array<{ detail: string; date: string | null }> = [
        { detail: "Certification expiry", date: toIso(data?.certification?.expiry) },
        { detail: "Next maintenance due", date: toIso(data.nextMaintenanceDueDate || data.maintenanceDueDate) },
        { detail: "Inspection due", date: toIso(data.inspectionDueDate || data.nextInspectionDate) },
      ];
      for (const field of fields) {
        if (!field.date) continue;
        const days = daysUntilExpiry(field.date);
        if (days > 30) continue;
        pushUnique(items, {
          id: `mhe-${doc.id}-${field.detail}`,
          category: "MHE",
          name,
          detail: field.detail,
          expiryDate: field.date,
          daysRemaining: days,
          href: "/dashboard/maintenance",
        });
      }
    });

    gatepassesSnap?.docs.forEach((doc) => {
      const data = doc.data() || {};
      const expiry = toIso(data.expiryDate);
      if (!expiry) return;
      const days = daysUntilExpiry(expiry);
      if (days > 30) return;
      pushUnique(items, {
        id: `gatepass-${doc.id}`,
        category: "Gate Pass",
        name: String(data.passNumber || data.customerName || doc.id),
        detail: days < 0 ? "Expired / renewal pending" : "Gate pass expiry",
        expiryDate: expiry,
        daysRemaining: days,
        href: "/dashboard/maintenance",
      });
    });

    licensesSnap?.docs.forEach((doc) => {
      const data = doc.data() || {};
      const expiry = toIso(data.expiryDate);
      if (!expiry) return;
      const days = daysUntilExpiry(expiry);
      if (days > 30) return;
      pushUnique(items, {
        id: `license-${doc.id}`,
        category: "Driving Licence",
        name: String(data.licenseNumber || data.driverName || doc.id),
        detail: String(data.vehicleType || "Driving licence expiry"),
        expiryDate: expiry,
        daysRemaining: days,
        href: "/dashboard/driver-license",
      });
    });

    const reminders = Array.from(items.values()).sort((a, b) => {
      if (a.daysRemaining !== b.daysRemaining) return a.daysRemaining - b.daysRemaining;
      return a.name.localeCompare(b.name);
    });

    return NextResponse.json({ success: true, items: reminders });
  } catch (error: any) {
    console.error("GET /api/dashboard/reminders", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Server error" },
      { status: 500 },
    );
  }
}
