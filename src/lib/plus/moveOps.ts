/**
 * Telling the replica about a block that moved within its columns.
 *
 * ebb takes every cell of the column out and puts new ones in with the text on
 * them. The marks are on the cells that went, so a partner lost every highlight
 * and card mark in the column, moved or not, and the mover lost them too with
 * the partner's next keystroke. Said as what each row now holds, the cells stay
 * and only the rows the move touched are written.
 */

import { liveCells } from "@/lib/collab/doc";
import type { CollabOp } from "@/lib/collab/ops";
import type { CollabSheet } from "@/lib/collab/types";
import { sameMarks } from "@/lib/grid/metaUndo";
import type { CellMeta, FlowSheet } from "@/lib/model/flow";

/** What it takes for `held` to have what `sheet` has in these columns. */
export function moveOps(
    held: CollabSheet | undefined,
    sheet: FlowSheet | undefined,
    cols: readonly number[],
): CollabOp[] {
    if (!held || !sheet) return [];
    const ops: CollabOp[] = [];
    for (const col of cols) {
        const live = liveCells(held, col);
        const rows = Math.max(live.length, sheet.data.length);
        for (let row = 0; row < rows; row++) {
            const at = { sheetId: sheet.id, col, row };
            const text = sheet.data[row]?.[col] ?? null;
            const meta = sheet.meta[`${row},${col}`] ?? {};
            if ((live[row]?.text ?? "") !== (text ?? "")) {
                ops.push({ kind: "cellText", ...at, text });
            }
            if (!sameMarks((live[row]?.meta ?? {}) as CellMeta, meta)) {
                ops.push({ kind: "cellMeta", ...at, meta });
            }
        }
    }
    return ops;
}
