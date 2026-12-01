import type { ManpowerDashboard } from "./manpower";
import { AVAILABLE_COLOR, UNAVAILABLE_COLOR } from "./manpower";
import { renderDoughnutDataUrl } from "./chart-image";
import { formatReportDate, formatReportPeriod } from "./report";
import type { StaffStatusEntry } from "./types";

export type AbsenceExportFilters = {
  dateFrom: string;
  dateTo: string;
  location: string | "all";
  absenceType: string | "all";
  companyName?: string;
};

function fileStem(filters: AbsenceExportFilters): string {
  const day = filters.dateFrom === filters.dateTo ? filters.dateFrom : `${filters.dateFrom}_to_${filters.dateTo}`;
  return `Daily_Manpower_Report_${day}`;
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

function filterDetails(entries: StaffStatusEntry[], filters: AbsenceExportFilters): StaffStatusEntry[] {
  return entries
    .filter((e) => e.date >= filters.dateFrom && e.date <= filters.dateTo)
    .filter((e) => filters.location === "all" || e.warehouse === filters.location)
    .filter((e) => filters.absenceType === "all" || e.reason === filters.absenceType)
    .sort((a, b) => a.date.localeCompare(b.date) || a.warehouse.localeCompare(b.warehouse) || a.empName.localeCompare(b.empName));
}

function chartPng(loc: ManpowerDashboard["locations"][0] | ManpowerDashboard["overall"]): string {
  if (!loc.configured || loc.available == null) {
    return renderDoughnutDataUrl({ available: 0, unavailable: 0, pctLabel: "—" });
  }
  return renderDoughnutDataUrl({
    available: loc.available,
    unavailable: loc.unavailable,
    pctLabel: `${loc.availabilityPct}%`,
  });
}

export function downloadManpowerReportCsv(
  dashboard: ManpowerDashboard,
  entries: StaffStatusEntry[],
  filters: AbsenceExportFilters,
): void {
  const details = filterDetails(entries, filters);
  const lines: string[] = [];
  lines.push("Daily Staff Absence and Manpower Availability Report");
  lines.push(`Company,${csvEscape(filters.companyName || "WareOps")}`);
  lines.push(`Period,${csvEscape(formatReportPeriod(filters.dateFrom, filters.dateTo))}`);
  lines.push(`Location,${csvEscape(filters.location === "all" ? "All Locations" : filters.location)}`);
  lines.push(`Generated,${csvEscape(new Date().toLocaleString())}`);
  lines.push("");
  lines.push("Overall summary");
  lines.push("Total manpower,Available,Unavailable,Availability %,Absence %");
  lines.push(
    [
      dashboard.overall.totalManpower ?? "",
      dashboard.overall.available ?? "",
      dashboard.overall.unavailable,
      dashboard.overall.availabilityPct ?? "",
      dashboard.overall.absencePct ?? "",
    ].join(","),
  );
  lines.push("");
  lines.push("Location-wise summary");
  lines.push("Location,Total manpower,Available,Unavailable,Availability %,Absence %");
  for (const loc of dashboard.locations) {
    lines.push(
      [
        csvEscape(loc.warehouse),
        loc.totalManpower ?? "",
        loc.available ?? "",
        loc.unavailable,
        loc.availabilityPct ?? "",
        loc.absencePct ?? "",
      ].join(","),
    );
  }
  lines.push("");
  lines.push("Absence details");
  lines.push("Date,Emp No,Emp Name,Warehouse,Absence type,Reason,Remarks");
  for (const e of details) {
    lines.push([e.date, e.empNo, e.empName, e.warehouse, e.reason, e.reason, e.remark].map(csvEscape).join(","));
  }
  downloadBlob(new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), `${fileStem(filters)}.csv`);
}

