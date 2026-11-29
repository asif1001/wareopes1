"use client";

import { useMemo, useState } from "react";
import { format, differenceInCalendarDays, isToday, startOfDay, parseISO } from "date-fns";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ShipmentDetailModal } from "@/components/shipment-detail-modal";
import { cn } from "@/lib/utils";
import type { SerializableShipment } from "@/lib/types";

type ArrivalRow = SerializableShipment & { expectedArrival: string };

function urgencyClass(expectedArrival: string, today: Date): string {
  const date = startOfDay(parseISO(expectedArrival));
  const days = differenceInCalendarDays(date, today);
  if (days === 0) return "bg-red-50/80";
  if (days > 0 && days <= 7) return "bg-amber-50/80";
  return "";
}

export function UpcomingArrivals({ rows }: { rows: ArrivalRow[] }) {
  const today = useMemo(() => startOfDay(new Date()), []);
  const [selected, setSelected] = useState<SerializableShipment | null>(null);

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Upcoming Shipments</CardTitle>
          <CardDescription>
            Expected arrivals from today onwards, earliest first. Today and next 7 days are highlighted.
          </CardDescription>
        </div>
        <Button asChild variant="outline" size="sm">
          <a href="/dashboard/shipments">View all</a>
        </Button>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            No upcoming arrivals found from today onwards.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Shipment No.</TableHead>
                  <TableHead>Container</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Expected Arrival</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.slice(0, 25).map((row) => {
                  const containers =
                    (row.bookings || [])
                      .map((b) => b.containerNo)
                      .filter(Boolean)
                      .join(", ") || "—";
                  const arrival = parseISO(row.expectedArrival);
                  const days = differenceInCalendarDays(startOfDay(arrival), today);
                  return (
                    <TableRow
                      key={row.id}
                      className={cn("cursor-pointer", urgencyClass(row.expectedArrival, today))}
                      onClick={() => setSelected(row)}
                    >
                      <TableCell className="font-medium">{row.invoice}</TableCell>
                      <TableCell className="max-w-[160px] truncate">{containers}</TableCell>
                      <TableCell>{row.source || "—"}</TableCell>
                      <TableCell>
                        <span className="text-muted-foreground" title="Shipping method is not stored on inbound shipments">
                          —
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{format(arrival, "dd MMM yyyy")}</div>
                        <div className="text-xs text-muted-foreground">
                          {isToday(arrival)
                            ? "Today"
                            : days === 1
                              ? "Tomorrow"
                              : days > 1
                                ? `In ${days} days`
                                : ""}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={row.status === "WIP" ? "outline" : "secondary"}>
                          {row.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Shipping Method (Air/Sea) is not available on inbound shipment records today — only on dispatches.
        </p>
      </CardContent>
      <ShipmentDetailModal
        shipment={selected}
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      />
    </Card>
  );
}
