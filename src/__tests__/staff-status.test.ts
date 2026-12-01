import { describe, expect, it } from "vitest";
import { appendHistory, createdHistory, diffStaffStatusFields, updatedHistory } from "@/lib/staff-status/audit";
import { canDeleteStaffStatusEntry, canEditStaffStatusEntry, ownsStaffStatusEntry } from "@/lib/staff-status/ownership";
import { buildDailyAbsenceReport } from "@/lib/staff-status/report";
import type { StaffStatusEntry } from "@/lib/staff-status/types";

function entry(partial: Partial<StaffStatusEntry> & Pick<StaffStatusEntry, "id" | "warehouse" | "empNo" | "empName">): StaffStatusEntry {
  return {
    date: "2026-12-01",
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

describe("staff status ownership", () => {
  const supervisor = { userId: "u1", isAdmin: false, canEditModule: true, canDeleteModule: true };
  const other = { userId: "u2", isAdmin: false, canEditModule: true, canDeleteModule: true };
  const admin = { userId: "admin", isAdmin: true, canEditModule: true, canDeleteModule: true };
  const viewer = { userId: "u1", isAdmin: false, canEditModule: false, canDeleteModule: false };

  it("recognises the record creator", () => {
    expect(ownsStaffStatusEntry("u1", "u1")).toBe(true);
    expect(ownsStaffStatusEntry("u1", "u2")).toBe(false);
  });

  it("lets creators edit/delete their own rows but not others", () => {
    expect(canEditStaffStatusEntry(supervisor, "u1")).toBe(true);
    expect(canDeleteStaffStatusEntry(supervisor, "u1")).toBe(true);
    expect(canEditStaffStatusEntry(other, "u1")).toBe(false);
    expect(canDeleteStaffStatusEntry(other, "u1")).toBe(false);
  });

  it("lets admins edit/delete any row when module permission is granted", () => {
    expect(canEditStaffStatusEntry(admin, "u1")).toBe(true);
    expect(canDeleteStaffStatusEntry(admin, "u9")).toBe(true);
  });

  it("blocks edit/delete when the module permission is missing", () => {
    expect(canEditStaffStatusEntry(viewer, "u1")).toBe(false);
    expect(canDeleteStaffStatusEntry(viewer, "u1")).toBe(false);
  });
});

describe("staff status audit helpers", () => {
  it("diffs changed fields only", () => {
    const changes = diffStaffStatusFields(
      { date: "2026-12-01", warehouse: "Tubli", empNo: "1", empName: "A", source: "", reason: "Absent", remark: "" },
      { date: "2026-12-01", warehouse: "CPD", empNo: "1", empName: "A", source: "", reason: "Vacation", remark: "ok" },
    );
    expect(changes.map((c) => c.field).sort()).toEqual(["reason", "remark", "warehouse"]);
  });

  it("appends history and caps length", () => {
    const base = [createdHistory("t0", "u1", "Alice")];
    const next = appendHistory(base, updatedHistory("t1", "u1", "Alice", [{ field: "reason", from: "Absent", to: "Vacation" }]), 2);
    expect(next).toHaveLength(2);
    expect(next[1].action).toBe("UPDATED");
    const capped = appendHistory(next, createdHistory("t2", "u2", "Bob"), 2);
    expect(capped).toHaveLength(2);
    expect(capped[0].action).toBe("UPDATED");
  });
});

describe("daily absence report", () => {
  const rows = [
    entry({ id: "1", warehouse: "Tubli", empNo: "10", empName: "Sam", reason: "Absent", remark: "AM" }),
    entry({ id: "2", warehouse: "Tubli", empNo: "11", empName: "Lee", reason: "Vacation" }),
    entry({ id: "3", warehouse: "CPD", empNo: "20", empName: "Pat", reason: "Sick leave" }),
    entry({ id: "4", warehouse: "Manama", empNo: "30", empName: "Jo", date: "2026-11-30", reason: "Absent" }),
  ];

  it("groups today's absences by location and totals them", () => {
    const report = buildDailyAbsenceReport("2026-12-01", rows);
    expect(report.total).toBe(3);
    expect(report.byLocation.find((l) => l.warehouse === "Tubli")?.count).toBe(2);
    expect(report.byLocation.find((l) => l.warehouse === "CPD")?.count).toBe(1);
    expect(report.byLocation.find((l) => l.warehouse === "Manama")?.count).toBe(0);
    expect(report.byLocation.find((l) => l.warehouse === "Tubli")?.entries.map((e) => e.empName)).toEqual(["Lee", "Sam"]);
  });

  it("filters to one warehouse when requested", () => {
    const report = buildDailyAbsenceReport("2026-12-01", rows, "CPD");
    expect(report.total).toBe(1);
    expect(report.byLocation).toHaveLength(1);
    expect(report.byLocation[0].warehouse).toBe("CPD");
  });

  it("supports an inclusive from–to date range for admin reports", () => {
    const report = buildDailyAbsenceReport("2026-11-30", rows, undefined, "2026-12-01");
    expect(report.date).toBe("2026-11-30");
    expect(report.dateTo).toBe("2026-12-01");
    expect(report.total).toBe(4);
    expect(report.byLocation.find((l) => l.warehouse === "Manama")?.count).toBe(1);
    expect(report.byLocation.find((l) => l.warehouse === "Tubli")?.count).toBe(2);
  });
});
