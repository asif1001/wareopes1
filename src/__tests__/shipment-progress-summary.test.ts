import { describe, it, expect } from "vitest";
import { format } from "date-fns";
import {
  buildProgressSummary,
  pendingDaysSince,
  shipmentEndDate,
  shipmentLastContRecDt,
  shipmentStartDate,
} from "@/lib/shipments/progress-summary";

const base = {
  id: "S1",
  source: "Shanghai",
  invoice: "INV-100",
  billOfLading: "BL-100",
  status: "Arrived" as const,
  branch: "Main",
  numContainers: 2,
  containers: [{ id: "1", size: "40FT", quantity: 2 }],
  bahrainEta: "2026-11-01T00:00:00.000Z",
  originalDocumentReceiptDate: null,
  actualBahrainEta: "2026-11-02T00:00:00.000Z",
  lastStorageDay: "2026-11-20T00:00:00.000Z",
  whEtaRequestedByParts: "2026-11-04T00:00:00.000Z",
  whEtaConfirmedByLogistics: "2026-11-05T00:00:00.000Z",
  cleared: true,
  actualClearedDate: "2026-11-03T00:00:00.000Z",
  completedDate: null,
  totalCases: 50,
  domLines: 4,
  bulkLines: 1,
  totalLines: 5,
  generalRemark: "",
  remark: "",
  bookings: [
    { containerNo: "C1", bookingDate: "2026-11-10T00:00:00.000Z" },
    { containerNo: "C2", bookingDate: "2026-11-23T00:00:00.000Z" },
  ],
  monthYear: "Nov 26",
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  createdBy: "u1",
  updatedBy: "u1",
};

describe("shipment progress summary", () => {
  it("uses latest container booking as Last Cont Rec Dt and pending days from that date", () => {
    const today = new Date(2026, 10, 25); // 25 Nov 2026
    const summary = buildProgressSummary(
      [
        {
          ...base,
          id: "A",
          invoice: "INV-A",
          status: "Arrived",
          bookings: [
            { containerNo: "A1", bookingDate: "2026-11-10T00:00:00.000Z" },
            { containerNo: "A2", bookingDate: "2026-11-23T00:00:00.000Z" },
          ],
        },
        {
          ...base,
          id: "B",
          invoice: "INV-B",
          status: "WIP",
          source: "Jebel Ali",
          bookings: [{ containerNo: "B1", bookingDate: "2026-11-01T00:00:00.000Z" }],
        },
        {
          ...base,
          id: "C",
          invoice: "INV-C",
          status: "Completed",
          completedDate: "2026-11-22T00:00:00.000Z",
          bookings: [{ containerNo: "C1", bookingDate: "2026-11-05T00:00:00.000Z" }],
        },
      ] as any,
      today,
    );

    expect(summary.active[0].shipmentNo).toBe("INV-B");
    expect(summary.active[0].lastContRecDt).toBe("2026-11-01");
    expect(summary.active[0].pendingDays).toBe(24);
    expect(summary.active[1].lastContRecDt).toBe("2026-11-23");
    expect(summary.active[1].pendingDays).toBe(2);
    expect(summary.recentCompleted[0].endDate).toBe("2026-11-22");
    expect(summary.recentCompleted[0].pendingDays).toBeNull();
  });

  it("takes the latest booking date across containers", () => {
    const latest = shipmentLastContRecDt(base as any)!;
    expect(format(latest, "yyyy-MM-dd")).toBe("2026-11-23");
  });

  it("maps start and completed end dates", () => {
    const withDates = {
      ...base,
      completedDate: "2026-11-28T00:00:00.000Z",
    } as any;
    expect(format(shipmentStartDate(withDates)!, "yyyy-MM-dd")).toBe("2026-11-03");
    expect(format(shipmentEndDate(withDates)!, "yyyy-MM-dd")).toBe("2026-11-28");
  });

  it("computes pending days from last cont rec dt to today", () => {
    const from = new Date(2026, 10, 23);
    const today = new Date(2026, 10, 25);
    expect(pendingDaysSince(from, today)).toBe(2);
    expect(pendingDaysSince(null, today)).toBeNull();
  });
});
