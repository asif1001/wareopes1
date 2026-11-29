"use client";
import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, ChartConfig } from "@/components/ui/chart";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { ClearedShipmentPeriodPoint, ClearedShipmentSummary } from "@/lib/types";
import { parse, subMonths } from "date-fns";

const chartConfig = {
  shipments: {
    label: "Shipments",
    color: "hsl(var(--chart-1))",
  },
  domLines: {
    label: "DOM Lines",
    color: "hsl(var(--chart-2))",
  },
  bulkLines: {
    label: "Bulk Lines",
    color: "hsl(var(--chart-3))",
  },
} satisfies ChartConfig;

type Period = "week" | "month" | "year";

function withinLast12Months(monthLabel: string, now = new Date()): boolean {
  try {
    const date = parse(monthLabel, "MMM yy", now);
    return date >= subMonths(now, 11);
  } catch {
    return true;
  }
}

function withinLast12MonthsWeek(weekLabel: string, now = new Date()): boolean {
  // Labels like "W12 2026" — keep last ~52 weeks by year/week ranking loosely.
  const match = /^W(\d+)\s+(\d+)$/.exec(weekLabel);
  if (!match) return true;
  const week = Number(match[1]);
  const year = Number(match[2]);
  const approx = new Date(year, 0, 1 + (week - 1) * 7);
  return approx >= subMonths(now, 12);
}

