/**
 * What a cell carries besides its text, read and written as one value.
 *
 * On the grid a cell's marks sit in several places: the decorations are tokens
 * in its className, and each structured field is a meta key of its own. Code
 * that moves, copies, saves or restores a cell goes through here and never
 * names those places, so a mark cannot travel with some of them and be lost,
 * without an error, by the rest.
 */

import type { CellMeta, CellSource } from "@/lib/model/flow";

import type { CellGrid } from "./cellShift";
import { classNameToMeta, metaToClassName } from "./codec";
import type { GridCol } from "./colSpace";

/** Every mark the cell holds. The value is the caller's own to change. */
export function readMarks(grid: CellGrid, row: number, col: GridCol): CellMeta {
    const cell = grid.getCellMeta(row, col);
    const marks = classNameToMeta((cell.className ?? "") as string) ?? {};
    // Handsontable types cell meta as an open bag, so the reads are asserted.
    if (cell.source) marks.source = cell.source as CellSource;
    return marks;
}

/** Makes `marks` all the cell holds: a mark left out is cleared, not kept. */
export function writeMarks(grid: CellGrid, row: number, col: GridCol, marks: CellMeta): void {
    grid.setCellMeta(row, col, "className", metaToClassName(marks));
    grid.setCellMeta(row, col, "source", marks.source);
}

/**
 * What a copy keeps. Being kicked or extended is something that happened to
 * the original argument, so a copy starts without either; a move keeps
 * everything and has no use for this.
 */
export function marksForCopy(marks: CellMeta): CellMeta {
    const { kicked: _kicked, extended: _extended, ...kept } = marks;
    return kept;
}
