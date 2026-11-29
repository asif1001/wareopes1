import { guardPage } from "@/lib/permissions/server";
import { Suspense } from "react";
export const dynamic = "force-dynamic";
import { DashboardHeader } from "@/components/dashboard-header";
import {
  getUpcomingShipments,
  getClearedShipmentsMonthlySummary,
  getClearedContainerSummary,
} from "@/lib/firebase/firestore";
import { loadDashboardShipmentPanels } from "@/lib/dashboard/snapshot";
import { Skeleton } from "@/components/ui/skeleton";
import { DashboardClient } from "@/components/dashboard-client";
import type { ClearedShipmentSummary } from "@/lib/types";

async function AsyncDashboard() {
  const results = await Promise.allSettled([
    getUpcomingShipments(),
    getClearedShipmentsMonthlySummary(),
    getClearedContainerSummary(),
    loadDashboardShipmentPanels(),
  ]);

  const upcomingShipments = results[0].status === "fulfilled" ? results[0].value : [];

  const shipmentLinesData: ClearedShipmentSummary =
    results[1].status === "fulfilled"
      ? results[1].value
      : {
          monthlyData: [],
          weeklyData: [],
          yearlyData: [],
          sourceData: {},
          bySource: { monthly: {}, weekly: {}, yearly: {} },
        };

  const containerData =
    results[2].status === "fulfilled"
      ? results[2].value
      : ({
          totalContainers: 0,
          monthlyData: [],
          weeklyData: [],
          yearlyData: [],
          sourceData: {},
          bySource: { monthly: {}, weekly: {}, yearly: {} },
        } as any);

  const panels =
    results[3].status === "fulfilled"
      ? results[3].value
      : {
          shipments: [],
          upcomingArrivals: [],
          pendingKpis: { wipContainers: 0, arrivedContainers: 0, pendingLines: 0 },
          statusChanges: [],
        };

  return (
    <DashboardClient
      shipmentLinesData={shipmentLinesData}
      containerData={containerData}
      upcomingShipments={upcomingShipments}
      upcomingArrivals={panels.upcomingArrivals}
      pendingKpis={panels.pendingKpis}
      statusChanges={panels.statusChanges}
    />
  );
}

function DashboardSkeleton() {
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-[126px]" />
        <Skeleton className="h-[126px]" />
        <Skeleton className="h-[126px]" />
        <Skeleton className="h-[126px]" />
      </div>
      <div className="grid gap-4 xl:grid-cols-5">
        <div className="xl:col-span-3 grid gap-4">
          <Skeleton className="h-[418px]" />
          <Skeleton className="h-[350px]" />
        </div>
        <div className="xl:col-span-2 grid gap-4">
          <Skeleton className="h-[420px]" />
          <Skeleton className="h-[320px]" />
        </div>
      </div>
    </>
  );
}

export default async function DashboardPage() {
  await guardPage("dashboard");
  return (
    <div className="flex flex-col h-full">
      <DashboardHeader title="Dashboard" />
      <main className="flex-1 flex flex-col gap-4 p-4 lg:gap-6 lg:p-6 overflow-auto">
        <Suspense fallback={<DashboardSkeleton />}>
          <AsyncDashboard />
        </Suspense>
      </main>
    </div>
  );
}
