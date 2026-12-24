/**
 * Finding the next argument to answer, so that putting one answer down leaves
 * the cursor where the next one goes.
 */

import { argumentStarts, gridCells } from "@/lib/grid/answerNumbers";
import type { TypedMarker } from "@/lib/grid/argNumber";
import { readMarks } from "@/lib/grid/cellMarks";
import type { CellGrid } from "@/lib/grid/cellShift";
import type { GridCol } from "@/lib/grid/colSpace";
import { isBlank } from "@/lib/grid/makeRoom";
import { blockAcross, isOwnBlock } from "@/lib/grid/pieces";

/**
 * The row each argument in a column starts on, going by the numbers typed there
 * where there are any, as automatic numbers do.
 */
export function argumentRows(
    grid: CellGrid,
    col: GridCol,
    marker: (text: string) => TypedMarker | null,
): number[] {
    return argumentStarts(gridCells(grid, 0), col, marker).flatMap((number, row) => {
        const block = blockAcross(grid, row, col);
        return number !== null && (block === null || isOwnBlock(block)) ? [row] : [];
    });
}

/** The row of the argument that `row` is beside, or null above the first one. */
export function argumentRowAt(starts: readonly number[], row: number): number | null {
    return starts.findLast((start) => start <= row) ?? null;
}

/**
 * The first argument below `after` with no answer in `mine`. One is answered by
 * anything beside it, down to the next, and by a cell linked to it from
 * anywhere in the column.
 */
export function nextUnanswered(
    grid: CellGrid,
    starts: readonly number[],
    theirs: GridCol,
    mine: GridCol,
    after: number,
): number | null {
    const linked = new Set<string>();
    for (let row = 0; row < grid.countRows(); row++) {
        const { replyTo } = readMarks(grid, row, mine);
        if (replyTo && !isBlank(grid, row, mine)) linked.add(replyTo);
    }
    const answered = (start: number, i: number) => {
        const { id } = readMarks(grid, start, theirs);
        if (id && linked.has(id)) return true;
        const end = starts[i + 1] ?? grid.countRows();
        for (let row = start; row < end; row++) if (!isBlank(grid, row, mine)) return true;
        return false;
    };
    return starts.find((start, i) => start > after && !answered(start, i)) ?? null;
}
