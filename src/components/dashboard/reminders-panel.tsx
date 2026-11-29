"use client";

import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { DashboardReminderItem } from "@/lib/types";
import { reminderTone } from "@/lib/dashboard/snapshot";
import { cn } from "@/lib/utils";

function toneClasses(days: number): string {
  const tone = reminderTone(days);
  if (tone === "overdue") return "border-red-300 bg-red-50 text-red-800";
  if (tone === "critical") return "border-orange-300 bg-orange-50 text-orange-900";
  if (tone === "soon" || tone === "watch") return "border-yellow-300 bg-yellow-50 text-yellow-900";
  return "border-emerald-300 bg-emerald-50 text-emerald-900";
}

function toneLabel(days: number): string {
  if (days < 0) return `Overdue ${Math.abs(days)}d`;
  if (days === 0) return "Due today";
  return `${days}d left`;
}

export function RemindersPanel() {
  const [items, setItems] = useState<DashboardReminderItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/dashboard/reminders")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.error || "Failed to load reminders");
        if (active) setItems(json.items || []);
      })
      .catch((err) => {
        if (active) setError(err?.message || "Failed to load reminders");
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Reminders</CardTitle>
        <CardDescription>
          Expiry and compliance for vehicles, MHE, gate passes, and driving licences (next 30 days + overdue).
        </CardDescription>
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge className="bg-red-600 hover:bg-red-600">Overdue</Badge>
          <Badge className="bg-orange-500 hover:bg-orange-500">≤ 7 days</Badge>
          <Badge className="bg-yellow-500 text-black hover:bg-yellow-500">8–30 days</Badge>
          <Badge className="bg-emerald-600 hover:bg-emerald-600">OK</Badge>
        </div>
      </CardHeader>
      <CardContent>
        {error ? (
          <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">{error}</div>
        ) : items === null ? (
          <div className="space-y-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">
            No overdue or upcoming expiries in the next 30 days.
          </div>
        ) : (
          <div className="max-h-[420px] space-y-2 overflow-auto pr-1">
            {items.map((item) => (
              <a
                key={item.id}
                href={item.href}
                className={cn(
                  "block rounded-md border p-3 transition hover:shadow-sm",
                  toneClasses(item.daysRemaining),
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold uppercase tracking-wide opacity-80">
                      {item.category}
                    </div>
                    <div className="truncate font-medium">{item.name}</div>
                    <div className="text-xs opacity-80">{item.detail}</div>
                  </div>
                  <div className="text-right text-xs">
                    <div className="font-semibold">{toneLabel(item.daysRemaining)}</div>
                    <div>{format(parseISO(item.expiryDate), "dd MMM yyyy")}</div>
                  </div>
                </div>
              </a>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
