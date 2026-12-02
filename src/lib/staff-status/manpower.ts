import { plannedLeaveEmpNosOnDate, type PlannedLeaveRecord } from "./planned-leave";
import { STAFF_STATUS_WAREHOUSES, type StaffStatusEntry, type StaffStatusWarehouse } from "./types";

export const STAFF_MANPOWER_CURRENT = "staffManpowerCurrent";
export const STAFF_MANPOWER_HISTORY = "staffManpowerHistory";

export const AVAILABLE_COLOR = "#29966B";
export const UNPLANNED_COLOR = "#E45B58";
export const PLANNED_COLOR = "#3984E8";
/** @deprecated use UNPLANNED_COLOR */
export const UNAVAILABLE_COLOR = UNPLANNED_COLOR;

export type ManpowerTotals = Record<string, number>;

export type ShortageThresholds = {
  /** Availability % at or above = normal (default 80). */
  normalMin: number;
  /** Availability % at or above = warning band lower bound (default 60). */
  warningMin: number;
};

export const DEFAULT_SHORTAGE_THRESHOLDS: ShortageThresholds = { normalMin: 80, warningMin: 60 };

export type ManpowerSnapshot = {
  id: string;
  effectiveFrom: string;
  totals: ManpowerTotals;
  createdAt: string | null;
  createdBy: string;
  createdByName: string;
  changes?: { warehouse: string; from: number | null; to: number }[];
  thresholds?: Record<string, ShortageThresholds>;
};

export type LocationAvailability = {
  warehouse: string;
  totalManpower: number | null;
  /** Unplanned absences not already on planned leave. */
  unplannedAbsence: number;
  plannedLeave: number;
  unavailable: number;
  available: number | null;
  availabilityPct: number | null;
  unplannedPct: number | null;
  plannedPct: number | null;
  /** @deprecated alias of unplannedPct + plannedPct combined share */
  absencePct: number | null;
  configured: boolean;
  overCapacity: boolean;
  displayValue: string;
  uniqueEmpNos: string[];
  unplannedEmpNos: string[];
  plannedEmpNos: string[];
  overlapEmpNos: string[];
  shortageLevel: "normal" | "warning" | "critical" | "unknown";
  staffNeededForNormal: number | null;
};

export type ManpowerDashboard = {
  date: string;
  locations: LocationAvailability[];
  overall: LocationAvailability;
};

export type ForecastDay = {
  date: string;
  totalManpower: number | null;
  plannedLeave: number;
  available: number | null;
  availabilityPct: number | null;
  shortageLevel: "normal" | "warning" | "critical" | "unknown";
};

export function emptyManpowerTotals(): ManpowerTotals {
  const totals: ManpowerTotals = {};
  for (const wh of STAFF_STATUS_WAREHOUSES) totals[wh] = 0;
  return totals;
}

export function resolveManpowerForDate(history: ManpowerSnapshot[], asOfDate: string): ManpowerSnapshot | null {
  const eligible = history
    .filter((h) => h.effectiveFrom && h.effectiveFrom <= asOfDate)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || (b.createdAt || "").localeCompare(a.createdAt || ""));
  return eligible[0] ?? null;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function countUnavailable(
  entries: StaffStatusEntry[],
  date: string,
  warehouse: string,
): { count: number; empNos: string[] } {
  const seen = new Set<string>();
  for (const e of entries) {
    if (e.date !== date) continue;
    if (e.warehouse !== warehouse) continue;
    const key = (e.empNo || e.id).trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
  }
  return { count: seen.size, empNos: [...seen] };
}

function shortageLevel(
  availabilityPct: number | null,
  thresholds: ShortageThresholds,
): LocationAvailability["shortageLevel"] {
  if (availabilityPct == null) return "unknown";
  if (availabilityPct >= thresholds.normalMin) return "normal";
  if (availabilityPct >= thresholds.warningMin) return "warning";
  return "critical";
}

function staffNeeded(total: number, available: number, thresholds: ShortageThresholds): number {
  const need = Math.ceil((thresholds.normalMin / 100) * total) - available;
  return Math.max(0, need);
}

export function buildLocationAvailability(
  warehouse: string,
  totalManpower: number | null | undefined,
  unplannedAbsence: number,
  plannedLeave: number,
  opts?: {
    unplannedEmpNos?: string[];
    plannedEmpNos?: string[];
    overlapEmpNos?: string[];
    thresholds?: ShortageThresholds;
  },
): LocationAvailability {
  const thresholds = opts?.thresholds ?? DEFAULT_SHORTAGE_THRESHOLDS;
  const unplanned = Math.max(0, unplannedAbsence);
  const planned = Math.max(0, plannedLeave);
  const unavailable = unplanned + planned;
  const configured = totalManpower != null && totalManpower > 0;

  if (!configured) {
    return {
      warehouse,
      totalManpower: totalManpower ?? null,
      unplannedAbsence: unplanned,
      plannedLeave: planned,
      unavailable,
      available: null,
      availabilityPct: null,
      unplannedPct: null,
      plannedPct: null,
      absencePct: null,
      configured: false,
      overCapacity: unavailable > 0 && (totalManpower == null || totalManpower <= 0),
      displayValue: "Not configured",
      uniqueEmpNos: [...(opts?.unplannedEmpNos ?? []), ...(opts?.plannedEmpNos ?? [])],
      unplannedEmpNos: opts?.unplannedEmpNos ?? [],
      plannedEmpNos: opts?.plannedEmpNos ?? [],
      overlapEmpNos: opts?.overlapEmpNos ?? [],
      shortageLevel: "unknown",
      staffNeededForNormal: null,
    };
  }

  const total = Math.max(0, Math.floor(totalManpower!));
  const available = Math.max(0, total - unavailable);
  const overCapacity = unavailable > total;
  const availabilityPct = round1((available / total) * 100);
  const unplannedPct = round1((unplanned / total) * 100);
  const plannedPct = round1((planned / total) * 100);

  return {
    warehouse,
    totalManpower: total,
    unplannedAbsence: unplanned,
    plannedLeave: planned,
    unavailable,
    available,
    availabilityPct,
    unplannedPct,
    plannedPct,
    absencePct: round1((unavailable / total) * 100),
    configured: true,
    overCapacity,
    displayValue: `${total} / ${unavailable}`,
    uniqueEmpNos: [...(opts?.unplannedEmpNos ?? []), ...(opts?.plannedEmpNos ?? [])],
    unplannedEmpNos: opts?.unplannedEmpNos ?? [],
    plannedEmpNos: opts?.plannedEmpNos ?? [],
    overlapEmpNos: opts?.overlapEmpNos ?? [],
    shortageLevel: shortageLevel(availabilityPct, thresholds),
    staffNeededForNormal: staffNeeded(total, available, thresholds),
  };
}

