"use client";

import { useEffect, useMemo, useState } from "react";
import NextDynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/stat-card";
import { PendingReports } from "@/components/dashboard/pending-reports";
import {
  Boxes,
  PackageCheck,
  ListTodo,
  AlertTriangle,
} from "lucide-react";
import type {
  ClearedContainerSummary,
  ClearedShipmentSummary,
  DashboardPendingKpis,
  DashboardStatusChange,
  SerializableShipment,
  StatCard as StatCardType,
} from "@/lib/types";
import { startOfDay } from "date-fns";

export type DashboardClientProps = {
  shipmentLinesData: ClearedShipmentSummary;
  containerData: ClearedContainerSummary;
  upcomingShipments: SerializableShipment[];
  upcomingArrivals: Array<SerializableShipment & { expectedArrival: string }>;
  pendingKpis: DashboardPendingKpis;
  statusChanges: DashboardStatusChange[];
};

type OverviewChartProps = { data: ClearedShipmentSummary };
type ContainerOverviewProps = { data: ClearedContainerSummary };
type RecentShipmentsProps = { shipments: SerializableShipment[] };

const OverviewChart = NextDynamic<OverviewChartProps>(
  () => import("@/components/overview-chart").then((m) => m.OverviewChart),
  { ssr: false, loading: () => <Skeleton className="h-[418px]" /> },
);

const ContainerOverview = NextDynamic<ContainerOverviewProps>(
  () => import("@/components/container-overview").then((m) => m.ContainerOverview),
  { ssr: false, loading: () => <Skeleton className="h-[350px]" /> },
);

const RecentShipments = NextDynamic<RecentShipmentsProps>(
  () => import("@/components/recent-shipments").then((m) => m.RecentShipments),
  { ssr: false, loading: () => <Skeleton className="h-full min-h-[500px]" /> },
);

const RemindersPanel = NextDynamic(
  () => import("@/components/dashboard/reminders-panel").then((m) => m.RemindersPanel),
  { ssr: false, loading: () => <Skeleton className="h-[320px]" /> },
);

const OilTanksPanel = NextDynamic(
  () => import("@/components/dashboard/oil-tanks-panel").then((m) => m.OilTanksPanel),
  { ssr: false, loading: () => <Skeleton className="h-[320px]" /> },
);

export function DashboardClient({
  shipmentLinesData,
  containerData,
  upcomingShipments,
  pendingKpis,
  statusChanges,
}: DashboardClientProps) {
  // Avoid mounting client-nav panels until the App Router has hydrated.
  // Next.js 16 can throw "Router action dispatched before initialization"
  // when Link/prefetch races Fast Refresh during first paint.
  const [clientReady, setClientReady] = useState(false);
  useEffect(() => {
    setClientReady(true);
  }, []);

  const upcomingBookingCount = useMemo(() => {
    const today = startOfDay(new Date());
    return upcomingShipments.reduce((count, shipment) => {
      const future = (shipment.bookings || []).filter(
        (booking) => !booking.bookingDate || new Date(booking.bookingDate) >= today,
      ).length;
      return count + future;
    }, 0);
  }, [upcomingShipments]);

  const cards = useMemo<StatCardType[]>(
    () => [
      {
        title: "WIP Containers",
        value: String(pendingKpis.wipContainers),
        change: "Live",
        changeType: "increase",
        icon: Boxes,
      },
      {
        title: "Arrived Containers",
        value: String(pendingKpis.arrivedContainers),
        change: "Live",
        changeType: "increase",
        icon: PackageCheck,
      },
      {
        title: "Pending Total Lines",
        value: String(pendingKpis.pendingLines),
        change: "Arrived not uploaded",
        changeType: "decrease",
        icon: ListTodo,
      },
      {
        title: "Upcoming Bookings",
        value: String(upcomingBookingCount),
        change: "From today",
        changeType: "increase",
        icon: AlertTriangle,
      },
    ],
    [pendingKpis, upcomingBookingCount],
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <StatCard key={card.title} card={card} />
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <div className="space-y-4 xl:col-span-3">
          <OverviewChart data={shipmentLinesData} />
          <ContainerOverview data={containerData} />
          <PendingReports kpis={pendingKpis} statusChanges={statusChanges} />
        </div>
        <div className="space-y-4 xl:col-span-2">
          <RecentShipments shipments={upcomingShipments} />
          {clientReady ? (
            <>
              <RemindersPanel />
              <OilTanksPanel />
            </>
          ) : (
            <>
              <Skeleton className="h-[320px]" />
              <Skeleton className="h-[320px]" />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