export function OverviewChart({ data }: { data: ClearedShipmentSummary }) {
  const [period, setPeriod] = useState<Period>("month");
  const [selectedSources, setSelectedSources] = useState<string[]>([]);

  const chartData = useMemo(() => {
    const useAllSources = selectedSources.length === 0;
    let rawData: { label: string; shipments: number; domLines: number; bulkLines: number }[] = [];

    const mapPoint = (label: string, point: ClearedShipmentPeriodPoint) => ({
      label,
      shipments: Number(point.shipments || 0),
      domLines: Number(point.domLines || 0),
      bulkLines: Number(point.bulkLines || 0),
    });

    if (period === "month") {
      if (useAllSources) {
        rawData = data.monthlyData
          .filter((d) => withinLast12Months(d.month || ""))
          .map((d) => mapPoint(d.month || "", d));
      } else {
        const acc: Record<string, { shipments: number; domLines: number; bulkLines: number }> = {};
        for (const src of selectedSources) {
          const series = data.bySource?.monthly?.[src] || [];
          for (const item of series) {
            if (!withinLast12Months(item.month || "")) continue;
            const key = item.month || "";
            acc[key] = acc[key] || { shipments: 0, domLines: 0, bulkLines: 0 };
            acc[key].shipments += Number(item.shipments || 0);
            acc[key].domLines += Number(item.domLines || 0);
            acc[key].bulkLines += Number(item.bulkLines || 0);
          }
        }
        rawData = Object.entries(acc)
          .map(([label, v]) => ({ label, ...v }))
          .sort(
            (a, b) =>
              parse(a.label, "MMM yy", new Date()).getTime() -
              parse(b.label, "MMM yy", new Date()).getTime(),
          );
      }
    } else if (period === "week") {
      if (useAllSources) {
        rawData = data.weeklyData
          .filter((d) => withinLast12MonthsWeek(d.week || ""))
          .map((d) => mapPoint(d.week || "", d));
      } else {
        const acc: Record<string, { shipments: number; domLines: number; bulkLines: number }> = {};
        for (const src of selectedSources) {
          const series = data.bySource?.weekly?.[src] || [];
          for (const item of series) {
            if (!withinLast12MonthsWeek(item.week || "")) continue;
            const key = item.week || "";
            acc[key] = acc[key] || { shipments: 0, domLines: 0, bulkLines: 0 };
            acc[key].shipments += Number(item.shipments || 0);
            acc[key].domLines += Number(item.domLines || 0);
            acc[key].bulkLines += Number(item.bulkLines || 0);
          }
        }
        rawData = Object.entries(acc)
          .map(([label, v]) => ({ label, ...v }))
          .sort((a, b) => {
            const [wa, ya] = a.label.replace("W", "").split(" ");
            const [wb, yb] = b.label.replace("W", "").split(" ");
            if (ya !== yb) return Number(ya) - Number(yb);
            return Number(wa) - Number(wb);
          });
      }
    } else {
      if (useAllSources) {
        rawData = data.yearlyData
          .slice(-5)
          .map((d) => mapPoint(d.year || "", d));
      } else {
        const acc: Record<string, { shipments: number; domLines: number; bulkLines: number }> = {};
        for (const src of selectedSources) {
          const series = data.bySource?.yearly?.[src] || [];
          for (const item of series) {
            const key = item.year || "";
            acc[key] = acc[key] || { shipments: 0, domLines: 0, bulkLines: 0 };
            acc[key].shipments += Number(item.shipments || 0);
            acc[key].domLines += Number(item.domLines || 0);
            acc[key].bulkLines += Number(item.bulkLines || 0);
          }
        }
        rawData = Object.entries(acc)
          .map(([label, v]) => ({ label, ...v }))
          .sort((a, b) => Number(a.label) - Number(b.label))
          .slice(-5);
      }
    }

    return rawData;
  }, [data, period, selectedSources]);

  const totals = useMemo(() => {
    return chartData.reduce(
      (acc, row) => {
        acc.shipments += row.shipments;
        acc.domLines += row.domLines;
        acc.bulkLines += row.bulkLines;
        return acc;
      },
      { shipments: 0, domLines: 0, bulkLines: 0 },
    );
  }, [chartData]);

  const allSources = useMemo(() => Object.keys(data.sourceData ?? {}), [data.sourceData]);
  const periodLabel =
    period === "year" ? "last 5 years" : period === "week" ? "last 12 months by week" : "last 12 months";

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Shipment Analytics</CardTitle>
            <CardDescription>
              Cleared shipment totals by {period === "year" ? "year" : period}. Showing {periodLabel}.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-md border bg-muted p-0.5 text-xs">
              {([
                ["week", "Weekly"],
                ["month", "Monthly"],
                ["year", "Yearly"],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`rounded-sm px-2 py-1 ${
                    period === value
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground"
                  }`}
                  onClick={() => setPeriod(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-8 gap-1">
                  Sources
                  {selectedSources.length > 0 && (
                    <Badge variant="secondary" className="ml-1 rounded-sm px-1 font-normal">
                      {selectedSources.length}
                    </Badge>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Filter by Source</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={selectedSources.length === 0}
                  onCheckedChange={(checked) => {
                    if (checked) setSelectedSources([]);
                  }}
                >
                  All Sources
                </DropdownMenuCheckboxItem>
                {allSources.map((src) => (
                  <DropdownMenuCheckboxItem
                    key={src}
                    checked={selectedSources.includes(src)}
                    onCheckedChange={(checked) => {
                      setSelectedSources((prev) => {
                        if (checked) return [...prev, src];
                        return prev.filter((s) => s !== src);
                      });
                    }}
                  >
                    {src}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-3 text-sm">
          <Badge variant="outline">Shipments: {totals.shipments}</Badge>
          <Badge variant="outline">DOM lines: {totals.domLines}</Badge>
          <Badge variant="outline">Bulk lines: {totals.bulkLines}</Badge>
        </div>
      </CardHeader>
      <CardContent>
        {chartData.length === 0 ? (
          <div className="flex h-[300px] items-center justify-center text-sm text-muted-foreground">
            No cleared shipment data for this period.
          </div>
        ) : (
          <ChartContainer config={chartConfig} className="h-[300px] w-full">
            {period === "week" ? (
              <BarChart data={chartData} margin={{ left: -10, right: 16, top: 8, bottom: 8 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
                <YAxis tickLine={false} axisLine={false} tickMargin={8} allowDecimals={false} />
                <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="dot" />} />
                <Legend />
                <Bar dataKey="shipments" fill="var(--color-shipments)" radius={4} name="Shipments" />
                <Bar dataKey="domLines" fill="var(--color-domLines)" radius={4} name="DOM Lines" />
                <Bar dataKey="bulkLines" fill="var(--color-bulkLines)" radius={4} name="Bulk Lines" />
              </BarChart>
            ) : (
              <AreaChart data={chartData} margin={{ left: -10, right: 16, top: 8, bottom: 8 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis tickLine={false} axisLine={false} tickMargin={8} allowDecimals={false} />
                <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="dot" />} />
                <Legend />
                <defs>
                  <linearGradient id="fillShipments" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="var(--color-shipments)" stopOpacity={0.8} />
                    <stop offset="95%" stopColor="var(--color-shipments)" stopOpacity={0.1} />
                  </linearGradient>
                </defs>
                <Area
                  dataKey="shipments"
                  type="monotone"
                  fill="url(#fillShipments)"
                  stroke="var(--color-shipments)"
                  name="Shipments"
                />
                <Area
                  dataKey="domLines"
                  type="monotone"
                  fill="transparent"
                  stroke="var(--color-domLines)"
                  name="DOM Lines"
                />
                <Area
                  dataKey="bulkLines"
                  type="monotone"
                  fill="transparent"
                  stroke="var(--color-bulkLines)"
                  name="Bulk Lines"
                />
              </AreaChart>
            )}
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}
