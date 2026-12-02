"use client";

import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AVAILABLE_COLOR, PLANNED_COLOR, buildManpowerForecast, type ManpowerTotals, type ShortageThresholds } from "@/lib/staff-status/manpower";
import type { PlannedLeaveRecord } from "@/lib/staff-status/planned-leave";
import { STAFF_STATUS_WAREHOUSES } from "@/lib/staff-status/types";
import { formatReportDate } from "@/lib/staff-status/report";

type Props = {
  fromDate: string;
  totals: ManpowerTotals;
  plannedLeave: PlannedLeaveRecord[];
  thresholdsByLocation?: Record<string, ShortageThresholds>;
};

const RANGES = [
  { key: "7", label: "Next 7 Days", days: 7 },
  { key: "14", label: "Next 14 Days", days: 14 },
  { key: "30", label: "Next 30 Days", days: 30 },
] as const;

export function ManpowerForecast({ fromDate, totals, plannedLeave, thresholdsByLocation }: Props) {
  const [daysKey, setDaysKey] = useState<(typeof RANGES)[number]["key"]>("7");
  const [warehouse, setWarehouse] = useState("all");
  const days = RANGES.find((r) => r.key === daysKey)?.days ?? 7;

  const series = useMemo(
    () =>
      buildManpowerForecast(
        fromDate,
        days,
        totals,
        plannedLeave,
        warehouse === "all" ? undefined : warehouse,
        thresholdsByLocation,
      ),
    [fromDate, days, totals, plannedLeave, warehouse, thresholdsByLocation],
  );

  const chartRows = useMemo(() => {
    if (warehouse !== "all") {
      const one = series[0];
      return (one?.days ?? []).map((d) => ({
        date: formatReportDate(d.date),
        available: d.available ?? 0,
        planned: d.plannedLeave,
        pct: d.availabilityPct,
        level: d.shortageLevel,
      }));
    }
    // Aggregate all locations for overall forecast view
    const byDate = new Map<string, { available: number; planned: number; total: number }>();
    for (const wh of series) {
      for (const d of wh.days) {
        const cur = byDate.get(d.date) ?? { available: 0, planned: 0, total: 0 };
        cur.planned += d.plannedLeave;
        if (d.totalManpower != null) {
          cur.total += d.totalManpower;
          cur.available += d.available ?? 0;
        }
        byDate.set(d.date, cur);
      }
    }
    return [...byDate.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, v]) => ({
        date: formatReportDate(date),
        available: v.available,
        planned: v.planned,
        pct: v.total > 0 ? Math.round((v.available / v.total) * 1000) / 10 : null,
        level: v.total <= 0 ? "unknown" : v.available / v.total >= 0.8 ? "normal" : v.available / v.total >= 0.6 ? "warning" : "critical",
      }));
  }, [series, warehouse]);

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Forecast</div>
          <h2 className="text-xl font-semibold">Upcoming manpower availability</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Expected availability from configured manpower minus planned leave only. Unplanned absences are not projected
            into future dates.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={daysKey} onValueChange={(v) => setDaysKey(v as (typeof RANGES)[number]["key"])}>
            <SelectTrigger className="h-9 w-[10rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RANGES.map((r) => (
                <SelectItem key={r.key} value={r.key}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={warehouse} onValueChange={setWarehouse}>
            <SelectTrigger className="h-9 w-[10rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All locations</SelectItem>
              {STAFF_STATUS_WAREHOUSES.map((wh) => (
                <SelectItem key={wh} value={wh}>
                  {wh}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="h-[280px] w-full rounded-xl border bg-card p-3 shadow-sm">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="date" tick={{ fontSize: 11 }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
            <Tooltip
              formatter={(value: number, name: string) => [value, name === "available" ? "Expected available" : "Planned leave"]}
              labelFormatter={(label) => String(label)}
            />
            <Legend />
            <Bar dataKey="available" stackId="a" name="Expected available" fill={AVAILABLE_COLOR} radius={[0, 0, 0, 0]} />
            <Bar dataKey="planned" stackId="a" name="Planned leave" fill={PLANNED_COLOR} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        {chartRows
          .filter((r) => r.level === "warning" || r.level === "critical")
          .slice(0, 8)
          .map((r) => (
            <span
              key={r.date}
              className={`rounded-full border px-2 py-0.5 ${r.level === "critical" ? "border-red-300 text-red-700" : "border-amber-300 text-amber-800"}`}
            >
              {r.date}: {r.pct ?? "—"}% expected
            </span>
          ))}
      </div>
    </section>
  );
}
