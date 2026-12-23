/**
 * Putting changes from the speech doc on the flow the way a partner's arrive.
 *
 * They go into the replica as ops, so a partner hears of them, and from there to
 * the store and the grids by `applyRemote`, which writes under no open editor and
 * leaves nothing for this side's undo to take back.
 */

import { projectDoc } from "@/lib/collab/doc";
import type { CollabOp } from "@/lib/collab/ops";
import { getReplica, healReplica, recordOp } from "@/lib/collab/replica";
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

export function writeFromDoc(ops: readonly CollabOp[]): void {
    const { round } = useFlowStore.getState();
    if (!round || ops.length === 0) return;
    // What follows writes the replica over the store, so the two have to agree.
    healReplica(round);
    const before = getReplica();
    if (!before || before.roundId !== round.id) return;
    for (const op of ops) recordOp(op);
    const after = getReplica()!;
    writtenBy("doc", () =>
        useFlowStore.getState().applyRemoteRound(projectDoc(after, round, before)),
    );
    applyRemote(before, after);
    rebaseHiddenSteps(before, after);
}
