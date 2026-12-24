/**
 * The replica across a restart.
 *
 * Recovery is best-effort by construction: a missing, malformed, or unreadable
 * sidecar falls back to seeding from the file, which two peers do identically.
 * Persisting is likewise never allowed to fail a save; the flow itself is
 * already on disk by the time this runs.
 *
 * The replica is maintained whether or not a peer exists, so recovery always
 * seeds, and reads a sidecar whether or not shared editing is on. Only the disk
 * write is gated on the master switch: a debater who has never turned shared
 * editing on gets no extra file. Which sidecar is read, and how one that is
 * behind its file is brought up to it, is `recovery.ts`.
 */

import type { FlowRound } from "@/lib/model/flow";
import { serializeFlow } from "@/lib/persistence/flowFile";
import { leaveForEbb } from "@/lib/plus/ebbSidecar";
import { namesFor, replicaFrom } from "@/lib/plus/recovery";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { collabSettings } from "./enabled";
import { hashText } from "./hash";
import { forgetJoinedRound } from "./joined";
import { myEndpointId } from "./machineName";
import { getReplica, healReplica, replicaRoundId, seedReplica } from "./replica";
import { knownRoundPeers, knownRoundRelays, knownRoundViewers, setRoundPeers } from "./roundPeers";
import { serializeSidecar } from "./sidecar";
import { getSidecarFs } from "./sidecarFs";
import type { CollabDoc } from "./types";

/**
 * Whose the sidecar on disk is, for each round this window has opened.
 *
 * - `ours`: the open file's. It is kept up to date even with shared editing
 *   off, because the round has been shared and what is typed in the meantime
 *   has to have names a partner can be told.
 * - `another`: a different file's, holding the same round. It is that file's
 *   partners who know those names, so it is left alone until this one is shared.
 * - `filed`: a join has just written it for a file that is not open yet. The
 *   file that held the round until then may still be on screen, and its next
 *   save would put its own cells over the ones the new file has to open with.
 */
const sidecarIs = new Map<string, "ours" | "another" | "filed">();

/** Whether the open flow has the id of a round that another file was shared as. */
export const sidecarIsAnothers = (roundId: string): boolean => sidecarIs.get(roundId) === "another";

/** The file each round was last joined in, which is the one a join opens. */
const joinedIn = new Map<string, string>();

export function noteJoinedIn(roundId: string, path: string): void {
    joinedIn.set(roundId, path);
}

function mayWrite(roundId: string): boolean {
    const whose = sidecarIs.get(roundId);
    if (whose === "ours") return true;
    if (whose === "filed" || !collabSettings().enabled) return false;
    return whose !== "another" || knownRoundPeers(roundId).length > 0;
}

/** The round as it stands, when it is the open one and has been typed in since. */
function asOpen(round: FlowRound): FlowRound {
    const open = useFlowStore.getState().round;
    return open?.id === round.id ? open : round;
}

/** The file the open round is in, when that round is this one. */
function openPath(roundId: string): string | null {
    const { round, docPath } = useFlowStore.getState();
    return round?.id === roundId ? docPath : null;
}

/**
 * Seeds the replica for a round that is being opened, and answers with the
 * peers that round remembers, which is who a session re-dials. With shared
 * editing off that is nobody, and what the round remembers is kept for when it
 * goes on.
 *
 * A round that has been shared is written in this install's own name from here
 * on. Two partners who each work alone open rows at the same places, and with
 * no name on them those cells are one cell to the next merge, which keeps one
 * line. A round nobody has been in stays nameless: two people who open one file
 * and type the same are then in step without a word.
 *
 * `flowText` is the round as it would be written, which is what a sidecar is
 * stamped with, and `asRead` the file as it was found.
 */
