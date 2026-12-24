import type ExcelJS from "exceljs";

/** Writes the round report into the Info worksheet, on a row of its own. */
export function addReportRow(ws: ExcelJS.Worksheet, row: number, report?: string): void {
    if (!report?.trim()) return;
    const label = ws.getCell(row, 1);
    label.value = "Round Report";
    label.font = { bold: true };
    label.alignment = { vertical: "top" };
    const body = ws.getCell(row, 2);
    body.value = report.trim();
    body.alignment = { wrapText: true, vertical: "top" };
}
