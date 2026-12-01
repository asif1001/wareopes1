import { STAFF_STATUS_WAREHOUSES, type StaffStatusEntry, type StaffStatusWarehouse } from "./types";

export const STAFF_MANPOWER_CURRENT = "staffManpowerCurrent";
export const STAFF_MANPOWER_HISTORY = "staffManpowerHistory";

export const AVAILABLE_COLOR = "#29966B";
export const UNAVAILABLE_COLOR = "#E76B65";

export type ManpowerTotals = Record<string, number>;

export type ManpowerSnapshot = {
  id: string;
  effectiveFrom: string;
  totals: ManpowerTotals;
  createdAt: string | null;
  createdBy: string;
  createdByName: string;
  changes?: { warehouse: string; from: number | null; to: number }[];
};

export type LocationAvailability = {
  warehouse: string;
  totalManpower: number | null;
  unavailable: number;
  available: number | null;
  availabilityPct: number | null;
  absencePct: number | null;
  configured: boolean;
  overCapacity: boolean;
  displayValue: string;
  uniqueEmpNos: string[];
};

export type ManpowerDashboard = {
  date: string;
  locations: LocationAvailability[];
  overall: LocationAvailability;
};

export function emptyManpowerTotals(): ManpowerTotals {
  const totals: ManpowerTotals = {};
  for (const wh of STAFF_STATUS_WAREHOUSES) totals[wh] = 0;
  return totals;
}

/** Latest snapshot with effectiveFrom <= asOfDate. */
export function resolveManpowerForDate(history: ManpowerSnapshot[], asOfDate: string): ManpowerSnapshot | null {
  const eligible = history
    .filter((h) => h.effectiveFrom && h.effectiveFrom <= asOfDate)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || (b.createdAt || "").localeCompare(a.createdAt || ""));
  return eligible[0] ?? null;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Unique employees unavailable at a location on a single date (all reasons count as unavailable). */
export function countUnavailable(
  entries: StaffStatusEntry[],
  date: string,
  warehouse: string,
  reasonFilter?: string,
): { count: number; empNos: string[] } {
  const seen = new Set<string>();
  for (const e of entries) {
    if (e.date !== date) continue;
    if (e.warehouse !== warehouse) continue;
    // Reason filter only affects detail lists — availability always uses every absence.
    void reasonFilter;
    const key = (e.empNo || e.id).trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
  }
  return { count: seen.size, empNos: [...seen] };
}

export function buildLocationAvailability(
  warehouse: string,
  totalManpower: number | null | undefined,
  unavailable: number,
  empNos: string[] = [],
): LocationAvailability {
  const configured = totalManpower != null && totalManpower > 0;
  if (!configured) {
    return {
      warehouse,
      totalManpower: totalManpower ?? null,
      unavailable,
      available: null,
      availabilityPct: null,
      absencePct: null,
      configured: false,
      overCapacity: unavailable > 0 && (totalManpower == null || totalManpower <= 0),
      displayValue: "Not configured",
      uniqueEmpNos: empNos,
    };
  }
  const total = Math.max(0, Math.floor(totalManpower!));
  const unavail = Math.max(0, unavailable);
  const available = Math.max(0, total - unavail);
  const overCapacity = unavail > total;
  return {
    warehouse,
    totalManpower: total,
    unavailable: unavail,
    available,
    availabilityPct: round1((available / total) * 100),
    absencePct: round1((unavail / total) * 100),
    configured: true,
    overCapacity,
    displayValue: `${total} / ${unavail}`,
    uniqueEmpNos: empNos,
  };
}

export function buildManpowerDashboard(
  date: string,
  entries: StaffStatusEntry[],
  totals: ManpowerTotals | null | undefined,
  warehouseFilter?: string,
): ManpowerDashboard {
  const warehouses = warehouseFilter
    ? STAFF_STATUS_WAREHOUSES.filter((w) => w === warehouseFilter)
    : [...STAFF_STATUS_WAREHOUSES];

  const locations = warehouses.map((wh) => {
    const { count, empNos } = countUnavailable(entries, date, wh);
    const total = totals && typeof totals[wh] === "number" ? totals[wh] : null;
    return buildLocationAvailability(wh, total, count, empNos);
  });

  let sumTotal = 0;
  let sumUnavail = 0;
  let anyConfigured = false;
  for (const loc of locations) {
    if (loc.configured && loc.totalManpower != null) {
      anyConfigured = true;
      sumTotal += loc.totalManpower;
      sumUnavail += loc.unavailable;
    } else {
      sumUnavail += loc.unavailable;
    }
  }

  const overall = anyConfigured
    ? buildLocationAvailability("Overall Manpower", sumTotal, sumUnavail)
    : {
        ...buildLocationAvailability("Overall Manpower", null, sumUnavail),
        warehouse: "Overall Manpower",
      };

  return { date, locations, overall };
}

export function isStaffStatusWarehouse(value: string): value is StaffStatusWarehouse {
  return (STAFF_STATUS_WAREHOUSES as readonly string[]).includes(value);
}