export async function downloadManpowerReportExcel(
  dashboard: ManpowerDashboard,
  entries: StaffStatusEntry[],
  filters: AbsenceExportFilters,
): Promise<void> {
  const ExcelJS = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.creator = "WareOps";
  wb.created = new Date();

  const dash = wb.addWorksheet("Dashboard");
  dash.getCell("A1").value = filters.companyName || "WareOps";
  dash.getCell("A1").font = { bold: true, size: 14 };
  dash.getCell("A2").value = "Daily Staff Absence and Manpower Availability Report";
  dash.getCell("A3").value = `Period: ${formatReportPeriod(filters.dateFrom, filters.dateTo)}`;
  dash.getCell("A4").value = `Location: ${filters.location === "all" ? "All Locations" : filters.location}`;
  dash.getCell("A5").value = `Generated: ${new Date().toLocaleString()}`;

  dash.getCell("A7").value = "Overall";
  dash.getCell("A7").font = { bold: true };
  dash.getCell("A8").value = "Total manpower";
  dash.getCell("B8").value = dashboard.overall.totalManpower ?? 0;
  dash.getCell("A9").value = "Available";
  dash.getCell("B9").value = dashboard.overall.available ?? 0;
  dash.getCell("A10").value = "Unavailable";
  dash.getCell("B10").value = dashboard.overall.unavailable;
  dash.getCell("A11").value = "Availability %";
  dash.getCell("B11").value = dashboard.overall.availabilityPct ?? 0;
  dash.getCell("A12").value = "Absence %";
  dash.getCell("B12").value = dashboard.overall.absencePct ?? 0;

  // Embed doughnut images
  let imgRow = 14;
  const cards = [...dashboard.locations, dashboard.overall];
  for (const loc of cards) {
    const png = chartPng(loc);
    if (png) {
      const imageId = wb.addImage({ base64: png.replace(/^data:image\/png;base64,/, ""), extension: "png" });
      dash.addImage(imageId, { tl: { col: 0, row: imgRow }, ext: { width: 160, height: 160 } });
      dash.getCell(imgRow + 1, 4).value = loc.warehouse;
      dash.getCell(imgRow + 2, 4).value = loc.displayValue;
      dash.getCell(imgRow + 3, 4).value = loc.configured ? `${loc.availabilityPct}% available` : "Not configured";
      imgRow += 10;
    }
  }
  dash.getColumn(1).width = 22;
  dash.getColumn(2).width = 14;
  dash.getColumn(4).width = 22;

  const summary = wb.addWorksheet("Manpower Summary");
  summary.addRow(["Location", "Total manpower", "Available manpower", "Unavailable manpower", "Availability %", "Absence %"]);
  summary.getRow(1).font = { bold: true };
  let r = 2;
  for (const loc of dashboard.locations) {
    summary.getCell(r, 1).value = loc.warehouse;
    summary.getCell(r, 2).value = loc.totalManpower ?? 0;
    summary.getCell(r, 3).value = loc.available ?? 0;
    summary.getCell(r, 4).value = loc.unavailable;
    summary.getCell(r, 5).value = loc.availabilityPct ?? "";
    summary.getCell(r, 6).value = loc.absencePct ?? "";
    // Also store formula text in comments-friendly columns G/H for auditors
    summary.getCell(r, 7).value = `=MAX(0,B${r}-D${r})`;
    summary.getCell(r, 8).value = `=IF(B${r}=0,"",ROUND(C${r}/B${r}*100,1))`;
    r += 1;
  }
  summary.getCell(1, 7).value = "Available (formula)";
  summary.getCell(1, 8).value = "Avail % (formula)";
  summary.getRow(1).font = { bold: true };
  summary.getCell(r, 1).value = dashboard.overall.warehouse;
  summary.getCell(r, 1).font = { bold: true };
  summary.getCell(r, 2).value = dashboard.overall.totalManpower ?? 0;
  summary.getCell(r, 3).value = dashboard.overall.available ?? 0;
  summary.getCell(r, 4).value = dashboard.overall.unavailable;
  summary.getCell(r, 5).value = dashboard.overall.availabilityPct ?? "";
  summary.getCell(r, 6).value = dashboard.overall.absencePct ?? "";
  summary.views = [{ state: "frozen", ySplit: 1 }];
  summary.autoFilter = { from: "A1", to: `F${r}` };
  for (let c = 1; c <= 6; c++) summary.getColumn(c).width = 18;

  const details = filterDetails(entries, filters);
  const detailSheet = wb.addWorksheet("Absence Details");
  detailSheet.addRow(["Date", "Employee number", "Employee name", "Warehouse / location", "Absence type", "Reason", "Remarks"]);
  detailSheet.getRow(1).font = { bold: true };
  for (const e of details) {
    detailSheet.addRow([e.date, e.empNo, e.empName, e.warehouse, e.reason, e.reason, e.remark]);
  }
  detailSheet.views = [{ state: "frozen", ySplit: 1 }];
  if (details.length) detailSheet.autoFilter = { from: "A1", to: `G${details.length + 1}` };
  for (let c = 1; c <= 7; c++) detailSheet.getColumn(c).width = c === 3 || c === 7 ? 22 : 16;

  // Native-style chart data table for Excel users who want to insert charts; formulas keep values consistent.
  const chartData = wb.addWorksheet("Chart Data");
  chartData.getCell("A1").value = "Series";
  chartData.getCell("B1").value = "Available";
  chartData.getCell("C1").value = "Unavailable";
  chartData.getCell("B1").font = { color: { argb: "FF29966B" }, bold: true };
  chartData.getCell("C1").font = { color: { argb: "FFE76B65" }, bold: true };
  let cr = 2;
  for (const loc of cards) {
    chartData.getCell(cr, 1).value = loc.warehouse;
    chartData.getCell(cr, 2).value = loc.available ?? 0;
    chartData.getCell(cr, 3).value = loc.unavailable;
    cr += 1;
  }
  chartData.getColumn(1).width = 20;
  chartData.getColumn(2).width = 12;
  chartData.getColumn(3).width = 14;

  const buffer = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `${fileStem(filters)}.xlsx`,
  );
}

