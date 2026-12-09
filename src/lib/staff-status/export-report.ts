import type { ManpowerDashboard, ManpowerTotals } from "./manpower";
import { AVAILABLE_COLOR, PLANNED_COLOR, UNPLANNED_COLOR, buildManpowerForecast } from "./manpower";
import { renderDoughnutDataUrl } from "./chart-image";
import {
  expectedReturnDate,
  plannedLeaveStatus,
  remainingLeaveDays,
  type PlannedLeaveRecord,
} from "./planned-leave";
import { formatReportDate, formatReportPeriod } from "./report";
import type { StaffStatusEntry } from "./types";

export type AbsenceExportFilters = {
  dateFrom: string;
  dateTo: string;
  location: string | "all";
  absenceType: string | "all";
  companyName?: string;
};

export type VacationExportFilters = {
  asOfDate: string;
  location: string | "all";
  companyName?: string;
};

function fileStem(filters: AbsenceExportFilters): string {
  const day = filters.dateFrom === filters.dateTo ? filters.dateFrom : `${filters.dateFrom}_to_${filters.dateTo}`;
  return `Daily_Manpower_Report_${day}`;
}

function vacationStem(filters: VacationExportFilters): string {
  return `Vacation_Plan_Report_${filters.asOfDate}`;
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

function filterPlannedLeave(records: PlannedLeaveRecord[], filters: AbsenceExportFilters): PlannedLeaveRecord[] {
  return records
    .filter((r) => filters.location === "all" || r.warehouse === filters.location)
    .filter((r) => {
      const end = r.actualReturnDate ? r.actualReturnDate : r.endDate;
      return r.startDate <= filters.dateTo && end >= filters.dateFrom;
    })
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.empName.localeCompare(b.empName));
}

function chartPng(loc: ManpowerDashboard["locations"][0] | ManpowerDashboard["overall"]): string {
  if (!loc.configured || loc.available == null) {
    return renderDoughnutDataUrl({
      available: 0,
      unplannedAbsence: 0,
      plannedLeave: 0,
      pctLabel: "-",
    });
  }
  return renderDoughnutDataUrl({
    available: loc.available,
    unplannedAbsence: loc.unplannedAbsence,
    plannedLeave: loc.plannedLeave,
    pctLabel: `${loc.availabilityPct}%`,
  });
}

function summaryRow(loc: ManpowerDashboard["locations"][0] | ManpowerDashboard["overall"]) {
  return [
    loc.warehouse,
    loc.totalManpower ?? "",
    loc.available ?? "",
    loc.unplannedAbsence,
    loc.plannedLeave,
    loc.unavailable,
    loc.availabilityPct ?? "",
    loc.unplannedPct ?? "",
    loc.plannedPct ?? "",
  ];
}

export function downloadManpowerReportCsv(
  dashboard: ManpowerDashboard,
  entries: StaffStatusEntry[],
  filters: AbsenceExportFilters,
  plannedLeave: PlannedLeaveRecord[] = [],
): void {
  const details = filterDetails(entries, filters);
  const leave = filterPlannedLeave(plannedLeave, filters);
  const asOf = filters.dateTo;
  const lines: string[] = [];
  lines.push("Daily Staff Absence and Manpower Availability Report");
  lines.push(`Company,${csvEscape(filters.companyName || "WareOps")}`);
  lines.push(`Period,${csvEscape(formatReportPeriod(filters.dateFrom, filters.dateTo))}`);
  lines.push(`Location,${csvEscape(filters.location === "all" ? "All Locations" : filters.location)}`);
  lines.push(`Generated,${csvEscape(new Date().toLocaleString())}`);
  lines.push("");
  lines.push("Overall summary");
  lines.push(
    "Warehouse or Location,Total Configured Manpower,Available Manpower,Unplanned Absence,Planned Leave,Total Unavailable,Availability %,Unplanned Absence %,Planned Leave %",
  );
  lines.push(summaryRow(dashboard.overall).map(csvEscape).join(","));
  lines.push("");
  lines.push("Location-wise summary");
  lines.push(
    "Warehouse or Location,Total Configured Manpower,Available Manpower,Unplanned Absence,Planned Leave,Total Unavailable,Availability %,Unplanned Absence %,Planned Leave %",
  );
  for (const loc of dashboard.locations) {
    lines.push(summaryRow(loc).map(csvEscape).join(","));
  }
  lines.push("");
  lines.push("Unplanned absence details");
  lines.push("Date,Emp No,Emp Name,Source,Warehouse,Absence type,Reason,Remarks");
  for (const e of details) {
    lines.push([e.date, e.empNo, e.empName, e.source, e.warehouse, e.reason, e.reason, e.remark].map(csvEscape).join(","));
  }
  lines.push("");
  lines.push("Planned leave details");
  lines.push("Emp No,Emp Name,Source,Warehouse,Leave Type,Start,End,Status,Remarks,Created By");
  for (const r of leave) {
    lines.push(
      [
        r.empNo,
        r.empName,
        r.source,
        r.warehouse,
        r.leaveType,
        r.startDate,
        r.endDate,
        plannedLeaveStatus(r, asOf),
        r.remarks,
        r.createdByName,
      ]
        .map(csvEscape)
        .join(","),
    );
  }
  downloadBlob(new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), `${fileStem(filters)}.csv`);
}

