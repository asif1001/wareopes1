import { AVAILABLE_COLOR, PLANNED_COLOR, UNPLANNED_COLOR } from "./manpower";

/** Draw a 3-segment doughnut chart to a canvas and return a PNG data URL. */
export function renderDoughnutDataUrl(options: {
  available: number;
  unplannedAbsence: number;
  plannedLeave: number;
  /** @deprecated prefer unplannedAbsence */
  unavailable?: number;
  pctLabel: string;
  size?: number;
}): string {
  const size = options.size ?? 220;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const avail = Math.max(0, options.available);
  const unplanned = Math.max(0, options.unplannedAbsence ?? options.unavailable ?? 0);
  const planned = Math.max(0, options.plannedLeave ?? 0);
  const total = avail + unplanned + planned;
  const cx = size / 2;
  const cy = size / 2;
  const outer = size * 0.38;
  const inner = size * 0.24;

  ctx.clearRect(0, 0, size, size);

  if (total <= 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, outer, 0, Math.PI * 2);
    ctx.arc(cx, cy, inner, 0, Math.PI * 2, true);
    ctx.fillStyle = "#E2E8F0";
    ctx.fill();
  } else {
    let angle = -Math.PI / 2;
    const slices = [
      { value: avail, color: AVAILABLE_COLOR },
      { value: unplanned, color: UNPLANNED_COLOR },
      { value: planned, color: PLANNED_COLOR },
    ];
    for (const slice of slices) {
      if (slice.value <= 0) continue;
      const sweep = (slice.value / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, outer, angle, angle + sweep);
      ctx.closePath();
      ctx.fillStyle = slice.color;
      ctx.fill();
      angle += sweep;
    }
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(cx, cy, inner, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
  }

  ctx.fillStyle = "#0F172A";
  ctx.font = `bold ${Math.round(size * 0.12)}px Helvetica, Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(options.pctLabel, cx, cy - size * 0.04);
  ctx.fillStyle = "#64748B";
  ctx.font = `${Math.round(size * 0.055)}px Helvetica, Arial, sans-serif`;
  ctx.fillText("Available", cx, cy + size * 0.08);

  return canvas.toDataURL("image/png");
}
