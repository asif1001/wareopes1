import type { StaffStatusDailyReport, StaffStatusEntry, StaffStatusLocationSummary } from "./types";
import { STAFF_STATUS_WAREHOUSES } from "./types";

export function buildDailyAbsenceReport(
  dateFrom: string,
  entries: StaffStatusEntry[],
  warehouseFilter?: string,
  dateTo?: string,
): StaffStatusDailyReport {
  const end = dateTo && dateTo >= dateFrom ? dateTo : dateFrom;
  const filtered = entries.filter(
    (e) => e.date >= dateFrom && e.date <= end && (!warehouseFilter || e.warehouse === warehouseFilter),
  );
  const map = new Map<string, StaffStatusEntry[]>();

  for (const wh of STAFF_STATUS_WAREHOUSES) map.set(wh, []);
  for (const entry of filtered) {
    const key = entry.warehouse || "Other";
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(entry);
  }

  const sortLocations = (list: StaffStatusLocationSummary[]) =>
    list.sort((a, b) => {
      const ai = STAFF_STATUS_WAREHOUSES.indexOf(a.warehouse as (typeof STAFF_STATUS_WAREHOUSES)[number]);
      const bi = STAFF_STATUS_WAREHOUSES.indexOf(b.warehouse as (typeof STAFF_STATUS_WAREHOUSES)[number]);
      const ao = ai === -1 ? 999 : ai;
      const bo = bi === -1 ? 999 : bi;
      return ao - bo || a.warehouse.localeCompare(b.warehouse);
    });

  let byLocation: StaffStatusLocationSummary[] = [...map.entries()].map(([warehouse, list]) => ({
    warehouse,
    count: list.length,
    entries: list
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date) || a.empName.localeCompare(b.empName) || a.empNo.localeCompare(b.empNo)),
  }));

  byLocation = byLocation.filter(
    (g) => g.count > 0 || STAFF_STATUS_WAREHOUSES.includes(g.warehouse as (typeof STAFF_STATUS_WAREHOUSES)[number]),
  );
  if (warehouseFilter) byLocation = byLocation.filter((g) => g.warehouse === warehouseFilter);
  sortLocations(byLocation);

  return {
    date: dateFrom,
    dateTo: end,
    total: filtered.length,
    byLocation,
  };
}

export function formatReportDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatReportPeriod(dateFrom: string, dateTo?: string): string {
  const end = dateTo && dateTo !== dateFrom ? dateTo : null;
  if (!end) return formatReportDate(dateFrom);
  return `${formatReportDate(dateFrom)} – ${formatReportDate(end)}`;
}