export async function recoverReplica(
    round: FlowRound,
    flowText: string,
    asRead = flowText,
): Promise<string[]> {
    const loaded = replicaRoundId() === round.id;
    const path = openPath(round.id);
    const names = await namesFor(round, flowText, path, asRead);
    const shared = names !== null || knownRoundPeers(round.id).length > 0;
    const actor = shared ? await myEndpointId() : "";
    // Another flow was opened over this one while the disk was answering.
    if (loaded && replicaRoundId() !== round.id) return [];

    // Loading the round seeded the replica, and it has followed what was typed
    // since. That stands unless there is something to put in its place.
    const now = asOpen(round);
    if (shared || replicaRoundId() !== round.id) {
        seedReplica(now, actor, names && replicaFrom(names, now, actor, now !== round));
    }
    sidecarIs.delete(round.id);
    if (names) sidecarIs.set(round.id, names.same ? "ours" : "another");
    if (names && !names.same && path !== null && path !== joinedIn.get(round.id)) {
        // Whoever this run knows from the round, it met in the other file.
        setRoundPeers(round.id, [], []);
        forgetJoinedRound(round.id);
    }
    if (names?.same) {
        const { peers, viewers, relays, file } = names.sidecar;
        // Remembering only adds. What this run knows goes in after what the
        // sidecar had, because a join records its host before the round is
        // opened, and a read-only mark from either stands.
        setRoundPeers(
            round.id,
            [...peers, ...knownRoundPeers(round.id)],
            [...viewers, ...knownRoundViewers(round.id)],
            { ...relays, ...knownRoundRelays(round.id) },
        );
        // One from ebb, or from a file that has moved, says nothing about this
        // file by its next save, so it is written down while it still does.
        if (path && file !== path) void persistReplica(now, serializeFlow(now), path);
    }
    return collabSettings().enabled ? knownRoundPeers(round.id) : [];
}

/**
 * Keeps the document a join received, beside the file it just wrote.
 *
 * Without it the new file opens by seeding, which re-derives every rank from a
 * row's position. A cell the host created during its own session is keyed by
 * the rank and the author that made it instead, so the two sets of keys never
 * meet and the first state the host sends back arrives as a second copy of
 * every such row.
 *
 * Best-effort like every other sidecar write: a failure costs the guest a
 * re-seed, which is where it started.
 */
export async function adoptJoinedDoc(
    doc: CollabDoc,
    flowText: string,
    peers: string[],
    file?: string,
): Promise<void> {
    sidecarIs.set(doc.roundId, "filed");
    try {
        const fs = await getSidecarFs();
        await fs.write(
            doc.roundId,
            serializeSidecar({
                roundId: doc.roundId,
                flowHash: hashText(flowText),
                peers,
                viewers: [],
                // Where the ticket said the host is, recorded before this file
                // has ever been opened: the session that opens it re-dials the
                // host, and by EndpointId alone that dial reaches one room.
                relays: knownRoundRelays(doc.roundId),
                file,
                doc,
            }),
        );
    } catch {
        // The round is on disk; only the head start on its replica is lost.
    }
}

/**
 * Repairs any drift, then makes the replica durable beside the saved file.
 * `path` is the file that was saved. Two can hold one round, and the replica
 * belongs to the one that is open.
 */
export async function persistReplica(
    round: FlowRound,
    flowText: string,
    path?: string,
): Promise<void> {
    if (replicaRoundId() !== round.id || !mayWrite(round.id)) return;
    const file = openPath(round.id) ?? path;
    if (path !== undefined && path !== file) return;
    // Against the round as it is and not as it was saved: a line typed while
    // the file was being written is not drift.
    healReplica(asOpen(round));
    const doc = getReplica();
    if (!doc) return;
    sidecarIs.set(round.id, "ours");
    try {
        const fs = await getSidecarFs();
        await fs.write(
            round.id,
            serializeSidecar({
                roundId: round.id,
                flowHash: hashText(flowText),
                peers: knownRoundPeers(round.id),
                viewers: knownRoundViewers(round.id),
                relays: knownRoundRelays(round.id),
                file,
                doc,
            }),
        );
        if (knownRoundPeers(round.id).length > 0) await leaveForEbb(fs, { doc, flowText });
    } catch {
        // The flow itself is already saved. A sidecar that did not land only
        // costs a re-seed on the next open.
    }
}
