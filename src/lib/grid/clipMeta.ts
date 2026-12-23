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
import { rekeyBlocks } from "./pieces";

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

/** The cell names and block names in use where a paste over `at` does not reach. */
function namesOutside(grid: CellGrid, at: PasteShift, rows: number, cols: number): Set<string> {
    const names = new Set<string>();
    for (let r = 0; r < grid.countRows(); r++) {
        for (let c = 0; c < grid.countCols(); c++) {
            if (r >= at.row && r < rows && c >= at.col && c < cols) continue;
            const { id, block } = readMarks(grid, r, gridCol(c));
            if (id) names.add(id);
            if (block) names.add(block);
        }
    }
    return names;
}

/**
 * The held marks for one laying down of the block, with each block of cards in
 * it named so that no other on the sheet shares the name. A block that was cut
 * keeps its own.
 */
function withOwnBlocks(cells: readonly CellMeta[][], taken: Set<string>): CellMeta[][] {
    const flat = cells.flat();
    const named = rekeyBlocks(flat).map((marks, i) => {
        const { block } = flat[i];
        return block && !taken.has(block) ? { ...marks, block } : marks;
    });
    for (const { block } of named) if (block) taken.add(block);
    let next = 0;
    return cells.map((line) => line.map(() => named[next++]));
}

/**
 * Lays the held marks over the pasted block at `at`, repeating them across a
 * selection larger than the block as the paste repeats its text.
 * Read-only cells and cells past the grid's edge are left alone. Returns the
 * cells it wrote.
 *
 * A cell's `id` lands only where no other cell holds it: a cut argument keeps
 * its name and its answers follow it, and a copied one arrives without. A block
 * goes the same way, except that a copy of one is a block too, under a new name.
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
    const taken = cells.some((line) => line.some((marks) => marks.id || marks.block))
        ? namesOutside(grid, at, rows, cols)
        : new Set<string>();
    const width = cells[0].length;
    /** The marks each repeat of the block lays down, by which repeat it is. */
    const repeats = new Map<string, CellMeta[][]>();
    for (let r = at.row; r < rows; r++) {
        for (let c = at.col; c < cols; c++) {
            if ((grid.getCellMeta(r, c) as { readOnly?: boolean }).readOnly) continue;
            const [down, across] = [r - at.row, c - at.col];
            const nth = `${Math.floor(down / cells.length)},${Math.floor(across / width)}`;
            const lay = repeats.get(nth) ?? withOwnBlocks(cells, taken);
            repeats.set(nth, lay);
            const { id, ...marks }: CellMeta = lay[down % cells.length][across % width];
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
