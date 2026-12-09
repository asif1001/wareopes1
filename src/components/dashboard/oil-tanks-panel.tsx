"use client";

import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { getBranches } from "@/lib/firebase/onedelivery";
import type { OilTank } from "@/types/onedelivery";
import { cn } from "@/lib/utils";

type TankRow = OilTank & {
  branchId: string;
  branchName: string;
  pct: number;
  alert: "ok" | "low" | "critical";
  rowKey: string;
};

function toDate(value: any): Date | null {
  if (!value) return null;
  if (typeof value?.toDate === "function") {
    try {
      return value.toDate();
    } catch {
      return null;
    }
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function OilTanksPanel() {
  const [tanks, setTanks] = useState<TankRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getBranches()
      .then((branches) => {
        if (!active) return;
        const rows: TankRow[] = [];
        for (const branch of branches || []) {
          (branch.oilTanks || []).forEach((tank, index) => {
            const capacity = Number(tank.capacity) || 0;
            const level = Number(tank.currentLevel) || 0;
            const pct = capacity > 0 ? Math.max(0, Math.min(100, (level / capacity) * 100)) : 0;
            const branchId = branch.id || branch.name || "branch";
            rows.push({
              ...tank,
              branchId,
              branchName: branch.name || branch.id,
              pct,
              alert: pct < 10 ? "critical" : pct < 20 ? "low" : "ok",
              rowKey: tank.id ? `${branchId}:${tank.id}` : `${branchId}:tank-${index}`,
            });
          });
        }
        rows.sort((a, b) => a.pct - b.pct);
        setTanks(rows);
      })
      .catch((err) => {
        if (active) setError(err?.message || "Could not load oil tank data");
      });
    return () => {
      active = false;
    };
  }, []);

  const alerts = useMemo(
    () => (tanks || []).filter((t) => t.alert !== "ok").length,
    [tanks],
  );

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Oil Tank Monitoring</CardTitle>
          <CardDescription>
            Live levels from OneDelivery tanks. Below 20% is low; below 10% is critical.
          </CardDescription>
        </div>
        <Button asChild variant="outline" size="sm">
          <a href="/dashboard/oil-status">Open Oil Status</a>
        </Button>
      </CardHeader>
      <CardContent>
        {error ? (
          <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
            {error}. Configure OneDelivery credentials or open the Oil Status page.
          </div>
        ) : tanks === null ? (
          <div className="space-y-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : tanks.length === 0 ? (
          <div className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">
            No oil tanks registered.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="text-xs text-muted-foreground">
              {tanks.length} tank{tanks.length === 1 ? "" : "s"} · {alerts} alert
              {alerts === 1 ? "" : "s"}
            </div>
            <div className="max-h-[420px] space-y-3 overflow-auto pr-1">
              {tanks.map((tank) => {
                const updated = toDate(tank.lastUpdated);
                return (
                  <a
                    key={tank.rowKey}
                    href="/dashboard/oil-status"
                    className={cn(
                      "block rounded-md border p-3 transition hover:shadow-sm",
                      tank.alert === "critical" && "border-red-300 bg-red-50/70",
                      tank.alert === "low" && "border-orange-300 bg-orange-50/70",
                    )}
                  >
                    <div className="mb-2 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium">
                          {tank.oilTypeName || tank.id}
                        </div>
                        <div className="text-xs text-muted-foreground">{tank.branchName}</div>
                      </div>
                      <Badge
                        variant={tank.alert === "ok" ? "secondary" : "destructive"}
                      >
                        {tank.alert === "critical"
                          ? "Critical"
                          : tank.alert === "low"
                            ? "Low"
                            : "OK"}
                      </Badge>
                    </div>
                    <Progress value={tank.pct} className="h-2" />
                    <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        {tank.pct.toFixed(0)}% · {Math.round(tank.currentLevel)} /{" "}
                        {Math.round(tank.capacity)} L
                      </span>
                      <span>
                        {updated
                          ? `Updated ${format(updated, "dd MMM yyyy HH:mm")}`
                          : "Updated —"}
                      </span>
                    </div>
                  </a>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
