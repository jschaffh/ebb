/**
 * Putting changes from the speech doc on the flow the way a partner's arrive.
 *
 * They go into the replica as ops, so a partner hears of them, and from there to
 * the store and the grids by `applyRemote`, which writes under no open editor and
 * leaves nothing for this side's undo to take back.
 */

import { liveCells, projectDoc } from "@/lib/collab/doc";
import type { CollabOp } from "@/lib/collab/ops";
import { getReplica, healReplica, recordOps } from "@/lib/collab/replica";
import { cellKey, type CollabDoc } from "@/lib/collab/types";
import { applyRemote } from "@/lib/grid/remoteBridge";
import { rebaseHiddenSteps } from "@/lib/grid/undoHome";
import { useFlowStore } from "@/lib/store/useFlowStore";

/** Who is changing the round right now, for whoever hears that it changed. */
export type FlowAuthor = "me" | "partner" | "doc";

let author: FlowAuthor = "me";

export const flowAuthor = (): FlowAuthor => author;

/** Says whose change is being made for as long as `make` takes. */
export function writtenBy(who: FlowAuthor, make: () => void): void {
    const was = author;
    author = who;
    try {
        make();
    } finally {
        author = was;
    }
}

/** A cell that somebody has open. */
export interface OpenCell {
    sheetId: string;
    row: number;
    col: number;
}

/**
 * Makes changes to the flow. Answers false, with nothing changed, where making them
 * would take a cell away from under somebody who is typing in it.
 */
export function writeFromDoc(ops: readonly CollabOp[], open: readonly OpenCell[] = []): boolean {
    const { round } = useFlowStore.getState();
    if (!round || ops.length === 0) return true;
    // What follows writes the replica over the store, so the two have to agree.
    healReplica(round);
    const before = getReplica();
    if (!before || before.roundId !== round.id) return true;
    const isKept = (was: CollabDoc, now: CollabDoc) =>
        open.every(({ sheetId, row, col }) => {
            const sheet = was.sheets[sheetId];
            const cell = sheet && liveCells(sheet, col)[row];
            if (!cell) return true;
            return !now.sheets[sheetId]?.cells[cellKey(col, cell.rank, cell.actor)]?.deleted;
        });
    if (!recordOps(ops, isKept)) return false;
    const after = getReplica()!;
    writtenBy("doc", () =>
        useFlowStore.getState().applyRemoteRound(projectDoc(after, round, before)),
    );
    applyRemote(before, after);
    rebaseHiddenSteps(before, after);
    return true;
}
