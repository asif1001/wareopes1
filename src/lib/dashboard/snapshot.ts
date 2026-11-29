import { differenceInCalendarDays, startOfDay, subHours } from "date-fns";
import { getShipments, getPendingArrivedTotalLines } from "@/lib/firebase/firestore";
import type {
  DashboardPendingKpis,
  DashboardReminderItem,
  DashboardStatusChange,
  SerializableShipment,
} from "@/lib/types";

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Expected arrival: earliest future/today booking date, else bahrain ETA / actual ETA. */
export function shipmentExpectedArrival(shipment: SerializableShipment): Date | null {
  const today = startOfDay(new Date());
  const bookingDates = (shipment.bookings || [])
    .map((b) => parseDate(b.bookingDate))
    .filter((d): d is Date => !!d && d >= today)
    .sort((a, b) => a.getTime() - b.getTime());
  if (bookingDates[0]) return bookingDates[0];

  const eta =
    parseDate(shipment.actualBahrainEta) ??
    parseDate(shipment.whEtaConfirmedByLogistics) ??
    parseDate(shipment.bahrainEta);
  if (eta && eta >= today) return eta;
  return null;
}

export function buildUpcomingArrivals(
  shipments: SerializableShipment[],
): Array<SerializableShipment & { expectedArrival: string }> {
  return shipments
    .map((shipment) => {
      const expected = shipmentExpectedArrival(shipment);
      if (!expected) return null;
      if (shipment.status === "Completed") return null;
      return {
        ...shipment,
        expectedArrival: expected.toISOString(),
      };
    })
    .filter((row): row is SerializableShipment & { expectedArrival: string } => !!row)
    .sort(
      (a, b) =>
        new Date(a.expectedArrival).getTime() - new Date(b.expectedArrival).getTime(),
    );
}

export function buildPendingKpis(
  shipments: SerializableShipment[],
  pendingLines: number,
): DashboardPendingKpis {
  let wipContainers = 0;
  let arrivedContainers = 0;
  for (const shipment of shipments) {
    const containers = Number(shipment.numContainers) || 0;
    if (shipment.status === "WIP") wipContainers += containers;
    if (shipment.status === "Arrived") arrivedContainers += containers;
  }
  return { wipContainers, arrivedContainers, pendingLines };
}

export function buildRecentStatusChanges(
  shipments: SerializableShipment[],
  withinHours = 48,
): DashboardStatusChange[] {
  const cutoff = subHours(new Date(), withinHours).getTime();
  const changes: DashboardStatusChange[] = [];

  for (const shipment of shipments) {
    const history = shipment.statusHistory || [];
    for (let i = 0; i < history.length; i++) {
      const entry = history[i];
      const at = new Date(entry.at).getTime();
      if (!at || at < cutoff) continue;
      const containerNo =
        shipment.bookings?.find((b) => b.containerNo)?.containerNo ||
        (shipment.bookings && shipment.bookings[0]?.containerNo) ||
        null;
      changes.push({
        id: `${shipment.id}-${entry.at}-${i}`,
        shipmentId: shipment.id,
        invoice: shipment.invoice,
        containerNo,
        from: entry.from,
        to: entry.to,
        at: entry.at,
        by: entry.by || shipment.updatedBy || "—",
      });
    }
  }

  return changes.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

export function reminderTone(
  daysRemaining: number,
): "overdue" | "critical" | "soon" | "watch" | "ok" {
  if (daysRemaining < 0) return "overdue";
  if (daysRemaining <= 7) return "critical";
  if (daysRemaining <= 15) return "soon";
  if (daysRemaining <= 30) return "watch";
  return "ok";
}

export function daysUntilExpiry(expiryISO: string, today = startOfDay(new Date())): number {
  const expiry = parseDate(expiryISO) || startOfDay(new Date(expiryISO));
  return differenceInCalendarDays(expiry, today);
}

export async function loadDashboardShipmentPanels(): Promise<{
  shipments: SerializableShipment[];
  upcomingArrivals: Array<SerializableShipment & { expectedArrival: string }>;
  pendingKpis: DashboardPendingKpis;
  statusChanges: DashboardStatusChange[];
}> {
  const [shipments, pendingLines] = await Promise.all([
    getShipments(),
    getPendingArrivedTotalLines(),
  ]);
  return {
    shipments,
    upcomingArrivals: buildUpcomingArrivals(shipments),
    pendingKpis: buildPendingKpis(shipments, pendingLines),
    statusChanges: buildRecentStatusChanges(shipments, 48),
  };
}

export type { DashboardReminderItem };
