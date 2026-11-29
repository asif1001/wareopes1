"use client";

import { format, parseISO } from "date-fns";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { DashboardPendingKpis, DashboardStatusChange } from "@/lib/types";
import { Boxes, PackageCheck, ListTodo } from "lucide-react";

function statusTone(to: string): string {
  if (to === "Completed") return "bg-emerald-100 text-emerald-800";
  if (to === "WIP") return "bg-sky-100 text-sky-800";
  if (to === "Arrived") return "bg-amber-100 text-amber-900";
  return "bg-muted text-foreground";
}

export function PendingReports({
  kpis,
  statusChanges,
}: {
  kpis: DashboardPendingKpis;
  statusChanges: DashboardStatusChange[];
}) {
  const cards = [
    {
      title: "WIP containers",
      value: kpis.wipContainers,
      icon: Boxes,
      hint: "Containers on shipments in WIP",
    },
    {
      title: "Arrived containers",
      value: kpis.arrivedContainers,
      icon: PackageCheck,
      hint: "Containers on Arrived shipments",
    },
    {
      title: "Pending shipment lines",
      value: kpis.pendingLines,
      icon: ListTodo,
      hint: "Lines on Arrived shipments not yet uploaded to production",
    },
  ];

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map((card) => (
          <Card key={card.title}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">{card.title}</CardTitle>
              <card.icon className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tabular-nums">{card.value}</div>
              <p className="text-xs text-muted-foreground">{card.hint}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Shipment status changes · last 48 hours</CardTitle>
          <CardDescription>
            Based on recorded status history when a shipment status is changed in WareOps.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {statusChanges.length === 0 ? (
            <div className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">
              No status-change history in the last 48 hours. History is recorded from now on when
              a shipment status is updated (previous → new). Older changes before this feature
              are not available.
            </div>
          ) : (
            <div className="space-y-3">
              {statusChanges.slice(0, 20).map((change) => (
                <div
                  key={change.id}
                  className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="font-medium">{change.invoice}</div>
                    <div className="text-xs text-muted-foreground">
                      {change.containerNo ? `Container ${change.containerNo} · ` : ""}
                      Updated by {change.by || "—"}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{change.from}</Badge>
                    <span className="text-xs text-muted-foreground">→</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusTone(change.to)}`}>
                      {change.to}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {format(parseISO(change.at), "dd MMM yyyy HH:mm")}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
