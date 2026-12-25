import { beforeEach, describe, expect, it } from "vitest";

import { liveCells, seedDoc } from "@/lib/collab/doc";
import { merge } from "@/lib/collab/merge";
import { applyOp, type OpContext } from "@/lib/collab/ops";
import { createClock } from "@/lib/collab/stamp";
import type { CollabDoc } from "@/lib/collab/types";
import { makeFlowRound, type CellMeta } from "@/lib/model/flow";
import { isOneLine, keptApart } from "@/lib/plus/sameCell";

const [ALEX, SAM] = ["a", "b"].map((letter) => letter.repeat(64));

let sheetId: string;
let shared: CollabDoc;
let alex: OpContext;
let sam: OpContext;

beforeEach(() => {
    const round = makeFlowRound({});
    const sheet = round.sheets.find(({ kind }) => kind !== "cx")!;
    sheetId = sheet.id;
    sheet.data = [["cap bad"], [null], ["perm"]];
    shared = seedDoc(round);
    let now = 1_000;
    alex = { actor: ALEX, clock: createClock(ALEX, () => now++) };
    sam = { actor: SAM, clock: createClock(SAM, () => now++) };
});

const write = (doc: CollabDoc, by: OpContext, text: string | null, row = 1) =>
    applyOp(doc, { kind: "cellText", sheetId, col: 0, row, text }, by);
const lines = (doc: CollabDoc) => liveCells(doc.sheets[sheetId], 0).map(({ text }) => text);
const say = (by: OpContext) => ({ ms: 9_000, counter: 0, actor: by.actor });

/** What both hold once `mine` has been sent all of `theirs`. */
function together(mine: CollabDoc, theirs: CollabDoc, by = alex) {
    const kept = keptApart(theirs, mine, say(by));
    const both = merge(mine, theirs).doc;
    return kept ? merge(both, kept).doc : both;
}

describe("one blank cell and two lines", () => {
    it("keeps the earlier one under the later, whichever side finds out", () => {
        const [ours, theirs] = [write(shared, alex, "no link"), write(shared, sam, "turn it")];
        const all = ["cap bad", "turn it", "no link", "perm"];
        expect(lines(together(ours, theirs))).toEqual(all);
        expect(lines(together(theirs, ours, sam))).toEqual(all);
    });

    it("makes one cell of it where both sides find out", () => {
        const [ours, theirs] = [write(shared, alex, "no link"), write(shared, sam, "turn it")];
        const [a, b] = [together(ours, theirs), together(theirs, ours, sam)];
        expect(lines(merge(a, b).doc)).toEqual(["cap bad", "turn it", "no link", "perm"]);
        expect(keptApart(a, b, say(sam))).toBeNull();
    });

    it("takes the marks along and not the name another cell answers to", () => {
        const meta: CellMeta = { highlight: true, id: "arg-1" };
        const op = { kind: "cellMeta", sheetId, col: 0, row: 1, meta } as const;
        const ours = applyOp(write(shared, alex, "no link"), op, alex);
        const cells = liveCells(together(ours, write(shared, sam, "turn it")).sheets[sheetId], 0);
        expect(cells[2].meta).toEqual({ highlight: true });
    });
});

describe("a line that is only reworded", () => {
    it("is one line, when whoever did it had seen the other's words", () => {
        const seen = write(shared, alex, "no link");
        const theirs = write(seen, sam, "impact turn instead");
        const ours = write(seen, alex, "later line", 2);
        // What Alex typed last is not what Sam has seen of Alex.
        expect(lines(together(ours, write(theirs, alex, "later line", 2)))).toEqual([
            "cap bad",
            "impact turn instead",
            "later line",
        ]);
    });

    it("is one line, when one has most of the other's words", () => {
        const theirs = write(shared, sam, "no link to the disad");
        expect(keptApart(theirs, write(shared, alex, "no link"), say(alex))).toBeNull();
    });

    it("is gone when it was emptied, and does not come back", () => {
        const ours = write(shared, alex, "no link");
        expect(keptApart(write(ours, sam, null), ours, say(alex))).toBeNull();
    });

    it("is left alone where the text was read from the file", () => {
        const theirs = write(shared, sam, "a new tag altogether", 0);
        expect(keptApart(theirs, shared, say(alex))).toBeNull();
    });

    it.each([
        ["no link", "No link - extend", true],
        ["perm do both", "perm do the cp", false],
        ["impact is linear and slow", "impact is linear and fast", true],
        ["no link", "no impact", false],
    ])("tells %s from %s", (a, b, is) => {
        expect(isOneLine(a, b)).toBe(is);
        expect(isOneLine(b, a)).toBe(is);
    });
});
