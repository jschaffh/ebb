import { beforeEach, describe, expect, it } from "vitest";

import { seedDoc } from "@/lib/collab/doc";
import { hashText } from "@/lib/collab/hash";
import { applyOp } from "@/lib/collab/ops";
import { parseSidecar } from "@/lib/collab/sidecar";
import type { SidecarFs } from "@/lib/collab/sidecarFs";
import { createClock } from "@/lib/collab/stamp";
import type { CollabDoc } from "@/lib/collab/types";
import { makeFlowRound, type FlowRound } from "@/lib/model/flow";
import { serializeFlow } from "@/lib/persistence/flowFile";
import { leaveForEbb } from "@/lib/plus/ebbSidecar";

let round: FlowRound;
let sheetId: string;
let ebbs: string | null;
const fs: SidecarFs = {
    read: async () => null,
    write: async () => {},
    readEbb: async () => ebbs,
    writeEbb: async (_, text) => {
        ebbs = text;
        return true;
    },
};
const type = (doc: CollabDoc, text: string) =>
    applyOp(
        doc,
        { kind: "cellText", sheetId, col: 0, row: 0, text },
        { actor: "sam", clock: createClock("sam") },
    );

beforeEach(() => {
    ebbs = null;
    round = makeFlowRound({});
    const sheet = round.sheets.find(({ kind }) => kind !== "cx")!;
    sheet.data = [["cap bad"]];
    sheet.meta = { "0,0": { highlight: true, starred: true } };
    sheetId = sheet.id;
});

describe("the sidecar left for ebb", () => {
    it("is one ebb takes for the file, with the marks it knows on the cells", async () => {
        const flowText = serializeFlow(round);
        await leaveForEbb(fs, { doc: seedDoc(round), flowText });
        const left = parseSidecar(ebbs, round.id, hashText(flowText))!;
        const { cells, fields } = left.doc.sheets[sheetId];
        expect(Object.values(cells).map(({ meta }) => meta)).toEqual([{ highlight: true }]);
        // The rest travels beside them, as it does in the file.
        expect(JSON.stringify(fields.plusMarks.value)).toContain("starred");
        expect(left.peers).toEqual([]);
    });

    it("takes the place of the last one, and never of one that knows more", async () => {
        const doc = seedDoc(round);
        const flowText = serializeFlow(round);
        await leaveForEbb(fs, { doc, flowText });
        const first = ebbs;
        await leaveForEbb(fs, { doc: type(doc, "cap good"), flowText });
        const second = ebbs;
        expect(second).not.toBe(first);
        await leaveForEbb(fs, { doc, flowText });
        expect(ebbs).toBe(second);
    });
});
