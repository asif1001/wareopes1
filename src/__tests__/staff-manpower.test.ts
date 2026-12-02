import { describe, expect, it } from "vitest";
import {
  buildLocationAvailability,
  buildManpowerDashboard,
  buildManpowerForecast,
  countUnavailable,
  resolveManpowerForDate,
} from "@/lib/staff-status/manpower";
import type { PlannedLeaveRecord } from "@/lib/staff-status/planned-leave";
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

function leave(
  partial: Partial<PlannedLeaveRecord> & Pick<PlannedLeaveRecord, "id" | "empNo" | "warehouse" | "startDate" | "endDate">,
): PlannedLeaveRecord {
  return {
    empName: partial.empName || "Worker",
    source: "",
    leaveType: "Annual Leave",
    actualReturnDate: null,
    remarks: "",
    isCancelled: false,
    cancellationReason: "",
    cancelledBy: "",
    cancelledByName: "",
    cancelledAt: null,
    archivedAt: null,
    archivedBy: "",
    archivedByName: "",
    createdBy: "u1",
    createdByName: "Alice",
    createdAt: null,
    updatedBy: "u1",
    updatedByName: "Alice",
    updatedAt: null,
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

  it("computes availability with planned and unplanned segments", () => {
    const ok = buildLocationAvailability("CPD", 40, 5, 7);
    expect(ok.available).toBe(28);
    expect(ok.availabilityPct).toBe(70);
    expect(ok.unplannedAbsence).toBe(5);
    expect(ok.plannedLeave).toBe(7);
    expect(ok.unavailable).toBe(12);
    expect(ok.unplannedPct).toBe(12.5);
    expect(ok.plannedPct).toBe(17.5);
    expect(ok.displayValue).toBe("40 / 12");
    expect(ok.overCapacity).toBe(false);

    const over = buildLocationAvailability("CPD", 6, 8, 0);
    expect(over.available).toBe(0);
    expect(over.overCapacity).toBe(true);

    const missing = buildLocationAvailability("CPD", null, 2, 0);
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

  it("counts planned leave and does not double-count overlap with unplanned", () => {
    const rows = [
      entry({ id: "1", warehouse: "CPD", empNo: "10", reason: "Sick leave" }),
      entry({ id: "2", warehouse: "CPD", empNo: "11", reason: "Absent" }),
    ];
    const planned = [
      leave({ id: "pl1", empNo: "10", warehouse: "CPD", startDate: "2026-12-01", endDate: "2026-12-10" }),
      leave({ id: "pl2", empNo: "12", warehouse: "CPD", startDate: "2026-12-01", endDate: "2026-12-05" }),
    ];
    const dash = buildManpowerDashboard("2026-12-01", rows, { CPD: 40, Tubli: 0, Manama: 0 }, { plannedLeave: planned });
    const cpd = dash.locations.find((l) => l.warehouse === "CPD")!;
    expect(cpd.plannedLeave).toBe(2); // 10 and 12
    expect(cpd.unplannedAbsence).toBe(1); // 11 only; 10 overlapped
    expect(cpd.overlapEmpNos).toContain("10");
    expect(cpd.unavailable).toBe(3);
    expect(cpd.available).toBe(37);
  });

  it("excludes upcoming and cancelled leave from today's unavailable", () => {
    const planned = [
      leave({ id: "pl1", empNo: "1", warehouse: "CPD", startDate: "2026-12-10", endDate: "2026-12-20" }),
      leave({ id: "pl2", empNo: "2", warehouse: "CPD", startDate: "2026-11-01", endDate: "2026-11-05", isCancelled: true }),
      leave({ id: "pl3", empNo: "3", warehouse: "CPD", startDate: "2026-11-20", endDate: "2026-11-28" }),
    ];
    const dash = buildManpowerDashboard("2026-12-01", [], { CPD: 40 }, { plannedLeave: planned });
    const cpd = dash.locations.find((l) => l.warehouse === "CPD")!;
    expect(cpd.plannedLeave).toBe(0);
    expect(cpd.available).toBe(40);
  });

  it("respects early return via actualReturnDate", () => {
    const planned = [
      leave({
        id: "pl1",
        empNo: "1",
        warehouse: "CPD",
        startDate: "2026-12-01",
        endDate: "2026-12-20",
        actualReturnDate: "2026-12-05",
      }),
    ];
    const onLeave = buildManpowerDashboard("2026-12-04", [], { CPD: 40 }, { plannedLeave: planned });
    expect(onLeave.locations.find((l) => l.warehouse === "CPD")?.plannedLeave).toBe(1);
    const returned = buildManpowerDashboard("2026-12-05", [], { CPD: 40 }, { plannedLeave: planned });
    expect(returned.locations.find((l) => l.warehouse === "CPD")?.plannedLeave).toBe(0);
  });

  it("forecasts expected availability from planned leave only", () => {
    const planned = [
      leave({ id: "pl1", empNo: "1", warehouse: "CPD", startDate: "2026-12-02", endDate: "2026-12-04" }),
      leave({ id: "pl2", empNo: "2", warehouse: "CPD", startDate: "2026-12-03", endDate: "2026-12-03" }),
    ];
    const series = buildManpowerForecast("2026-12-01", 4, { CPD: 40 }, planned, "CPD");
    const days = series[0].days;
    expect(days[0].plannedLeave).toBe(0); // Dec 1
    expect(days[0].available).toBe(40);
    expect(days[1].plannedLeave).toBe(1); // Dec 2
    expect(days[2].plannedLeave).toBe(2); // Dec 3
    expect(days[3].plannedLeave).toBe(1); // Dec 4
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