function hexToArgb(hex: string): string {
  return `FF${hex.replace("#", "").toUpperCase()}`;
}

function styleHeaderRow(
  sheet: import("exceljs").Worksheet,
  rowNumber: number,
  colCount: number,
  fillArgb: string,
) {
  const row = sheet.getRow(rowNumber);
  row.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  row.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  row.height = 22;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fillArgb } };
    cell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  }
}

function styleDataRows(
  sheet: import("exceljs").Worksheet,
  fromRow: number,
  toRow: number,
  colCount: number,
  altArgb: string,
  evenArgb = "FFFFFFFF",
) {
  for (let r = fromRow; r <= toRow; r++) {
    const row = sheet.getRow(r);
    const banded = (r - fromRow) % 2 === 1;
    for (let c = 1; c <= colCount; c++) {
      const cell = row.getCell(c);
      cell.font = { color: { argb: "FF000000" }, size: 11 };
      cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
      cell.border = {
        top: { style: "thin", color: { argb: "FFB4B4B4" } },
        left: { style: "thin", color: { argb: "FFB4B4B4" } },
        bottom: { style: "thin", color: { argb: "FFB4B4B4" } },
        right: { style: "thin", color: { argb: "FFB4B4B4" } },
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: banded ? altArgb : evenArgb },
      };
    }
  }
}

