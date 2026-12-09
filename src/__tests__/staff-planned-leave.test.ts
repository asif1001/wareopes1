import { describe, expect, it } from "vitest";
import {
  autoArchiveDate,
  calendarDaysInclusive,
  expectedReturnDate,
  findOverlappingLeave,
  plannedLeaveDailyRows,
  plannedLeaveStatus,
  remainingLeaveDays,
  type PlannedLeaveRecord,
} from "@/lib/staff-status/planned-leave";

function leave(
  partial: Partial<PlannedLeaveRecord> & Pick<PlannedLeaveRecord, "id" | "empNo" | "startDate" | "endDate">,
): PlannedLeaveRecord {
  return {
    empName: "Sample",
    source: "CPD Ops",
    warehouse: "CPD",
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

describe("planned leave status and archive lifecycle", () => {
  it("includes start and end dates in calendar days", () => {
    expect(calendarDaysInclusive("2026-12-01", "2027-01-02")).toBe(33);
  });

  it("derives status from dates without manual updates", () => {
    const r = leave({ id: "1", empNo: "12345", startDate: "2026-12-01", endDate: "2027-01-02" });
    expect(plannedLeaveStatus(r, "2026-11-30")).toBe("Upcoming");
    expect(plannedLeaveStatus(r, "2026-12-01")).toBe("On Vacation");
    expect(plannedLeaveStatus(r, "2027-01-02")).toBe("On Vacation");
    expect(plannedLeaveStatus(r, "2027-01-03")).toBe("Completed");
    expect(expectedReturnDate(r)).toBe("2027-01-03");
  });

  it("auto-archives after seven completed visibility days", () => {
    const r = leave({ id: "1", empNo: "1", startDate: "2026-12-01", endDate: "2027-01-02" });
    expect(autoArchiveDate(r)).toBe("2027-01-10");
    expect(plannedLeaveStatus(r, "2027-01-09")).toBe("Completed");
    expect(plannedLeaveStatus(r, "2027-01-10")).toBe("Archived");
  });

  it("hides completed leave from the default vacation list", async () => {
    const { isDefaultVacationView } = await import("@/lib/staff-status/planned-leave");
    const upcoming = leave({ id: "1", empNo: "1", startDate: "2027-02-01", endDate: "2027-02-10" });
    const onVac = leave({ id: "2", empNo: "2", startDate: "2026-12-01", endDate: "2027-01-02" });
    const done = leave({ id: "3", empNo: "3", startDate: "2026-11-01", endDate: "2026-11-10" });
    expect(isDefaultVacationView(upcoming, "2026-12-15")).toBe(true);
    expect(isDefaultVacationView(onVac, "2026-12-15")).toBe(true);
    expect(isDefaultVacationView(done, "2026-12-15")).toBe(false);
  });

  it("builds dynamic daily rows only while on vacation", () => {
    const records = [leave({ id: "1", empNo: "12345", empName: "XYZ", startDate: "2026-12-01", endDate: "2027-01-02" })];
    expect(plannedLeaveDailyRows(records, "2026-11-30")).toHaveLength(0);
    const on = plannedLeaveDailyRows(records, "2026-12-01");
    expect(on).toHaveLength(1);
    expect(on[0].reason).toBe("Planned Annual Leave");
    expect(on[0].source).toBe("Automatic - Vacation Plan");
    expect(plannedLeaveDailyRows(records, "2027-01-03")).toHaveLength(0);
  });

  it("marks cancelled leave and excludes from remaining days", () => {
    const r = leave({ id: "1", empNo: "1", startDate: "2026-12-10", endDate: "2026-12-20", isCancelled: true });
    expect(plannedLeaveStatus(r, "2026-12-12")).toBe("Cancelled");
    expect(remainingLeaveDays(r, "2026-12-12")).toBe(0);
  });

  it("prevents overlapping leave for the same employee", () => {
    const existing = [leave({ id: "a", empNo: "12345", startDate: "2026-12-10", endDate: "2026-12-20" })];
    expect(findOverlappingLeave(existing, "12345", "2026-12-15", "2026-12-25")).not.toBeNull();
    expect(findOverlappingLeave(existing, "12345", "2026-12-21", "2026-12-25")).toBeNull();
  });

  it("blocks absence save when employee is already on annual leave that day", async () => {
    const { findPlannedLeaveCoveringDate } = await import("@/lib/staff-status/planned-leave");
    const records = [
      leave({ id: "a", empNo: "13080", empName: "RUPINDER", startDate: "2026-12-01", endDate: "2026-12-20" }),
    ];
    expect(findPlannedLeaveCoveringDate(records, "13080", "2026-12-09")?.id).toBe("a");
    expect(findPlannedLeaveCoveringDate(records, "13080", "2026-11-30")).toBeNull();
    expect(findPlannedLeaveCoveringDate(records, "99999", "2026-12-09")).toBeNull();
  });
});