export async function downloadManpowerReportPdf(
  dashboard: ManpowerDashboard,
  entries: StaffStatusEntry[],
  filters: AbsenceExportFilters,
): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const { autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const marginX = 36;
  let y = 36;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(filters.companyName || "WareOps", marginX, y);
  y += 18;
  doc.setFontSize(12);
  doc.text("Daily Staff Absence and Manpower Availability Report", marginX, y);
  y += 16;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Period: ${formatReportPeriod(filters.dateFrom, filters.dateTo)}`, marginX, y);
  y += 14;
  doc.text(`Location: ${filters.location === "all" ? "All Locations" : filters.location}`, marginX, y);
  y += 14;
  doc.text(`Generated: ${new Date().toLocaleString()}`, marginX, y);
  y += 20;

  const o = dashboard.overall;
  doc.setFont("helvetica", "bold");
  doc.text("Overall summary", marginX, y);
  y += 8;
  autoTable(doc, {
    startY: y,
    head: [["Total manpower", "Available", "Unavailable", "Availability %", "Absence %"]],
    body: [[
      String(o.totalManpower ?? "—"),
      String(o.available ?? "—"),
      String(o.unavailable),
      o.availabilityPct != null ? `${o.availabilityPct}%` : "—",
      o.absencePct != null ? `${o.absencePct}%` : "—",
    ]],
    styles: { fontSize: 9, cellPadding: 5 },
    headStyles: { fillColor: [30, 64, 175] },
    margin: { left: marginX, right: marginX },
  });
  y = ((doc as typeof doc & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 16;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("Location-wise charts", marginX, y);
  y += 10;

  const cards = [...dashboard.locations, dashboard.overall];
  let x = marginX;
  const cardW = 170;
  for (const loc of cards) {
    if (x + cardW > doc.internal.pageSize.getWidth() - marginX) {
      x = marginX;
      y += 150;
      if (y > doc.internal.pageSize.getHeight() - 160) {
        doc.addPage();
        y = 40;
      }
    }
    const png = chartPng(loc);
    if (png) doc.addImage(png, "PNG", x, y, 100, 100);
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(15, 23, 42);
    doc.text(loc.warehouse, x + 105, y + 20, { maxWidth: 60 });
    doc.setFont("helvetica", "normal");
    doc.text(loc.displayValue, x + 105, y + 36);
    doc.setTextColor(100);
    doc.text(loc.configured ? `${loc.availabilityPct}% available` : "Not configured", x + 105, y + 50, { maxWidth: 60 });
    doc.setTextColor(0);
    // legend swatches
    doc.setFillColor(AVAILABLE_COLOR);
    doc.rect(x + 105, y + 62, 8, 8, "F");
    doc.setFillColor(UNAVAILABLE_COLOR);
    doc.rect(x + 105, y + 76, 8, 8, "F");
    doc.setFontSize(8);
    doc.text("Available", x + 116, y + 69);
    doc.text("Unavailable", x + 116, y + 83);
    x += cardW;
  }
  y += 140;
  if (y > doc.internal.pageSize.getHeight() - 120) {
    doc.addPage();
    y = 40;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(0);
  doc.text("Location-wise summary", marginX, y);
  y += 6;
  autoTable(doc, {
    startY: y,
    head: [["Location", "Total", "Available", "Unavailable", "Avail %", "Absent %"]],
    body: dashboard.locations.map((loc) => [
      loc.warehouse,
      String(loc.totalManpower ?? "—"),
      String(loc.available ?? "—"),
      String(loc.unavailable),
      loc.availabilityPct != null ? `${loc.availabilityPct}%` : "—",
      loc.absencePct != null ? `${loc.absencePct}%` : "—",
    ]),
    styles: { fontSize: 9, cellPadding: 4 },
    headStyles: { fillColor: [30, 64, 175] },
    margin: { left: marginX, right: marginX },
  });
  y = ((doc as typeof doc & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 18;

  if (y > doc.internal.pageSize.getHeight() - 80) {
    doc.addPage();
    y = 40;
  }
  doc.setFont("helvetica", "bold");
  doc.text("Detailed absence records", marginX, y);
  y += 6;
  const details = filterDetails(entries, filters);
  autoTable(doc, {
    startY: y,
    head: [["Date", "Emp No", "Emp Name", "Location", "Absence type", "Remarks"]],
    body: details.length
      ? details.map((e) => [formatReportDate(e.date), e.empNo, e.empName, e.warehouse, e.reason, e.remark || "—"])
      : [["—", "—", "No records", "—", "—", "—"]],
    styles: { fontSize: 8, cellPadding: 3, overflow: "linebreak" },
    headStyles: { fillColor: [30, 64, 175] },
    margin: { left: marginX, right: marginX },
  });

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`Page ${i} of ${pageCount}`, marginX, doc.internal.pageSize.getHeight() - 14);
  }

  doc.save(`${fileStem(filters)}.pdf`);
}
