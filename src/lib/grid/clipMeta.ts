/**
 * Marks that travel with a copy. Handsontable's clipboard carries text only, so
 * a card copied or cut and pasted elsewhere would arrive bare. The copied
 * block's marks are held here, beside the text they belong to, and a paste
 * whose text is that same block lays them back down.
 *
 * Text pasted from anywhere else does not match and pastes plain. The hold is
 * per window: the system clipboard never sees it.
 */

import type { CellMeta } from "@/lib/model/flow";

import { readMarks, writeMarks } from "./cellMarks";
import type { CellGrid, PasteShift } from "./cellShift";
import { gridCol } from "./colSpace";

interface Held {
    text: string[][];
    /** The text as the cells hold it, before the clipboard rewrites its line breaks. */
    own: unknown[][];
    cells: CellMeta[][];
}

/** Handsontable's copy range, as `beforeCopy` and `beforeCut` hand it out. */
export interface CopyRange {
    startRow: number;
    startCol: number;
    endRow: number;
    endCol: number;
}

let held: Held | null = null;

// The clipboard's HTML table hands a cell's line breaks back as CRLF.
const normalize = (data: readonly (readonly unknown[])[]) =>
    data.map((row) => row.map((v) => (v == null ? "" : String(v).replace(/\r\n?/g, "\n"))));

/**
 * `beforeCopy` / `beforeCut`: holds the marks of the copied block. A multi-range
 * copy has no single block to lay back down, so it holds nothing.
 */
export function holdClip(
    grid: CellGrid,
    ranges: readonly CopyRange[],
    data: readonly (readonly unknown[])[],
): void {
    held = null;
    if (ranges.length !== 1) return;
    const { startRow, startCol, endRow, endCol } = ranges[0];
    const cells: CellMeta[][] = [];
    for (let r = startRow; r <= endRow; r++) {
        const row: CellMeta[] = [];
        for (let c = startCol; c <= endCol; c++) row.push(readMarks(grid, r, gridCol(c)));
        cells.push(row);
    }
    held = { text: normalize(data), own: data.map((row) => [...row]), cells };
}

/**
 * Puts the held block's own text back into `data`, about to be pasted. A cell's
 * formatting names places in its text and holds a hash of it, so the text has
 * to land letter for letter. Call it only once `clipMatches` has said yes.
 */
export function restoreClipText(data: unknown[][]): void {
    held?.own.forEach((row, r) => row.forEach((text, c) => (data[r][c] = text)));
}

/** Whether `data`, about to be pasted, is the held block's own text. */
export function clipMatches(data: readonly (readonly unknown[])[]): boolean {
    if (!held) return false;
    const text = normalize(data);
    return (
        text.length === held.text.length &&
        text.every(
            (row, r) =>
                row.length === held!.text[r].length && row.every((v, c) => v === held!.text[r][c]),
        )
    );
}

/** The ids held by cells a paste over `at` leaves where they are. */
function idsOutside(grid: CellGrid, at: PasteShift, rows: number, cols: number): Set<string> {
    const ids = new Set<string>();
    for (let r = 0; r < grid.countRows(); r++) {
        for (let c = 0; c < grid.countCols(); c++) {
            if (r >= at.row && r < rows && c >= at.col && c < cols) continue;
            const { id } = readMarks(grid, r, gridCol(c));
            if (id) ids.add(id);
        }
    }
    return ids;
}

/**
 * Lays the held marks over the pasted block at `at`, repeating them across a
 * selection larger than the block as the paste repeats its text.
 * Read-only cells and cells past the grid's edge are left alone. Returns the
 * cells it wrote.
 *
 * A cell's `id` lands only where no other cell holds it: a cut argument keeps
 * its name and its answers follow it, and a copied one arrives without.
 * `elsewhere` says whether a cell off this grid holds one.
 */
export function applyClip(
    grid: CellGrid,
    at: PasteShift,
    elsewhere: (id: string) => boolean = () => false,
): [row: number, col: number][] {
    if (!held) return [];
    const { cells } = held;
    const rows = Math.min(at.row + at.height, grid.countRows());
    const cols = Math.min(at.col + at.width, grid.countCols());
    const touched: [number, number][] = [];
    const taken = cells.some((line) => line.some((marks) => marks.id))
        ? idsOutside(grid, at, rows, cols)
        : new Set<string>();
    for (let r = at.row; r < rows; r++) {
        for (let c = at.col; c < cols; c++) {
            if ((grid.getCellMeta(r, c) as { readOnly?: boolean }).readOnly) continue;
            const line = cells[(r - at.row) % cells.length];
            const { id, ...marks }: CellMeta = line[(c - at.col) % line.length];
            const free = id !== undefined && !taken.has(id) && !elsewhere(id);
            if (free) taken.add(id);
            writeMarks(grid, r, c, free ? { ...marks, id } : marks);
            touched.push([r, c]);
        }
    }
    return touched;
}

/** Drops the held block. Tests call this between grids. */
export function resetClip(): void {
    held = null;
}
