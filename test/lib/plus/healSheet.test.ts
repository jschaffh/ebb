import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { liveCells, projectDoc, seedDoc } from "@/lib/collab/doc";
import { merge } from "@/lib/collab/merge";
import { applyOp, type CollabOp, type OpContext } from "@/lib/collab/ops";
import {
    clearReplica,
    driftedSheetIds,
    getReplica,
    healReplica,
    recordOp,
    seedReplica,
} from "@/lib/collab/replica";
import { createClock } from "@/lib/collab/stamp";
import { cellKey, type CollabCell, type CollabDoc } from "@/lib/collab/types";
import { makeFlowRound, type FlowRound, type FlowSheet } from "@/lib/model/flow";
import { healSheet } from "@/lib/plus/healSheet";

import { makePrng, randomOp } from "../collab/random";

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

/** A partner's change to the line that says `was`, made after everything here. */
function theyWrite(was: string, now: string): CollabDoc {
    const row = column(partner).indexOf(was);
    const sam: OpContext = { actor: "sam", clock: createClock("sam", () => Date.now() + 9_000) };
    return applyOp(partner, { kind: "cellText", sheetId, col: 0, row, text: now }, sam);
}

describe("a sheet whose rows moved", () => {
    it("keeps each line on its own cell, so a partner's change finds it", () => {
        sheet.data = [["new first"], ["perm"], ["inserted"], ["cap bad"]];
        healReplica(round);
        const { doc } = merge(getReplica()!, theyWrite("inserted", "inserted, better"));
        expect(column(doc)).toEqual(["new first", "perm", "inserted, better", "cap bad"]);
    });

    it("takes out a row the sheet closed, and only that one", () => {
        sheet.data = [["perm"], ["cap bad"]];
        healReplica(round);
        expect(driftedSheetIds(round)).toEqual([]);
        const { doc } = merge(getReplica()!, theyWrite("cap bad", "cap good"));
        expect(column(doc)).toEqual(["perm", "cap good"]);
    });

    it("empties the last line and does not delete it, so a partner may still write there", () => {
        sheet.data = [["perm"], ["inserted"]];
        healReplica(round);
        expect(driftedSheetIds(round)).toEqual([]);
        const { doc } = merge(getReplica()!, theyWrite("cap bad", "cap good"));
        expect(column(doc)).toEqual(["perm", "inserted", "cap good"]);
    });

    // Two people opened a row at one place, so the two cells share a rank and
    // nothing sorts between them.
    it("is put right even where no rank is left between two cells", () => {
        const [first] = liveCells(getReplica()!.sheets[sheetId], 0);
        const twin: CollabCell = { ...first, actor: "sam", text: "twin" };
        const doc = getReplica()!;
        const cells = { ...doc.sheets[sheetId].cells, [cellKey(0, twin.rank, "sam")]: twin };
        const tied = {
            ...doc,
            sheets: { ...doc.sheets, [sheetId]: { ...doc.sheets[sheetId], cells } },
        };
        expect(column(tied)).toEqual(["perm", "twin", "inserted", "cap bad"]);
        sheet.data = [["perm"], ["between"], ["twin"], ["inserted"], ["cap bad"]];
        const healed = healSheet(tied, sheet, { actor: "me", clock: createClock("me") })!;
        expect(column(healed)).toEqual(sheet.data.map(([text]) => text));
    });

    it("comes back from any run of edits the replica never heard of", () => {
        for (let seed = 1; seed <= 150; seed++) {
            const rng = makePrng(seed);
            const run = (doc: CollabDoc, by: string, count: number) => {
                const ctx: OpContext = { actor: by, clock: createClock(by, () => seed) };
                let held = doc;
                for (let i = 0; i < count; i++) held = applyOp(held, randomOp(rng, [sheetId]), ctx);
                return held;
            };
            const start = run(partner, "sam", 12);
            const target = projectDoc(run(start, "elsewhere", 12), round);
            seedReplica(round, "me", start);
            healReplica(target);
            expect(driftedSheetIds(target), `seed ${seed}`).toEqual([]);
            // To a partner who has all it started from, none of it is news.
            const shown = (doc: CollabDoc) =>
                projectDoc(doc, round).sheets.find(({ id }) => id === sheetId)!;
            const healed = getReplica()!;
            expect(shown(merge(healed, start).doc)).toEqual(shown(healed));
        }
    });

    it("takes a moment and not a minute on a long sheet", () => {
        const rows = 400;
        sheet.data = Array.from({ length: rows }, (_, row) =>
            Array.from({ length: 8 }, (_, col) => `line ${row} of ${col}`),
        );
        seedReplica(round);
        // Slipped by one, and changed at both ends so neither lines up on its own.
        sheet.data = [
            sheet.data[0].map(() => "slipped in"),
            ...sheet.data.slice(0, -1),
            sheet.data[0].map(() => "last, rewritten"),
        ];
        const began = performance.now();
        healReplica(round);
        expect(performance.now() - began).toBeLessThan(1_500);
        expect(driftedSheetIds(round)).toEqual([]);
        const named = liveCells(getReplica()!.sheets[sheetId], 0).filter(
            ({ actor }) => actor === "",
        );
        expect(named.length).toBeGreaterThanOrEqual(rows - 1);
    });
});

describe("a sheet that may be older than its replica", () => {
    const at = 1_000;
    const sam: OpContext = { actor: "sam", clock: createClock("sam", () => at + 500) };
    const heal = (doc: CollabDoc) =>
        healSheet(doc, sheet, {
            actor: "me",
            clock: createClock("me", () => at),
            later: ({ ms }) => ms > at,
        })!;
    const op = (doc: CollabDoc, ...ops: CollabOp[]) =>
        ops.reduce((held, next) => applyOp(held, next, sam), doc);
    let old: CollabDoc;

    beforeEach(() => {
        sheet.data = [["perm"], ["cap bad"]];
        old = seedDoc(round);
    });

    it("is shown as it is, and deletes nothing written since", () => {
        const since = op(
            old,
            { kind: "insertCell", sheetId, col: 0, row: 1 },
            { kind: "cellText", sheetId, col: 0, row: 1, text: "added since" },
        );
        const healed = heal(since);
        expect(column(healed)).toEqual(["perm", "cap bad"]);
        expect(column(merge(healed, since).doc)).toEqual(["perm", "added since", "cap bad"]);
    });

    // Two clocks are never the same, so the sheet's line may be the later one
    // after all, and whichever it is has to come through.
    it("keeps its own line beside one that was rewritten since", () => {
        const since = op(old, { kind: "cellText", sheetId, col: 0, row: 1, text: "cap good" });
        const healed = heal(since);
        expect(column(healed)).toEqual(["perm", "cap bad"]);
        const both = column(merge(healed, since).doc);
        expect(both.toSorted()).toEqual(["cap bad", "cap good", "perm"]);
    });

    it("keeps its own line where the replica only has a blank", () => {
        const since = op(old, { kind: "cellText", sheetId, col: 0, row: 3, text: null });
        sheet.data = [["perm"], ["cap bad"], [null], ["typed in the other app"]];
        const healed = heal(since);
        expect(column(healed)).toEqual(sheet.data.map(([text]) => text));
        expect(column(merge(healed, since).doc)).toContain("typed in the other app");
    });
});
