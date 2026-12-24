/**
 * Telling the replica about a block that moved within its columns.
 *
 * ebb takes every cell of the column out and puts new ones in with the text on
 * them. A partner then loses the marks of the whole column, and whatever they
 * did in it meanwhile. Writing what each row now holds keeps the cells and does
 * worse: every line the block passed is then on another cell, and an edit a
 * partner made to one of them comes back on top of a different line.
 *
 * So the block's own cells are the only ones that change. They are taken out,
 * and new ones with all they had go in where the block was put down.
 */

import { liveCells } from "@/lib/collab/doc";
import type { CollabOp } from "@/lib/collab/ops";
import type { Clock } from "@/lib/collab/stamp";
import { cellKey, type CollabCell, type CollabSheet } from "@/lib/collab/types";
import { sameMarks } from "@/lib/grid/metaUndo";
import type { CellMeta, FlowSheet } from "@/lib/model/flow";

/** Where a block was picked up and put down, by its first row. */
export interface BlockMove {
    from: number;
    to: number;
    height: number;
}

/** The rows of a column with the block taken out and put back in. */
function rotated(rows: readonly string[], { from, to, height }: BlockMove): string[] {
    const length = Math.max(rows.length, from + height, to + height);
    const all = Array.from({ length }, (_, row) => rows[row] ?? "");
    all.splice(to, 0, ...all.splice(from, height));
    return all;
}

/** What it takes for `held` to have what `sheet` has in these columns. */
export function moveOps(
    held: CollabSheet | undefined,
    sheet: FlowSheet | undefined,
    cols: readonly number[],
    block: BlockMove,
): CollabOp[] {
    if (!held || !sheet) return [];
    return cols.flatMap((col): CollabOp[] => {
        const texts = liveCells(held, col).map(({ text }) => text ?? "");
        const is = (rows: readonly string[]) => {
            const length = Math.max(rows.length, sheet.data.length);
            return Array.from({ length }).every(
                (_, row) => (rows[row] ?? "") === (sheet.data[row]?.[col] ?? ""),
            );
        };
        if (block.from !== block.to && is(rotated(texts, block))) {
            return [{ kind: "moveCells", sheetId: sheet.id, col, ...block }];
        }
        return rewriteOps(held, sheet, col);
    });
}

/**
 * For a column that is not the one the move began on. The grid shows a move as
 * it is made, and with nobody in the round a save taken in the middle of one
 * has already brought the replica part of the way.
 */
function rewriteOps(held: CollabSheet, sheet: FlowSheet, col: number): CollabOp[] {
    const live = liveCells(held, col);
    const ops: CollabOp[] = [];
    for (let row = 0; row < Math.max(live.length, sheet.data.length); row++) {
        const at = { sheetId: sheet.id, col, row };
        const text = sheet.data[row]?.[col] ?? null;
        const meta = sheet.meta[`${row},${col}`] ?? {};
        if ((live[row]?.text ?? "") !== (text ?? "")) ops.push({ kind: "cellText", ...at, text });
        if (!sameMarks((live[row]?.meta ?? {}) as CellMeta, meta)) {
            ops.push({ kind: "cellMeta", ...at, meta });
        }
    }
    return ops;
}

/** Opens a blank cell at a row of the column and answers with it, by its key. */
type OpenCell = (sheet: CollabSheet, row: number) => Record<string, CollabCell>;

/** The sheet once the block has moved. */
export function moveCells(
    sheet: CollabSheet,
    { col, from, to, height }: BlockMove & { col: number },
    clock: Clock,
    open: OpenCell,
): CollabSheet {
    const live = liveCells(sheet, col);
    const block = live.slice(from, from + height);
    const left = live.length - block.length;
    let cells = { ...sheet.cells };
    for (const cell of block) {
        cells[cellKey(col, cell.rank, cell.actor)] = vacated(cell, clock);
    }
    const put = (row: number, was?: CollabCell) => {
        const [[key, blank]] = Object.entries(open({ ...sheet, cells }, row));
        // The marks go as they were stamped. A link to a document is good only on
        // the machine that put it there, which is what the stamp says.
        const { text, meta, metaStamp } = was ?? blank;
        cells = { ...cells, [key]: { ...blank, text, meta, metaStamp } };
    };
    // A column ends at its last cell however far down the grid runs.
    for (let row = left; row < to && block.length > 0; row++) put(row);
    const rows = to < left ? height : block.length;
    for (let i = 0; i < rows; i++) put(to + i, block[i]);
    return { ...sheet, cells };
}

/**
 * A cell whose line has gone elsewhere. A partner is told of a line that was
 * deleted under them, and this one was not, so it is emptied first with the
 * very next stamp after its text. Anything they wrote on it since is later than
 * that. It is still on the cell when the cell goes, and they are told.
 */
function vacated(cell: CollabCell, clock: Clock): CollabCell {
    const deleted = clock.tick();
    if (!cell.text) return { ...cell, deleted };
    const { ms, counter } = cell.textStamp;
    const textStamp = { ms, counter: counter + 1, actor: deleted.actor };
    return { ...cell, text: null, textStamp, deleted };
}
