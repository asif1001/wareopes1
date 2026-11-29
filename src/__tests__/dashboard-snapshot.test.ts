import { describe, it, expect } from "vitest";
import {
  buildUpcomingArrivals,
  buildPendingKpis,
  buildRecentStatusChanges,
  reminderTone,
} from "@/lib/dashboard/snapshot";

const base = {
  id: "S1",
  source: "Shanghai",
  invoice: "INV-1",
  billOfLading: "BL-1",
  status: "Arrived" as const,
  numContainers: 2,
  containers: [{ id: "1", size: "40FT", quantity: 2 }],
  bahrainEta: "2099-01-10T00:00:00.000Z",
  originalDocumentReceiptDate: null,
  actualBahrainEta: null,
  lastStorageDay: null,
  whEtaRequestedByParts: null,
  whEtaConfirmedByLogistics: null,
  cleared: true,
  actualClearedDate: "2026-11-01T00:00:00.000Z",
  completedDate: null,
  totalCases: 10,
  domLines: 4,
  bulkLines: 1,
  totalLines: 5,
  generalRemark: "",
  remark: "",
  bookings: [{ containerNo: "CONT-1", bookingDate: "2099-01-15T00:00:00.000Z" }],
  statusHistory: [],
  monthYear: "Nov 26",
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  createdBy: "u1",
  updatedBy: "u1",
};

describe("dashboard snapshot helpers", () => {
  it("builds upcoming arrivals sorted by expected date", () => {
    const rows = buildUpcomingArrivals([
      { ...base, id: "B", invoice: "INV-B", bookings: [{ containerNo: "B1", bookingDate: "2099-02-01T00:00:00.000Z" }] },
      { ...base, id: "A", invoice: "INV-A", bookings: [{ containerNo: "A1", bookingDate: "2099-01-20T00:00:00.000Z" }] },
      { ...base, id: "C", invoice: "INV-C", status: "Completed", bookings: [{ containerNo: "C1", bookingDate: "2099-01-05T00:00:00.000Z" }] },
    ] as any);
    expect(rows.map((r) => r.invoice)).toEqual(["INV-A", "INV-B"]);
  });

  it("sums WIP and Arrived containers and pending lines", () => {
    const kpis = buildPendingKpis(
      [
        { ...base, status: "WIP", numContainers: 3 },
        { ...base, id: "2", status: "Arrived", numContainers: 4 },
        { ...base, id: "3", status: "Completed", numContainers: 9 },
      ] as any,
      12,
    );
    expect(kpis).toEqual({ wipContainers: 3, arrivedContainers: 4, pendingLines: 12 });
  });

  it("only includes status history from the last 48 hours", () => {
    const recent = new Date().toISOString();
    const old = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString();
    const changes = buildRecentStatusChanges([
      {
        ...base,
        statusHistory: [
          { at: old, by: "a", from: "Not Arrived", to: "Arrived" },
          { at: recent, by: "b", from: "Arrived", to: "WIP" },
        ],
      },
    ] as any);
    expect(changes).toHaveLength(1);
    expect(changes[0].to).toBe("WIP");
    expect(changes[0].by).toBe("b");
  });

  it("maps reminder tones", () => {
    expect(reminderTone(-1)).toBe("overdue");
    expect(reminderTone(3)).toBe("critical");
    expect(reminderTone(12)).toBe("soon");
    expect(reminderTone(25)).toBe("watch");
    expect(reminderTone(40)).toBe("ok");
  });
});