export async function downloadManpowerReportExcel(
  dashboard: ManpowerDashboard,
  entries: StaffStatusEntry[],
  filters: AbsenceExportFilters,
  plannedLeave: PlannedLeaveRecord[] = [],
): Promise<void> {
  const ExcelJS = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.creator = "WareOps";
  wb.created = new Date();
  const asOf = filters.dateTo;
  const leave = filterPlannedLeave(plannedLeave, filters);
  const green = hexToArgb(AVAILABLE_COLOR);
  const red = hexToArgb(UNPLANNED_COLOR);
  const blue = hexToArgb(PLANNED_COLOR);
  const navy = "FF1E40AF";

  const dash = wb.addWorksheet("Dashboard");
  dash.getCell("A1").value = filters.companyName || "WareOps";
  dash.getCell("A1").font = { bold: true, size: 16, color: { argb: navy } };
  dash.getCell("A2").value = "Daily Staff Absence and Manpower Availability Report";
  dash.getCell("A2").font = { bold: true, size: 12 };
  dash.getCell("A3").value = `Period: ${formatReportPeriod(filters.dateFrom, filters.dateTo)}`;
  dash.getCell("A4").value = `Location: ${filters.location === "all" ? "All Locations" : filters.location}`;
  dash.getCell("A5").value = `Generated: ${new Date().toLocaleString()}`;

  dash.getCell("A7").value = "Overall summary";
  dash.getCell("A7").font = { bold: true, size: 12, color: { argb: navy } };
  const overallRows: Array<[string, number | string, string]> = [
    ["Total manpower", dashboard.overall.totalManpower ?? 0, "FF334155"],
    ["Available", dashboard.overall.available ?? 0, green],
    ["Unplanned absence", dashboard.overall.unplannedAbsence, red],
    ["Planned leave", dashboard.overall.plannedLeave, blue],
    ["Total unavailable", dashboard.overall.unavailable, "FF64748B"],
    ["Availability %", dashboard.overall.availabilityPct ?? 0, green],
  ];
  overallRows.forEach(([label, value, color], i) => {
    const row = 8 + i;
    dash.getCell(row, 1).value = label;
    dash.getCell(row, 1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    dash.getCell(row, 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: color } };
    dash.getCell(row, 2).value = value;
    dash.getCell(row, 2).font = { bold: true };
    dash.getCell(row, 2).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
    dash.getCell(row, 1).border = {
      top: { style: "thin", color: { argb: "FFE2E8F0" } },
      left: { style: "thin", color: { argb: "FFE2E8F0" } },
      bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
      right: { style: "thin", color: { argb: "FFE2E8F0" } },
    };
    dash.getCell(row, 2).border = {
      top: { style: "thin", color: { argb: "FFE2E8F0" } },
      left: { style: "thin", color: { argb: "FFE2E8F0" } },
      bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
      right: { style: "thin", color: { argb: "FFE2E8F0" } },
    };
  });

  let imgRow = 16;
  const cards = [...dashboard.locations, dashboard.overall];
  for (const loc of cards) {
    const png = chartPng(loc);
    if (png) {
      const imageId = wb.addImage({ base64: png.replace(/^data:image\/png;base64,/, ""), extension: "png" });
      dash.addImage(imageId, { tl: { col: 0, row: imgRow }, ext: { width: 160, height: 160 } });
      dash.getCell(imgRow + 1, 4).value = loc.warehouse;
      dash.getCell(imgRow + 1, 4).font = { bold: true, size: 12 };
      dash.getCell(imgRow + 2, 4).value = loc.displayValue;
      dash.getCell(imgRow + 3, 4).value = loc.configured ? `${loc.availabilityPct}% available` : "Not configured";
      dash.getCell(imgRow + 4, 4).value = `Unplanned ${loc.unplannedAbsence} / Planned ${loc.plannedLeave}`;
      dash.getCell(imgRow + 4, 4).font = { color: { argb: blue } };
      imgRow += 10;
    }
  }
  dash.getColumn(1).width = 22;
  dash.getColumn(2).width = 14;
  dash.getColumn(4).width = 28;

  const summary = wb.addWorksheet("Manpower Summary");
  summary.addRow([
    "Location",
    "Total manpower",
    "Available",
    "Unplanned absence",
    "Planned leave",
    "Total unavailable",
    "Availability %",
    "Unplanned %",
    "Planned %",
  ]);
  styleHeaderRow(summary, 1, 9, navy);
  summary.getCell(1, 3).fill = { type: "pattern", pattern: "solid", fgColor: { argb: green } };
  summary.getCell(1, 4).fill = { type: "pattern", pattern: "solid", fgColor: { argb: red } };
  summary.getCell(1, 5).fill = { type: "pattern", pattern: "solid", fgColor: { argb: blue } };
  let r = 2;
  for (const loc of dashboard.locations) {
    summary.getCell(r, 1).value = loc.warehouse;
    summary.getCell(r, 2).value = loc.totalManpower ?? 0;
    summary.getCell(r, 3).value = loc.available ?? 0;
    summary.getCell(r, 4).value = loc.unplannedAbsence;
    summary.getCell(r, 5).value = loc.plannedLeave;
    summary.getCell(r, 6).value = { formula: `D${r}+E${r}` };
    summary.getCell(r, 7).value = { formula: `IF(B${r}=0,"",ROUND(C${r}/B${r}*100,1))` };
    summary.getCell(r, 8).value = { formula: `IF(B${r}=0,"",ROUND(D${r}/B${r}*100,1))` };
    summary.getCell(r, 9).value = { formula: `IF(B${r}=0,"",ROUND(E${r}/B${r}*100,1))` };
    r += 1;
  }
  summary.getCell(r, 1).value = dashboard.overall.warehouse;
  summary.getCell(r, 1).font = { bold: true };
  summary.getCell(r, 2).value = dashboard.overall.totalManpower ?? 0;
  summary.getCell(r, 3).value = dashboard.overall.available ?? 0;
  summary.getCell(r, 4).value = dashboard.overall.unplannedAbsence;
  summary.getCell(r, 5).value = dashboard.overall.plannedLeave;
  summary.getCell(r, 6).value = dashboard.overall.unavailable;
  summary.getCell(r, 7).value = dashboard.overall.availabilityPct ?? "";
  summary.getCell(r, 8).value = dashboard.overall.unplannedPct ?? "";
  summary.getCell(r, 9).value = dashboard.overall.plannedPct ?? "";
  styleDataRows(summary, 2, r, 9, "FFEEF2FF");
  for (let c = 3; c <= 5; c++) {
    summary.getCell(r, c).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: c === 3 ? "FFDCFCE7" : c === 4 ? "FFFEE2E2" : "FFDBEAFE" },
    };
  }
  summary.views = [{ state: "frozen", ySplit: 1 }];
  summary.autoFilter = { from: "A1", to: `I${r}` };
  for (let c = 1; c <= 9; c++) summary.getColumn(c).width = 16;

  // Absence list: Excel table look ? dark blue header, white / light-blue banded rows
  const absenceHeader = "FF1F4E78";
  const absenceBand = "FFD9E1F2";
  const details = filterDetails(entries, filters);
  const detailSheet = wb.addWorksheet("Unplanned Absence");
  detailSheet.addRow([
    "Date",
    "Employee number",
    "Employee name",
    "Source",
    "Warehouse / location",
    "Absence type",
    "Reason",
    "Remarks",
  ]);
  styleHeaderRow(detailSheet, 1, 8, absenceHeader);
  for (const e of details) {
    detailSheet.addRow([e.date, e.empNo, e.empName, e.source, e.warehouse, e.reason, e.reason, e.remark]);
  }
  if (details.length) styleDataRows(detailSheet, 2, details.length + 1, 8, absenceBand);
  detailSheet.views = [{ state: "frozen", ySplit: 1 }];
  if (details.length) detailSheet.autoFilter = { from: "A1", to: `H${details.length + 1}` };
  for (let c = 1; c <= 8; c++) detailSheet.getColumn(c).width = c === 3 || c === 8 ? 22 : 14;

  const leaveSheet = wb.addWorksheet("Planned Leave");
  leaveSheet.addRow([
    "Employee number",
    "Employee name",
    "Source",
    "Warehouse",
    "Leave type",
    "Start date",
    "End date",
    "Expected return",
    "Remaining days",
    "Status",
    "Remarks",
    "Created by",
  ]);
  styleHeaderRow(leaveSheet, 1, 12, blue);
  for (const rec of leave) {
    leaveSheet.addRow([
      rec.empNo,
      rec.empName,
      rec.source || "",
      rec.warehouse,
      rec.leaveType,
      rec.startDate,
      rec.endDate,
      expectedReturnDate(rec) ?? "",
      remainingLeaveDays(rec, asOf),
      plannedLeaveStatus(rec, asOf),
      rec.remarks,
      rec.createdByName,
    ]);
  }
  if (leave.length) styleDataRows(leaveSheet, 2, leave.length + 1, 12, "FFDBEAFE");
  leaveSheet.views = [{ state: "frozen", ySplit: 1 }];
  if (leave.length) leaveSheet.autoFilter = { from: "A1", to: `L${leave.length + 1}` };
  for (let c = 1; c <= 12; c++) leaveSheet.getColumn(c).width = c === 2 || c === 11 ? 22 : 14;

  const chartData = wb.addWorksheet("Chart Data");
  chartData.getCell("A1").value = "Series";
  chartData.getCell("B1").value = "Available";
  chartData.getCell("C1").value = "Unplanned Absence";
  chartData.getCell("D1").value = "Planned Leave";
  styleHeaderRow(chartData, 1, 4, navy);
  chartData.getCell("B1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: green } };
  chartData.getCell("C1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: red } };
  chartData.getCell("D1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: blue } };
  let cr = 2;
  for (const loc of cards) {
    chartData.getCell(cr, 1).value = loc.warehouse;
    chartData.getCell(cr, 2).value = loc.available ?? 0;
    chartData.getCell(cr, 3).value = loc.unplannedAbsence;
    chartData.getCell(cr, 4).value = loc.plannedLeave;
    cr += 1;
  }
  if (cr > 2) styleDataRows(chartData, 2, cr - 1, 4, "FFF1F5F9");
  chartData.getColumn(1).width = 20;
  chartData.getColumn(2).width = 12;
  chartData.getColumn(3).width = 18;
  chartData.getColumn(4).width = 14;

  const forecastSheet = wb.addWorksheet("Manpower Forecast");
  forecastSheet.getCell("A1").value = "Expected availability (planned leave only - not confirmed attendance)";
  forecastSheet.getCell("A1").font = { bold: true, color: { argb: navy } };
  forecastSheet.getCell("A2").value = `From ${filters.dateTo} - next 7 days`;
  forecastSheet.addRow([]);
  forecastSheet.addRow(["Date", "Location", "Configured", "Planned leave", "Expected available", "Expected avail %"]);
  styleHeaderRow(forecastSheet, 4, 6, blue);
  forecastSheet.getCell(4, 5).fill = { type: "pattern", pattern: "solid", fgColor: { argb: green } };
  let fr = 5;
  for (let i = 0; i < 7; i++) {
    const [y, m, d] = filters.dateTo.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + i);
    const date = dt.toISOString().slice(0, 10);
    for (const loc of dashboard.locations) {
      const plannedOnDay = leave.filter(
        (rec) =>
          !rec.isCancelled &&
          rec.warehouse === loc.warehouse &&
          rec.startDate <= date &&
          (rec.actualReturnDate ? date < rec.actualReturnDate : date <= rec.endDate),
      ).length;
      const total = loc.totalManpower ?? 0;
      const available = total > 0 ? Math.max(0, total - plannedOnDay) : "";
      const pct = total > 0 ? Math.round((Number(available) / total) * 1000) / 10 : "";
      forecastSheet.addRow([date, loc.warehouse, total || "", plannedOnDay, available, pct]);
      fr += 1;
    }
  }
  if (fr > 5) styleDataRows(forecastSheet, 5, fr - 1, 6, "FFDBEAFE");
  for (let c = 1; c <= 6; c++) forecastSheet.getColumn(c).width = 16;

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
  plannedLeave: PlannedLeaveRecord[] = [],
): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const { autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const marginX = 36;
  let y = 36;
  const asOf = filters.dateTo;
  const leave = filterPlannedLeave(plannedLeave, filters);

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
    head: [["Total", "Available", "Unplanned", "Planned", "Unavailable", "Avail %", "Unplanned %", "Planned %"]],
    body: [[
      String(o.totalManpower ?? "-"),
      String(o.available ?? "-"),
      String(o.unplannedAbsence),
      String(o.plannedLeave),
      String(o.unavailable),
      o.availabilityPct != null ? `${o.availabilityPct}%` : "-",
      o.unplannedPct != null ? `${o.unplannedPct}%` : "-",
      o.plannedPct != null ? `${o.plannedPct}%` : "-",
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
      y += 160;
      if (y > doc.internal.pageSize.getHeight() - 170) {
        doc.addPage();
        y = 40;
      }
    }
    const png = chartPng(loc);
    if (png) doc.addImage(png, "PNG", x, y, 100, 100);
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(15, 23, 42);
    doc.text(loc.warehouse, x + 105, y + 18, { maxWidth: 60 });
    doc.setFont("helvetica", "normal");
    doc.text(loc.displayValue, x + 105, y + 34);
    doc.setTextColor(100);
    doc.text(loc.configured ? `${loc.availabilityPct}% available` : "Not configured", x + 105, y + 48, { maxWidth: 60 });
    doc.setTextColor(0);
    doc.setFillColor(AVAILABLE_COLOR);
    doc.rect(x + 105, y + 58, 8, 8, "F");
    doc.setFillColor(UNPLANNED_COLOR);
    doc.rect(x + 105, y + 72, 8, 8, "F");
    doc.setFillColor(PLANNED_COLOR);
    doc.rect(x + 105, y + 86, 8, 8, "F");
    doc.setFontSize(8);
    doc.text("Available", x + 116, y + 65);
    doc.text("Unplanned", x + 116, y + 79);
    doc.text("Planned", x + 116, y + 93);
    x += cardW;
  }
  y += 150;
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
    head: [["Location", "Total", "Avail", "Unplanned", "Planned", "Unavail", "Avail %"]],
    body: dashboard.locations.map((loc) => [
      loc.warehouse,
      String(loc.totalManpower ?? "-"),
      String(loc.available ?? "-"),
      String(loc.unplannedAbsence),
      String(loc.plannedLeave),
      String(loc.unavailable),
      loc.availabilityPct != null ? `${loc.availabilityPct}%` : "-",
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
  doc.text("Unplanned absence records", marginX, y);
  y += 6;
  const details = filterDetails(entries, filters);
  autoTable(doc, {
    startY: y,
    head: [["Date", "Emp No", "Emp Name", "Source", "Location", "Absence type", "Remarks"]],
    body: details.length
      ? details.map((e) => [
          formatReportDate(e.date),
          e.empNo,
          e.empName,
          e.source || "-",
          e.warehouse,
          e.reason,
          e.remark || "-",
        ])
      : [["-", "-", "No records", "-", "-", "-", "-"]],
    styles: { fontSize: 8, cellPadding: 3, overflow: "linebreak" },
    headStyles: { fillColor: [30, 64, 175] },
    margin: { left: marginX, right: marginX },
  });
  y = ((doc as typeof doc & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 18;

  if (y > doc.internal.pageSize.getHeight() - 80) {
    doc.addPage();
    y = 40;
  }
  doc.setFont("helvetica", "bold");
  doc.text("Planned annual leave", marginX, y);
  y += 6;
  autoTable(doc, {
    startY: y,
    head: [["Emp No", "Name", "Source", "Location", "Type", "Start", "End", "Status", "Remarks"]],
    body: leave.length
      ? leave.map((rec) => [
          rec.empNo,
          rec.empName,
          rec.source || "-",
          rec.warehouse,
          rec.leaveType,
          formatReportDate(rec.startDate),
          formatReportDate(rec.endDate),
          plannedLeaveStatus(rec, asOf),
          rec.remarks || "-",
        ])
      : [["-", "-", "No planned leave", "-", "-", "-", "-", "-", "-"]],
    styles: { fontSize: 8, cellPadding: 3, overflow: "linebreak" },
    headStyles: { fillColor: [57, 132, 232] },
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

export function downloadVacationReportCsv(
  records: PlannedLeaveRecord[],
  filters: VacationExportFilters,
): void {
  const list =
    filters.location === "all" ? records : records.filter((r) => r.warehouse === filters.location);
  const lines: string[] = [];
  lines.push("Planned Annual Leave / Vacation Report");
  lines.push(`Company,${csvEscape(filters.companyName || "WareOps")}`);
  lines.push(`As of,${csvEscape(filters.asOfDate)}`);
  lines.push(`Location,${csvEscape(filters.location === "all" ? "All Locations" : filters.location)}`);
  lines.push(`Generated,${csvEscape(new Date().toLocaleString())}`);
  lines.push("");
  lines.push("Emp No,Emp Name,Source,Warehouse,Start,End,Expected Return,Remaining Days,Status,Remarks,Created By");
  for (const r of list) {
    lines.push(
      [
        r.empNo,
        r.empName,
        r.source,
        r.warehouse,
        r.startDate,
        r.endDate,
        expectedReturnDate(r) ?? "",
        remainingLeaveDays(r, filters.asOfDate),
        plannedLeaveStatus(r, filters.asOfDate),
        r.remarks,
        r.createdByName,
      ]
        .map(csvEscape)
        .join(","),
    );
  }
  downloadBlob(new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), `${vacationStem(filters)}.csv`);
}

export async function downloadVacationReportExcel(
  records: PlannedLeaveRecord[],
  filters: VacationExportFilters,
  forecastTotals: ManpowerTotals = {},
): Promise<void> {
  const ExcelJS = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.creator = "WareOps";
  const list =
    filters.location === "all" ? records : records.filter((r) => r.warehouse === filters.location);

  const blue = hexToArgb(PLANNED_COLOR);
  const green = hexToArgb(AVAILABLE_COLOR);
  const navy = "FF1E40AF";

  const sheet = wb.addWorksheet("Vacation Plans");
  sheet.addRow([
    "Emp No",
    "Emp Name",
    "Source",
    "Warehouse",
    "Start",
    "End",
    "Expected Return",
    "Remaining",
    "Status",
    "Remarks",
    "Created By",
  ]);
  styleHeaderRow(sheet, 1, 11, blue);
  for (const r of list) {
    sheet.addRow([
      r.empNo,
      r.empName,
      r.source,
      r.warehouse,
      r.startDate,
      r.endDate,
      expectedReturnDate(r) ?? "",
      remainingLeaveDays(r, filters.asOfDate),
      plannedLeaveStatus(r, filters.asOfDate),
      r.remarks,
      r.createdByName,
    ]);
  }
  if (list.length) styleDataRows(sheet, 2, list.length + 1, 11, "FFDBEAFE");
  for (let c = 1; c <= 11; c++) sheet.getColumn(c).width = 14;

  const forecast = wb.addWorksheet("Manpower Forecast");
  forecast.getCell("A1").value = "Expected availability (planned leave only)";
  forecast.getCell("A1").font = { bold: true, color: { argb: navy } };
  forecast.addRow(["Date", "Location", "Configured", "Planned leave", "Expected available", "Expected avail %"]);
  styleHeaderRow(forecast, 2, 6, blue);
  forecast.getCell(2, 5).fill = { type: "pattern", pattern: "solid", fgColor: { argb: green } };
  const series = buildManpowerForecast(
    filters.asOfDate,
    7,
    forecastTotals,
    records,
    filters.location === "all" ? undefined : filters.location,
  );
  let fr = 3;
  for (const wh of series) {
    for (const d of wh.days) {
      forecast.addRow([
        d.date,
        wh.warehouse,
        d.totalManpower ?? "",
        d.plannedLeave,
        d.available ?? "",
        d.availabilityPct ?? "",
      ]);
      fr += 1;
    }
  }
  if (fr > 3) styleDataRows(forecast, 3, fr - 1, 6, "FFDBEAFE");
  for (let c = 1; c <= 6; c++) forecast.getColumn(c).width = 16;

  const buffer = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `${vacationStem(filters)}.xlsx`,
  );
}

export async function downloadVacationReportPdf(
  records: PlannedLeaveRecord[],
  filters: VacationExportFilters,
): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const { autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const marginX = 36;
  let y = 36;
  const list =
    filters.location === "all" ? records : records.filter((r) => r.warehouse === filters.location);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(filters.companyName || "WareOps", marginX, y);
  y += 18;
  doc.setFontSize(12);
  doc.text("Planned Annual Leave / Vacation Report", marginX, y);
  y += 16;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`As of: ${formatReportDate(filters.asOfDate)}`, marginX, y);
  y += 14;
  doc.text(`Location: ${filters.location === "all" ? "All Locations" : filters.location}`, marginX, y);
  y += 14;
  doc.text(`Generated: ${new Date().toLocaleString()}`, marginX, y);
  y += 18;

  autoTable(doc, {
    startY: y,
    head: [["Emp No", "Name", "Source", "W/H", "Start", "End", "Return", "Status", "Remarks"]],
    body: list.length
      ? list.map((r) => [
          r.empNo,
          r.empName,
          r.source || "-",
          r.warehouse,
          formatReportDate(r.startDate),
          formatReportDate(r.endDate),
          expectedReturnDate(r) ? formatReportDate(expectedReturnDate(r)!) : "-",
          plannedLeaveStatus(r, filters.asOfDate),
          r.remarks || "-",
        ])
      : [["-", "-", "No records", "-", "-", "-", "-", "-", "-"]],
    styles: { fontSize: 8, cellPadding: 3, overflow: "linebreak" },
    headStyles: { fillColor: [57, 132, 232] },
    margin: { left: marginX, right: marginX },
  });

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`Page ${i} of ${pageCount}`, marginX, doc.internal.pageSize.getHeight() - 14);
  }
  doc.save(`${vacationStem(filters)}.pdf`);
}
