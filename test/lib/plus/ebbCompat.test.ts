import { beforeEach, describe, expect, it } from "vitest";

import { findCellsBySourceKey } from "@/lib/bridge/sourceSearch";
import { seedDoc } from "@/lib/collab/doc";
import { hashText } from "@/lib/collab/hash";
import { recoverReplica } from "@/lib/collab/persist";
import { clearReplica, driftedSheetIds, getReplica } from "@/lib/collab/replica";
import { serializeSidecar } from "@/lib/collab/sidecar";
import { setSidecarFs } from "@/lib/collab/sidecarFs";
import { makeFlowRound, type CellSource, type FlowRound } from "@/lib/model/flow";
import { parseFlowFile, serializeFlow } from "@/lib/persistence/flowFile";
import { readableByEbb, readableDoc, withSourceKey } from "@/lib/plus/ebbCompat";
import { useFlowStore } from "@/lib/store/useFlowStore";

/** What "Send to CardMirror" used to leave on a cell. */
const KEYLESS: CellSource = { app: "cardmirror", token: "cmsrc1.a", title: "1AR" };
const KEYED: CellSource = { ...KEYLESS, key: "" };

/** A round whose first cell was sent to CardMirror. */
function sent(source: CellSource): FlowRound {
    const round = makeFlowRound({});
    round.sheets[1].data = [["perm solves"]];
    round.sheets[1].meta = { "0,0": { card: true, starred: true, source } };
    return round;
}

const firstMarks = (round: FlowRound) => round.sheets[1].meta["0,0"];

describe("a source with no key", () => {
    it("is given an empty one, and every other mark is left alone", () => {
        const marks = { card: true, source: KEYLESS };
        expect(withSourceKey(marks)).toEqual({ card: true, source: KEYED });
        expect(marks.source).toBe(KEYLESS);
    });

    it("is the only thing changed, down to which object comes back", () => {
        const whole = { source: { ...KEYLESS, key: "k1" } };
        expect(withSourceKey(whole)).toBe(whole);
        expect(withSourceKey({ bold: true })).toEqual({ bold: true });
        const round = sent(KEYED);
        expect(readableByEbb(round)).toBe(round);
        const doc = seedDoc(round);
        expect(readableDoc(doc)).toBe(doc);
    });

    // A partner's document can hold anything here, and the parser is what says no.
    it("is not made out of something that is not a source", () => {
        for (const source of [null, "cardmirror", ["cardmirror"]]) {
            const marks = { source } as Record<string, unknown>;
            expect(withSourceKey(marks)).toBe(marks);
        }
    });

    it("never reaches a file, and is repaired in one that has it", () => {
        const text = serializeFlow(sent(KEYLESS));
        expect(JSON.parse(text).round.sheets[1].meta["0,0"].source).toEqual(KEYED);
        const old = JSON.stringify({ version: 3, round: sent(KEYLESS) });
        expect(firstMarks(parseFlowFile(old))).toEqual({
            card: true,
            starred: true,
            source: KEYED,
        });
    });

    it("is never what a search for a card finds", () => {
        expect(findCellsBySourceKey(sent(KEYED), [""])).toEqual([]);
        expect(findCellsBySourceKey(sent(KEYLESS), [""])).toEqual([]);
        expect(findCellsBySourceKey(sent({ ...KEYED, key: "k1" }), ["k1"])).toHaveLength(1);
    });
});

describe("the replica beside a file with such a source", () => {
    beforeEach(() => {
        clearReplica();
        useFlowStore.setState({ collabEnabled: true });
    });

    // One repaired and the other not would be taken for drift, on every open.
    it("is repaired with it, under the stamps it had", async () => {
        const saved = sent(KEYLESS);
        const text = serializeFlow(saved);
        const round = parseFlowFile(text);
        const sidecar = serializeSidecar({
            roundId: round.id,
            flowHash: hashText(text),
            peers: [],
            viewers: [],
            relays: {},
            doc: seedDoc(saved),
        });
        setSidecarFs({ read: async () => sidecar, write: async () => {} });
        await recoverReplica(round, text);

        const [cell] = Object.values(getReplica()!.sheets[round.sheets[1].id].cells);
        expect(cell.meta.source).toEqual(KEYED);
        expect(cell.metaStamp).toEqual({ ms: 0, counter: 0, actor: "" });
        expect(driftedSheetIds(round)).toEqual([]);
        setSidecarFs(null);
    });
});
