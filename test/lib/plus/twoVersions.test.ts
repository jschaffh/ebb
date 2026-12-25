import { describe, expect, it } from "vitest";

import { deltaSince, emptyVector } from "@/lib/collab/delta";
import { liveCells, seedDoc } from "@/lib/collab/doc";
import { merge } from "@/lib/collab/merge";
import { applyOp } from "@/lib/collab/ops";
import { createClock } from "@/lib/collab/stamp";
import type { CollabDoc } from "@/lib/collab/types";
import { makeFlowRound } from "@/lib/model/flow";
import { compareVersions, isWhole } from "@/lib/plus/twoVersions";

const round = makeFlowRound({});
const sheetId = round.sheets.find(({ kind }) => kind !== "cx")!.id;

/** One file, as it reads with these lines in the first column. */
function file(...lines: (string | null)[]): CollabDoc {
    const sheets = round.sheets.map((sheet) =>
        sheet.id === sheetId ? { ...sheet, data: lines.map((line) => [line]) } : sheet,
    );
    return seedDoc({ ...round, sheets });
}
const lines = (doc: CollabDoc) => liveCells(doc.sheets[sheetId], 0).map(({ text }) => text);

describe("two versions of one file", () => {
    it("are one where only one of them was flowed on", () => {
        const [short, long] = [file("one", null, "three"), file("one", "two", "three", null, "x")];
        for (const [mine, theirs] of [
            [short, long],
            [long, short],
        ]) {
            const { isApart, fills } = compareVersions(mine, theirs);
            expect(isApart).toBe(false);
            for (const side of [mine, theirs]) {
                expect(lines(merge(side, fills!).doc)).toEqual(["one", "two", "three", null, "x"]);
            }
        }
    });

    it("are one where each has flowed on in another place", () => {
        const [mine, theirs] = [file("one", "two", null), file("one", null, "three")];
        const { fills } = compareVersions(mine, theirs);
        for (const side of [mine, theirs]) {
            expect(lines(merge(side, fills!).doc)).toEqual(["one", "two", "three"]);
        }
    });

    it.each([
        ["a line that is different", file("one", "2")],
        ["a row that was put in", file("one", "between", "two")],
        ["a line that was moved", file("one", null, "two")],
    ])("are two with %s", (_, theirs) => {
        expect(compareVersions(file("one", "two"), theirs)).toEqual({ isApart: true, fills: null });
        expect(compareVersions(theirs, file("one", "two")).isApart).toBe(true);
    });

    it("are nothing to settle once they are the same, or somebody has typed since", () => {
        const mine = file("one", "two");
        expect(compareVersions(mine, file("one", "two"))).toEqual({ isApart: false, fills: null });
        const op = { kind: "cellText", sheetId, col: 0, row: 1, text: "2, reworded" } as const;
        const typed = applyOp(mine, op, { actor: "sam", clock: createClock("sam") });
        expect(compareVersions(typed, mine)).toEqual({ isApart: false, fills: null });
    });
});

it("knows all of a copy from what is new in it", () => {
    const doc = file("one");
    const op = { kind: "cellText", sheetId, col: 0, row: 0, text: "1" } as const;
    const typed = applyOp(doc, op, { actor: "sam", clock: createClock("sam") });
    expect(isWhole(deltaSince(typed, {}))).toBe(true);
    expect(isWhole(deltaSince(typed, emptyVector()))).toBe(false);
});
