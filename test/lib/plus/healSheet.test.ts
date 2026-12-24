import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { liveCells, projectDoc, seedDoc } from "@/lib/collab/doc";
import { merge } from "@/lib/collab/merge";
import { applyOp, type OpContext } from "@/lib/collab/ops";
import {
    clearReplica,
    driftedSheetIds,
    getReplica,
    healReplica,
    recordOp,
    seedReplica,
} from "@/lib/collab/replica";
import { createClock } from "@/lib/collab/stamp";
import type { CollabDoc } from "@/lib/collab/types";
import { makeFlowRound, type FlowRound, type FlowSheet } from "@/lib/model/flow";

let round: FlowRound;
let sheet: FlowSheet;
let sheetId: string;
/** What a partner is left holding when the session ends. */
let partner: CollabDoc;

const SOURCE = { app: "cardmirror", token: "t1", key: "" };
const column = (doc: CollabDoc, col = 0) => liveCells(doc.sheets[sheetId], col).map((c) => c.text);
const cellAt = (row: number, col = 0) => liveCells(getReplica()!.sheets[sheetId], col)[row];

beforeEach(() => {
    round = makeFlowRound({});
    sheet = round.sheets.find(({ kind }) => kind !== "cx")!;
    sheetId = sheet.id;
    sheet.data = [["perm"], ["cap bad"]];
    seedReplica(round);
    // A row made while sharing, which is named for who made it and not for the
    // row it is on.
    recordOp({ kind: "insertCell", sheetId, col: 0, row: 1 });
    recordOp({ kind: "cellText", sheetId, col: 0, row: 1, text: "inserted" });
    sheet.data = [["perm"], ["inserted"], ["cap bad"]];
    partner = getReplica()!;
});
afterEach(clearReplica);

describe("a sheet that drifted from its replica", () => {
    it("is put right without renaming a cell", () => {
        const names = Object.keys(getReplica()!.sheets[sheetId].cells);
        sheet.data = [["perm"], ["inserted"], ["cap good"], ["new line"]];
        sheet.meta = { "0,0": { starred: true } };
        expect(healReplica(round)).toEqual([sheetId]);
        expect(driftedSheetIds(round)).toEqual([]);
        expect(Object.keys(getReplica()!.sheets[sheetId].cells)).toEqual(
            expect.arrayContaining(names),
        );
        expect(column(getReplica()!)).toEqual(["perm", "inserted", "cap good", "new line"]);
    });

    it("is not doubled when the round is shared again", () => {
        sheet.meta = { "1,0": { source: SOURCE } };
        healReplica(round);
        const { doc } = merge(partner, getReplica()!);
        expect(column(doc)).toEqual(["perm", "inserted", "cap bad"]);
        expect(projectDoc(merge(getReplica()!, partner).doc, round)).toEqual(
            projectDoc(getReplica()!, round),
        );
    });

    it("takes a line out where the sheet has none", () => {
        sheet.data = [["perm"], [null], ["cap bad"]];
        healReplica(round);
        expect(driftedSheetIds(round)).toEqual([]);
        expect(cellAt(1).text ?? "").toBe("");
    });

    // The link means something on this machine alone. A stamp of its own would
    // send it, and beat whatever a partner did to the cell since.
    it("keeps a link to itself, and loses nothing a partner did", () => {
        const before = cellAt(1).metaStamp;
        sheet.meta = { "1,0": { source: SOURCE } };
        healReplica(round);
        expect(cellAt(1).meta).toEqual({ source: SOURCE });
        expect(cellAt(1).metaStamp).toEqual(before);

        const sam: OpContext = { actor: "sam", clock: createClock("sam") };
        const theirs = applyOp(
            partner,
            { kind: "cellMeta", sheetId, col: 0, row: 1, meta: { bold: true } },
            sam,
        );
        const { doc } = merge(getReplica()!, theirs);
        expect(liveCells(doc.sheets[sheetId], 0)[1].meta).toEqual({ bold: true });
    });

    it("tells a partner about a mark it missed", () => {
        sheet.meta = { "0,0": { bold: true } };
        healReplica(round);
        const { doc } = merge(partner, getReplica()!);
        expect(liveCells(doc.sheets[sheetId], 0)[0].meta).toEqual({ bold: true });
    });
});
