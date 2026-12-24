/**
 * A partner's change arriving while a block is in the air.
 *
 * Moving a block shows it on the grid as it goes, and putting it down or letting
 * it go first writes its columns back as they were when it was picked up. What a
 * partner wrote in them since would go with that, from their flow as well once
 * the move is told. So the block is put back before their change is written, and
 * picked up again after it, as far from where it was as it had been taken.
 */

import type Handsontable from "handsontable";
import { toast } from "sonner";

import { liveCells } from "@/lib/collab/doc";
import { rowOfIdentity, selectionIdentity } from "@/lib/collab/selection";
import type { CollabSheet } from "@/lib/collab/types";
import { toModelCol } from "@/lib/grid/colSpace";
import {
    beginMove,
    isMovingIn,
    moveOrigin,
    movingBlock,
    nudge,
    revertMove,
} from "@/lib/grid/moveSession";

/**
 * Puts back the block being moved in `hot`, and answers with the call that picks
 * it up again once the change is on the grid. Null when no move is open there or
 * the change is in none of its columns, which leaves it as it is.
 */
export function pauseMove(
    hot: Handsontable,
    before: CollabSheet | undefined,
    after: CollabSheet | undefined,
    spacers: number,
): (() => void) | null {
    const block = movingBlock();
    if (!block || !isMovingIn(hot)) return null;
    const cols = block.cols.map((col) => toModelCol(col, spacers)).filter((col) => col !== null);
    const page = (sheet: CollabSheet | undefined) =>
        JSON.stringify(
            cols.map(
                (col) =>
                    sheet && liveCells(sheet, col).map((c) => [c.rank, c.actor, c.text, c.meta]),
            ),
        );
    if (page(before) === page(after) && after?.deleted === before?.deleted) return null;

    const [from, taken] = [moveOrigin(), block.blockStart - moveOrigin()];
    const [first, last] = [block.cols[0], block.cols[block.cols.length - 1]];
    const select = (top: number) => {
        // In place, and without taking the keyboard, like all a partner sets off.
        hot.selectCell(top, first, top + block.height - 1, last, false, false);
    };
    revertMove();
    select(from);

    return () => {
        // How far each cell of the block has been pushed. They have to agree, or
        // there is something of the partner's among them now.
        const pushed = new Set<number | null>();
        for (const col of cols) {
            for (let row = from; row < from + block.height; row++) {
                const cell = before && selectionIdentity(before, row, col);
                if (!cell) continue;
                const now = after?.deleted === null ? rowOfIdentity(after, cell) : null;
                pushed.add(now === null ? null : now - row);
            }
        }
        const [by = 0] = pushed;
        if (by === null || pushed.size > 1) {
            toast.warning("What you were moving was changed by a partner, so it was put back.");
            return;
        }
        const startRow = from + by;
        const endRow = startRow + block.height - 1;
        beginMove(hot, { startRow, endRow, startCol: first, endCol: last });
        nudge(taken);
        select(movingBlock()!.blockStart);
    };
}