/**
 * Central manpower calculation: planned leave first, then unplanned absences
 * excluding anyone already on planned leave (never double-count).
 */
export function buildManpowerDashboard(
  date: string,
  entries: StaffStatusEntry[],
  totals: ManpowerTotals | null | undefined,
  options?: {
    warehouseFilter?: string;
    plannedLeave?: PlannedLeaveRecord[];
    thresholdsByLocation?: Record<string, ShortageThresholds>;
  },
): ManpowerDashboard {
  const plannedLeave = options?.plannedLeave ?? [];
  const warehouseFilter = options?.warehouseFilter;
  const warehouses = warehouseFilter
    ? STAFF_STATUS_WAREHOUSES.filter((w) => w === warehouseFilter)
    : [...STAFF_STATUS_WAREHOUSES];

  const locations = warehouses.map((wh) => {
    const plannedEmpNos = plannedLeaveEmpNosOnDate(plannedLeave, date, wh);
    const plannedSet = new Set(plannedEmpNos);
    const { empNos: absentEmpNos } = countUnavailable(entries, date, wh);
    const overlap = absentEmpNos.filter((e) => plannedSet.has(e));
    const unplannedEmpNos = absentEmpNos.filter((e) => !plannedSet.has(e));
    const total = totals && typeof totals[wh] === "number" ? totals[wh] : null;
    const thresholds = options?.thresholdsByLocation?.[wh] ?? DEFAULT_SHORTAGE_THRESHOLDS;
    return buildLocationAvailability(wh, total, unplannedEmpNos.length, plannedEmpNos.length, {
      unplannedEmpNos,
      plannedEmpNos,
      overlapEmpNos: overlap,
      thresholds,
    });
  });

  let sumTotal = 0;
  let sumUnplanned = 0;
  let sumPlanned = 0;
  let anyConfigured = false;
  for (const loc of locations) {
    if (loc.configured && loc.totalManpower != null) {
      anyConfigured = true;
      sumTotal += loc.totalManpower;
      sumUnplanned += loc.unplannedAbsence;
      sumPlanned += loc.plannedLeave;
    } else {
      sumUnplanned += loc.unplannedAbsence;
      sumPlanned += loc.plannedLeave;
    }
  }

  const overall = buildLocationAvailability(
    "Overall Manpower",
    anyConfigured ? sumTotal : null,
    sumUnplanned,
    sumPlanned,
  );

  return { date, locations, overall };
}

/** Forecast uses planned leave only (does not project today's sick leave forward). */
export function buildManpowerForecast(
  fromDate: string,
  days: number,
  totals: ManpowerTotals | null | undefined,
  plannedLeave: PlannedLeaveRecord[],
  warehouseFilter?: string,
  thresholdsByLocation?: Record<string, ShortageThresholds>,
): { warehouse: string; days: ForecastDay[] }[] {
  const warehouses = warehouseFilter
    ? STAFF_STATUS_WAREHOUSES.filter((w) => w === warehouseFilter)
    : [...STAFF_STATUS_WAREHOUSES];

  return warehouses.map((wh) => {
    const total = totals && typeof totals[wh] === "number" ? totals[wh] : null;
    const thresholds = thresholdsByLocation?.[wh] ?? DEFAULT_SHORTAGE_THRESHOLDS;
    const series: ForecastDay[] = [];
    for (let i = 0; i < days; i++) {
      const date = (() => {
        const [y, m, d] = fromDate.split("-").map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d));
        dt.setUTCDate(dt.getUTCDate() + i);
        return dt.toISOString().slice(0, 10);
      })();
      const planned = plannedLeaveEmpNosOnDate(plannedLeave, date, wh).length;
      if (total == null || total <= 0) {
        series.push({
          date,
          totalManpower: total,
          plannedLeave: planned,
          available: null,
          availabilityPct: null,
          shortageLevel: "unknown",
        });
      } else {
        const available = Math.max(0, total - planned);
        const availabilityPct = round1((available / total) * 100);
        series.push({
          date,
          totalManpower: total,
          plannedLeave: planned,
          available,
          availabilityPct,
          shortageLevel: shortageLevel(availabilityPct, thresholds),
        });
      }
    }
    return { warehouse: wh, days: series };
  });
}

export function isStaffStatusWarehouse(value: string): value is StaffStatusWarehouse {
  return (STAFF_STATUS_WAREHOUSES as readonly string[]).includes(value);
}
