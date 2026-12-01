import { describe, expect, it } from "vitest";
import {
  buildLocationAvailability,
  buildManpowerDashboard,
  countUnavailable,
  resolveManpowerForDate,
} from "@/lib/staff-status/manpower";
import type { StaffStatusEntry } from "@/lib/staff-status/types";

function entry(partial: Partial<StaffStatusEntry> & Pick<StaffStatusEntry, "id" | "warehouse" | "empNo">): StaffStatusEntry {
  return {
    date: "2026-12-01",
    empName: partial.empName || "Worker",
    source: "",
    reason: "Absent",
    remark: "",
    createdAt: null,
    updatedAt: null,
    createdBy: "u1",
    createdByName: "Alice",
    updatedBy: "u1",
    updatedByName: "Alice",
    history: [],
    ...partial,
  };
}

describe("manpower availability", () => {
  it("counts unique employees once per location/date", () => {
    const rows = [
      entry({ id: "1", warehouse: "CPD", empNo: "10" }),
      entry({ id: "2", warehouse: "CPD", empNo: "10", reason: "Sick leave" }),
      entry({ id: "3", warehouse: "CPD", empNo: "11" }),
      entry({ id: "4", warehouse: "Tubli", empNo: "10" }),
    ];
    expect(countUnavailable(rows, "2026-12-01", "CPD").count).toBe(2);
    expect(countUnavailable(rows, "2026-12-01", "Tubli").count).toBe(1);
  });

  it("computes availability and flags over-capacity", () => {
    const ok = buildLocationAvailability("CPD", 40, 5);
    expect(ok.available).toBe(35);
    expect(ok.availabilityPct).toBe(87.5);
    expect(ok.absencePct).toBe(12.5);
    expect(ok.displayValue).toBe("40 / 5");
    expect(ok.overCapacity).toBe(false);

    const over = buildLocationAvailability("CPD", 6, 8);
    expect(over.available).toBe(0);
    expect(over.overCapacity).toBe(true);

    const missing = buildLocationAvailability("CPD", null, 2);
    expect(missing.configured).toBe(false);
    expect(missing.availabilityPct).toBeNull();
    expect(missing.displayValue).toBe("Not configured");
  });

  it("builds overall from sum of totals, not average of percentages", () => {
    const rows = [
      entry({ id: "1", warehouse: "CPD", empNo: "1" }),
      entry({ id: "2", warehouse: "CPD", empNo: "2" }),
      entry({ id: "3", warehouse: "Tubli", empNo: "3" }),
    ];
    const dash = buildManpowerDashboard("2026-12-01", rows, { CPD: 40, Tubli: 35, Manama: 6 });
    expect(dash.locations.find((l) => l.warehouse === "CPD")?.unavailable).toBe(2);
    expect(dash.locations.find((l) => l.warehouse === "Manama")?.unavailable).toBe(0);
    expect(dash.overall.totalManpower).toBe(81);
    expect(dash.overall.unavailable).toBe(3);
    expect(dash.overall.available).toBe(78);
    expect(dash.overall.availabilityPct).toBe(96.3);
  });

  it("resolves historical manpower by effective date", () => {
    const history = [
      { id: "a", effectiveFrom: "2026-11-01", totals: { Tubli: 30, CPD: 40, Manama: 6 }, createdAt: "t1", createdBy: "a", createdByName: "A" },
      { id: "b", effectiveFrom: "2026-12-01", totals: { Tubli: 35, CPD: 40, Manama: 6 }, createdAt: "t2", createdBy: "a", createdByName: "A" },
    ];
    expect(resolveManpowerForDate(history, "2026-11-15")?.totals.Tubli).toBe(30);
    expect(resolveManpowerForDate(history, "2026-12-01")?.totals.Tubli).toBe(35);
    expect(resolveManpowerForDate(history, "2026-10-01")).toBeNull();
  });
});
