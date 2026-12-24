/**
 * What a cell carries besides its text, read and written as one value.
 *
 * On the grid a cell's marks sit in several places: the decorations are tokens
 * in its className, and each structured field is a meta key of its own. Code
 * that moves, copies, saves or restores a cell goes through here and never
 * names those places, so a mark cannot travel with some of them and be lost,
 * without an error, by the rest.
 */

import type { CellMeta } from "@/lib/model/flow";

import type { CellBag, CellGrid } from "./cellShift";
import { classNameToMeta, metaToClassName } from "./codec";
import type { GridCol } from "./colSpace";

/** The marks that are a value rather than a flag, and the meta key that holds each. */
const STRUCTURED = [
    ["source", "source"],
    ["kind", "flowKind"],
    ["id", "flowId"],
    ["replyTo", "flowReplyTo"],
    ["extendOf", "flowExtendOf"],
    ["num", "flowNum"],
    ["mark", "flowMark"],
    ["block", "flowBlock"],
    ["runs", "flowRuns"],
] as const satisfies readonly (readonly [keyof CellMeta, keyof CellBag])[];

/** The marks in a cell's meta, for a renderer that has been handed it already. */
export function marksOf(cell: CellBag): CellMeta {
    const marks = classNameToMeta((cell.className ?? "") as string) ?? {};
    for (const [mark, key] of STRUCTURED) {
        const value = cell[key];
        // An empty `mark` says to write nothing after a number. Any other mark
        // that is empty is one that was cleared.
        if (value || (value === "" && mark === "mark")) Object.assign(marks, { [mark]: value });
    }
    return marks;
}

/** Every mark the cell holds. The value is the caller's own to change. */
export function readMarks(grid: CellGrid, row: number, col: GridCol): CellMeta {
    return marksOf(grid.getCellMeta(row, col));
}

/** Makes `marks` all the cell holds: a mark left out is cleared, not kept. */
export function writeMarks(grid: CellGrid, row: number, col: GridCol, marks: CellMeta): void {
    // Read first: a shift writes a whole column of cells that hold none of
    // the structured marks, and each write runs Handsontable's hooks.
    const cell = grid.getCellMeta(row, col);
    grid.setCellMeta(row, col, "className", metaToClassName(marks));
    for (const [mark, key] of STRUCTURED) {
        if (cell[key] !== marks[mark]) grid.setCellMeta(row, col, key, marks[mark]);
    }
}

const markOf = (marks: CellMeta | undefined, key: string) =>
    (marks as Record<string, unknown> | undefined)?.[key];

/** The keys two sets of marks disagree on. */
export function differingKeys(a: CellMeta | undefined, b: CellMeta | undefined): string[] {
    const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
    return [...keys].filter((key) => markOf(a, key) !== markOf(b, key));
}

/**
 * The marks with a change made to them: what `from` and `to` disagree on is as
 * `to` has it, and the rest is as it stands.
 */
export function changeMarks(marks: CellMeta, from: CellMeta, to: CellMeta): CellMeta {
    const next = { ...marks };
    for (const key of differingKeys(from, to)) {
        delete next[key as keyof CellMeta];
        const value = markOf(to, key);
        if (value !== undefined) Object.assign(next, { [key]: value });
    }
    return next;
}

/**
 * What a copy keeps, which is what the text is. Being kicked, dropped or
 * extended, answering something, and the number an answer was given, happened
 * to the original argument, so a copy starts without them, and without the
 * original's name; a move keeps everything and has no use for this. A copy is
 * not in the original's block either. Whether it makes a block of its own
 * depends on what else was copied, which is `rekeyBlocks`'s to say.
 */
export function marksForCopy(marks: CellMeta): CellMeta {
    const {
        kicked: _kicked,
        extended: _extended,
        extendOf: _extendOf,
        dropped: _dropped,
        replyTo: _replyTo,
        num: _num,
        mark: _mark,
        id: _id,
        block: _block,
        ...kept
    } = marks;
    return kept;
}
