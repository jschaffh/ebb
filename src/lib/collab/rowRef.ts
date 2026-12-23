/**
 * Holding on to a row while the sheet around it changes.
 *
 * A piece in the air and a move waiting to be undone both outlive the row
 * numbers they were made with: a partner can add a row above either one, on a
 * sheet no pane is even showing. A cell's identity in the replica outlives that
 * too, and it outlives the cell, so a row that closed can still say where it was.
 */

import type { ModelCol } from "@/lib/grid/colSpace";

import { liveCells } from "./doc";
import { getReplica, replicaKeying } from "./replica";
import { rowOfIdentity, selectionIdentity, type CellRef } from "./selection";
import { cellKey, compareCells } from "./types";

/** A row, named by the cell it has in one column. */
export interface RowRef extends CellRef {
    keying: number;
}

/** Names a row, or answers null where nothing in that column reaches it. */
export function nameRow(sheetId: string, row: number, col: ModelCol): RowRef | null {
    const sheet = getReplica()?.sheets[sheetId];
    const ref = sheet && selectionIdentity(sheet, row, col);
    return ref ? { ...ref, keying: replicaKeying() } : null;
}

/**
 * Where a named row is now. One that is gone answers with the row that has taken
 * its place, so putting it back means opening a row there. Null means the name
 * says nothing any more, and the caller's own row number is the better answer.
 */
export function findRow(
    sheetId: string,
    ref: RowRef | null,
): { row: number; gone: boolean } | null {
    const sheet = getReplica()?.sheets[sheetId];
    if (!sheet || !ref || ref.keying !== replicaKeying()) return null;
    const row = rowOfIdentity(sheet, ref);
    if (row !== null) return { row, gone: false };
    const buried = sheet.cells[cellKey(ref.col, ref.rank, ref.actor)];
    if (!buried) return null;
    const above = liveCells(sheet, ref.col).filter((cell) => compareCells(cell, buried) < 0);
    return { row: above.length, gone: true };
}
