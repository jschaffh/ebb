/** Where a new cell lands among cells two people made at one place. */

import { describe, expect, it } from "vitest";

import { liveCells, seedDoc } from "@/lib/collab/doc";
import { merge } from "@/lib/collab/merge";
import { applyOp, type OpContext } from "@/lib/collab/ops";
import { isRank } from "@/lib/collab/rank";
import { createClock } from "@/lib/collab/stamp";
import type { CollabDoc } from "@/lib/collab/types";
import { makeFlowRound } from "@/lib/model/flow";
import { nameBetween } from "@/lib/plus/cellNames";

import { makePrng } from "../collab/random";

const ALEX = "a".repeat(64);
const SAM = "50".repeat(32);

let now = 1_000;
const as = (actor: string): OpContext => ({ actor, clock: createClock(actor, () => now++) });

/** A round with one line in it, and the ways to work on its first column. */
function column() {
    const round = makeFlowRound({});
    const { id: sheetId } = round.sheets[1];
    round.sheets[1].data = [["perm"]];
    const at = { sheetId, col: 0 };
    return {
        doc: seedDoc(round),
        cells: (doc: CollabDoc) => liveCells(doc.sheets[sheetId], 0),
        lines: (doc: CollabDoc) => liveCells(doc.sheets[sheetId], 0).map(({ text }) => text),
        type: (doc: CollabDoc, row: number, text: string, by: OpContext) =>
            applyOp(doc, { kind: "cellText", ...at, row, text }, by),
        insert: (doc: CollabDoc, row: number, text: string, by: OpContext) =>
            applyOp(
                applyOp(doc, { kind: "insertCell", ...at, row }, by),
                { kind: "cellText", ...at, row, text },
                by,
            ),
        openRow: (doc: CollabDoc, row: number, by: OpContext) =>
            applyOp(doc, { kind: "insertRow", sheetId, row }, by),
        remove: (doc: CollabDoc, row: number, by: OpContext) =>
            applyOp(doc, { kind: "removeCell", ...at, row }, by),
    };
}

/** What both hold after each typed these lines at the bottom with no connection. */
function typedApart(alex: OpContext, sam: OpContext, lines: number) {
    const c = column();
    let [a, b] = [c.doc, c.doc];
    for (let i = 1; i <= lines; i++) {
        a = c.type(a, i, `alex ${i}`, alex);
        b = c.type(b, i, `sam ${i}`, sam);
    }
    return { c, doc: merge(a, b).doc };
}

describe("a cell opened between two people's", () => {
    // Neither "alex" nor "sam" is the name of an install, so both get ebb's ranks.
    const [alex, sam, kim] = [as("alex"), as("sam"), as("kim")];

    it("is there, and what is typed in it is on nobody's line", () => {
        const { c, doc } = typedApart(alex, sam, 2);
        expect(c.cells(doc)[1].rank).toBe(c.cells(doc)[2].rank);
        expect(c.lines(doc)).toEqual(["perm", "alex 1", "sam 1", "alex 2", "sam 2"]);
        expect(c.lines(c.insert(doc, 2, "between", alex))).toEqual([
            "perm",
            "alex 1",
            "between",
            "sam 1",
            "alex 2",
            "sam 2",
        ]);
        expect(c.lines(c.openRow(doc, 4, sam))).toEqual([
            "perm",
            "alex 1",
            "sam 1",
            "alex 2",
            null,
            "sam 2",
        ]);
    });

    it("leaves room for the next one, above it and under it", () => {
        for (let seed = 1; seed <= 60; seed++) {
            const rng = makePrng(seed);
            const { c, doc } = typedApart(alex, sam, 1);
            let held = doc;
            const want = c.lines(doc);
            for (let i = 0; i < 25; i++) {
                const by = [alex, sam, kim][Math.floor(rng() * 3)];
                // Around the pair, where every one of them has the same rank.
                const row = 2 + Math.floor(rng() * (want.length - 2));
                if (want.length > 3 && rng() < 0.2) {
                    held = c.remove(held, row - 1, by);
                    want.splice(row - 1, 1);
                    continue;
                }
                held = c.insert(held, row, `${i}`, by);
                want.splice(row, 0, `${i}`);
            }
            expect(c.lines(held), `seed ${seed}`).toEqual(want);
            // A partner who hears of it all at once puts it in the same order.
            expect(c.lines(merge(doc, held).doc), `seed ${seed}`).toEqual(want);
        }
    });

    it("is one cell each when two people open one there at once", () => {
        const { c, doc } = typedApart(alex, sam, 1);
        const both = merge(c.insert(doc, 2, "kim", kim), c.insert(doc, 2, "alex", alex)).doc;
        expect(c.lines(both).sort()).toEqual(["alex", "alex 1", "kim", "perm", "sam 1"]);
        expect(c.lines(both).at(-1)).toBe("sam 1");
    });

    it("does not grow a longer name for every line typed in a row", () => {
        const { c, doc } = typedApart(alex, sam, 1);
        const install = as(ALEX);
        let held = doc;
        for (let i = 0; i < 40; i++) held = c.insert(held, 2 + i, `${i}`, install);
        expect(c.lines(held).slice(2, 42)).toEqual(Array.from({ length: 40 }, (_, i) => `${i}`));
        expect(Math.max(...c.cells(held).map(({ actor }) => actor.length))).toBeLessThan(120);
    });

    it("is not looked for next to a name that is not one", () => {
        const bad = { rank: "V", actor: undefined as unknown as string };
        for (const below of ["", "!", "undefined!"]) {
            expect(nameBetween(bad, { rank: "V", actor: below }, "kim", () => false)).toBeNull();
        }
        expect(
            nameBetween({ rank: "V0", actor: "a" }, { rank: "V0", actor: "b" }, "kim", () => false),
        ).toBeNull();
    });
});

describe("the rank an install gives a cell", () => {
    it("is not one its partner gives, so ebb can open a cell between them too", () => {
        const { c, doc } = typedApart(as(ALEX), as(SAM), 12);
        const ranks = c.cells(doc).map(({ rank }) => rank);
        expect(ranks).toHaveLength(25);
        expect(new Set(ranks).size).toBe(25);
        expect(ranks.every(isRank)).toBe(true);
        expect(ranks.slice().sort()).toEqual(ranks);
    });

    it("is under the cell that is next, however little room there is", () => {
        const c = column();
        const [alex, sam] = [as(ALEX), as(SAM)];
        for (let seed = 1; seed <= 30; seed++) {
            const rng = makePrng(seed);
            let doc = c.doc;
            const want: (string | null)[] = ["perm"];
            for (let i = 0; i < 60; i++) {
                // Mostly at one place, which is what uses the room up.
                const row = rng() < 0.8 ? Math.min(1, want.length) : want.length;
                doc = c.insert(doc, row, `${i}`, rng() < 0.5 ? alex : sam);
                want.splice(row, 0, `${i}`);
            }
            expect(c.lines(doc), `seed ${seed}`).toEqual(want);
            expect(c.cells(doc).every(({ rank }) => isRank(rank) && rank.length < 40)).toBe(true);
        }
    });

    it("is ebb's where nobody has a name, so one file typed in twice is in step", () => {
        const c = column();
        const [a, b] = [as(""), as("")].map((by) => c.type(c.doc, 1, "no link", by));
        expect(c.cells(a).map(({ rank }) => rank)).toEqual(c.cells(b).map(({ rank }) => rank));
        expect(c.cells(a)[1].rank).toHaveLength(1);
    });
});
