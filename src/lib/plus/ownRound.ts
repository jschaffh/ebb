/**
 * Giving a flow that was made from another a round of its own.
 *
 * Partners know a round by its id and nothing else, so two files with one id are
 * one round to them: share both, and each writes over the other. ebb keeps the id
 * on Save As, which is how a debater starts every round from one flow.
 *
 * A copy is only told apart while nobody is in it. With a partner connected, Save
 * As is a debater moving the round they are in, and the file goes on being that.
 */

import { sidecarIsAnothers } from "@/lib/collab/persist";
import { getReplica, replaceReplicaDoc, replicaRoundId, seedReplica } from "@/lib/collab/replica";
import type { FlowRound } from "@/lib/model/flow";
import { uid } from "@/lib/model/ids";
import { copySyncMemory } from "@/lib/speech/syncMemory";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { useSpeechSync } from "@/lib/store/useSpeechSync";

/** Whether a session or a speech sync is going, which know the open round by its id. */
const isInUse = () =>
    useCollabStore.getState().status !== "off" || useSpeechSync.getState().status.state !== "off";

/** The round as Save As writes it to `path`, which is another file than it is in. */
export function savedAs(round: FlowRound, path: string): FlowRound {
    const { docPath } = useFlowStore.getState();
    if (docPath === null || docPath === path || isInUse()) return round;
    return { ...round, id: uid("round") };
}

/**
 * Has the open round go by `id` from here on. The cells keep the names they have,
 * which nobody else knows under this id, so undo and the grid notice nothing.
 */
export function goBy(id: string): void {
    const { round } = useFlowStore.getState();
    if (!round || round.id === id) return;
    const doc = getReplica();
    if (doc && replicaRoundId() === round.id) replaceReplicaDoc({ ...doc, roundId: id });
    copySyncMemory(round.id, id);
    useFlowStore.setState({ round: { ...round, id } });
}

/**
 * The open round as it is to be shared. One whose id another file was shared under
 * is a copy of that, and gets an id of its own before anybody hears it.
 */
export function roundToShare(round: FlowRound): FlowRound {
    if (isInUse() || !sidecarIsAnothers(round.id)) return round;
    goBy(uid("round"));
    const own = useFlowStore.getState().round ?? round;
    // The names were the other file's, along with every line this one has lost since.
    seedReplica(own);
    return own;
}
