"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import {
  AVAILABLE_COLOR,
  PLANNED_COLOR,
  UNPLANNED_COLOR,
  type LocationAvailability,
} from "@/lib/staff-status/manpower";
import { cn } from "@/lib/utils";

type Props = {
  data: LocationAvailability;
  highlighted?: boolean;
  onClick?: () => void;
};

function AvailabilityTooltip({
  active,
  data,
}: {
  active?: boolean;
  payload?: { name: string; value: number }[];
  data: LocationAvailability;
}) {
  if (!active) return null;
  return (
    <div className="rounded-md border bg-white px-3 py-2 text-xs shadow-md">
      <div className="font-semibold">{data.warehouse}</div>
      {data.configured ? (
        <ul className="mt-1 space-y-0.5 text-muted-foreground">
          <li>Total manpower: {data.totalManpower}</li>
          <li>Available: {data.available} ({data.availabilityPct}%)</li>
          <li>Unplanned absence: {data.unplannedAbsence} ({data.unplannedPct}%)</li>
          <li>Planned leave: {data.plannedLeave} ({data.plannedPct}%)</li>
          <li>Total unavailable: {data.unavailable}</li>
          {data.overlapEmpNos.length > 0 && (
            <li className="text-amber-700">Overlap flagged: {data.overlapEmpNos.length}</li>
          )}
        </ul>
      ) : (
        <p className="mt-1 text-amber-700">Manpower not configured</p>
      )}
    </div>
  );
}

export function AvailabilityCard({ data, highlighted, onClick }: Props) {
  const chartData = data.configured
    ? [
        { name: "Available", value: Math.max(0, data.available ?? 0) },
        { name: "Unplanned Absence", value: Math.max(0, data.unplannedAbsence) },
        { name: "Planned Leave", value: Math.max(0, data.plannedLeave) },
      ]
    : [{ name: "Not configured", value: 1 }];

  const colors = data.configured ? [AVAILABLE_COLOR, UNPLANNED_COLOR, PLANNED_COLOR] : ["#E2E8F0"];

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col items-center rounded-xl border bg-card p-3 text-left shadow-sm transition hover:border-sky-300 hover:shadow-md",
        highlighted && "ring-2 ring-sky-400",
        data.overCapacity && "border-amber-400",
        data.shortageLevel === "warning" && "border-amber-300",
        data.shortageLevel === "critical" && "border-red-400",
      )}
    >
      <div className="w-full truncate text-center text-sm font-semibold">{data.warehouse}</div>
      <div className="relative mt-1 h-[120px] w-[120px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={chartData}
              dataKey="value"
              nameKey="name"
              innerRadius={34}
              outerRadius={52}
              paddingAngle={data.configured ? 1 : 0}
              stroke="none"
              isAnimationActive
            >
              {chartData.map((_, i) => (
                <Cell key={i} fill={colors[i % colors.length]} />
              ))}
            </Pie>
            <Tooltip content={<AvailabilityTooltip data={data} />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          {data.configured ? (
            <>
              <span className="text-lg font-bold tabular-nums leading-none">{data.availabilityPct}%</span>
              <span className="text-[10px] text-muted-foreground">Available</span>
            </>
          ) : (
            <span className="max-w-[4.5rem] text-center text-[10px] font-medium leading-tight text-amber-700">Not configured</span>
          )}
        </div>
      </div>
      <div className="mt-1 text-sm font-semibold tabular-nums">{data.displayValue}</div>
      <div className="text-[10px] text-muted-foreground">Total / Unavailable</div>
      {data.configured && (
        <div className="mt-1 flex flex-wrap justify-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
          <span>
            <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: AVAILABLE_COLOR }} />
            Avail <span className="font-medium text-foreground">{data.available}</span>
          </span>
          <span>
            <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: UNPLANNED_COLOR }} />
            Unplanned <span className="font-medium text-foreground">{data.unplannedAbsence}</span>
          </span>
          <span>
            <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: PLANNED_COLOR }} />
            Planned <span className="font-medium text-foreground">{data.plannedLeave}</span>
          </span>
        </div>
      )}
      {data.shortageLevel === "warning" && (
        <div className="mt-1 text-[10px] font-medium text-amber-700">
          Warning{data.staffNeededForNormal ? ` · need +${data.staffNeededForNormal}` : ""}
        </div>
      )}
      {data.shortageLevel === "critical" && (
        <div className="mt-1 text-[10px] font-medium text-red-600">
          Critical{data.staffNeededForNormal ? ` · need +${data.staffNeededForNormal}` : ""}
        </div>
      )}
      {data.overCapacity && <div className="mt-1 text-[10px] font-medium text-amber-700">Unavailable exceeds manpower</div>}
    </button>
  );
}