function reportFileStem(report: StaffStatusDailyReport): string {
  return report.dateTo && report.dateTo !== report.date
    ? `staff-absence-${report.date}_to_${report.dateTo}`
    : `staff-absence-${report.date}`;
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

function csvEscape(value: string | number): string {
  const s = String(value ?? "");
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function downloadAbsenceReportCsv(report: StaffStatusDailyReport): void {
  const lines: string[] = [];
  lines.push(`Staff Absence Report`);
  lines.push(`Period,${csvEscape(formatReportPeriod(report.date, report.dateTo))}`);
  lines.push(`Total absent,${report.total}`);
  lines.push("");
  lines.push("Location summary");
  lines.push("Warehouse / Location,Absent count");
  for (const loc of report.byLocation) {
    lines.push(`${csvEscape(loc.warehouse)},${loc.count}`);
  }
  lines.push("");
  lines.push("Detailed records");
  lines.push("Date,Warehouse / Location,Emp No / CPR No,Emp Name,Source,Reason,Remark,Created by,Last modified by");
  for (const loc of report.byLocation) {
    for (const e of loc.entries) {
      lines.push(
        [
          e.date,
          e.warehouse,
          e.empNo,
          e.empName,
          e.source,
          e.reason,
          e.remark,
          e.createdByName,
          e.updatedByName || e.createdByName,
        ]
          .map(csvEscape)
          .join(","),
      );
    }
  }
  downloadBlob(new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), `${reportFileStem(report)}.csv`);
}

export async function downloadAbsenceReportExcel(report: StaffStatusDailyReport): Promise<void> {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();

  const summaryRows: (string | number)[][] = [
    ["Staff Absence Report"],
    ["Period", formatReportPeriod(report.date, report.dateTo)],
    ["Total absent (all locations)", report.total],
    [],
    ["Warehouse / Location", "Absent count"],
    ...report.byLocation.map((loc) => [loc.warehouse, loc.count]),
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet["!cols"] = [{ wch: 28 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, "Summary");

  const detailRows: (string | number)[][] = [
    ["Date", "Warehouse / Location", "Emp No / CPR No", "Emp Name", "Source", "Reason", "Remark", "Created by", "Last modified by"],
  ];
  for (const loc of report.byLocation) {
    for (const e of loc.entries) {
      detailRows.push([
        e.date,
        e.warehouse,
        e.empNo,
        e.empName,
        e.source,
        e.reason,
        e.remark,
        e.createdByName,
        e.updatedByName || e.createdByName,
      ]);
    }
  }
  if (detailRows.length === 1) detailRows.push(["—", "No records", "", "", "", "", "", "", ""]);
  const detailSheet = XLSX.utils.aoa_to_sheet(detailRows);
  detailSheet["!cols"] = [
    { wch: 12 },
    { wch: 18 },
    { wch: 16 },
    { wch: 22 },
    { wch: 14 },
    { wch: 16 },
    { wch: 24 },
    { wch: 18 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, detailSheet, "Details");

  XLSX.writeFile(wb, `${reportFileStem(report)}.xlsx`);
}

export async function downloadAbsenceReportPdf(report: StaffStatusDailyReport): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const { autoTable } = await import("jspdf-autotable");

  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const marginX = 40;
  let y = 40;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("Staff Absence Report", marginX, y);
  y += 22;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(`Period: ${formatReportPeriod(report.date, report.dateTo)}`, marginX, y);
  y += 16;
  doc.text(`Total absent across all locations: ${report.total}`, marginX, y);
  y += 20;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Location summary", marginX, y);
  y += 8;

  autoTable(doc, {
    startY: y,
    head: [["Warehouse / Location", "Absent staff"]],
    body: report.byLocation.length
      ? report.byLocation.map((loc) => [loc.warehouse, String(loc.count)])
      : [["—", "0"]],
    styles: { fontSize: 10, cellPadding: 6 },
    headStyles: { fillColor: [30, 64, 175], textColor: 255 },
    margin: { left: marginX, right: marginX },
  });

  const afterSummary = (doc as typeof doc & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
  y = afterSummary + 24;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Detailed records", marginX, y);
  y += 8;

  const detailBody: string[][] = [];
  for (const loc of report.byLocation) {
    for (const e of loc.entries) {
      detailBody.push([e.date, e.warehouse, e.empNo, e.empName, e.reason, e.remark || "—", e.createdByName || "—"]);
    }
  }

  autoTable(doc, {
    startY: y,
    head: [["Date", "W/H", "Emp No / CPR", "Emp Name", "Reason", "Remark", "Created by"]],
    body: detailBody.length ? detailBody : [["—", "—", "—", "No records for this period", "—", "—", "—"]],
    styles: { fontSize: 9, cellPadding: 5, overflow: "linebreak" },
    headStyles: { fillColor: [30, 64, 175], textColor: 255 },
    columnStyles: {
      0: { cellWidth: 70 },
      1: { cellWidth: 60 },
      2: { cellWidth: 80 },
      3: { cellWidth: 100 },
      4: { cellWidth: 80 },
      5: { cellWidth: 130 },
      6: { cellWidth: 90 },
    },
    margin: { left: marginX, right: marginX },
  });

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`Generated ${new Date().toLocaleString()} · Page ${i} of ${pageCount}`, marginX, doc.internal.pageSize.getHeight() - 16);
  }

  doc.save(`${reportFileStem(report)}.pdf`);
}
