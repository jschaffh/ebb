/**
 * Room for a dropped piece. A row belongs to every speech on the sheet, so rows
 * open and close across all of them at once, which is what keeps each answer
 * beside its argument while something lands above it.
 */

import { readMarks, writeMarks } from "./cellMarks";
import { shiftSpan, type CellChange, type CellGrid } from "./cellShift";
import { gridCol, type GridCol } from "./colSpace";

const columns = (grid: CellGrid): GridCol[] =>
    Array.from({ length: grid.countCols() }, (_, col) => gridCol(col));

export function isBlank(grid: CellGrid, row: number, col: GridCol): boolean {
    const text = grid.getDataAtCell(row, col);
    return text === null || text === undefined || text === "";
}

/**
 * Whether nothing is on the row in any speech. A blank cell that is still
 * marked, such as an answer nobody has typed yet, is something.
 */
export function isRowEmpty(grid: CellGrid, row: number): boolean {
    return columns(grid).every(
        (col) => isBlank(grid, row, col) && Object.keys(readMarks(grid, row, col)).length === 0,
    );
}

/**
 * Opens `count` blank rows at `at`, in every column. What was on the last
 * `count` rows falls off the bottom, so a caller with text there grows the grid
 * first.
 */
export function openRows(grid: CellGrid, at: number, count: number): CellChange[] {
    const changes: CellChange[] = [];
    for (const col of columns(grid)) {
        changes.push(...shiftSpan(grid, col, at, grid.countRows(), count));
        for (let row = at; row < at + count; row++) {
            writeMarks(grid, row, col, {});
            changes.push([row, col, null]);
        }
    }
    return changes;
}

/**
 * Closes the rows of `rows`, given top to bottom, that nothing is left on, and
 * names the ones it closed.
 */
export function closeEmptyRows(
    grid: CellGrid,
    rows: readonly number[],
): { changes: CellChange[]; closed: number[] } {
    const closed = rows.filter((row) => row < grid.countRows() && isRowEmpty(grid, row));
    const changes: CellChange[] = [];
    if (closed.length === 0) return { changes, closed };
    const height = grid.countRows();
    for (const col of columns(grid)) {
        // Each stretch between two closed rows goes up by the rows closed above
        // it. Taken top to bottom, no stretch is written over before it is read.
        closed.forEach((row, i) => {
            changes.push(...shiftSpan(grid, col, row + 1, closed[i + 1] ?? height, -(i + 1)));
        });
        for (let row = height - closed.length; row < height; row++) {
            writeMarks(grid, row, col, {});
            changes.push([row, col, null]);
        }
    }
    return { changes, closed };
}
