import { describe, expect, it } from "vitest";

import { answerColumn, gridCells, spanText } from "@/lib/grid/answerNumbers";
import { readMarks } from "@/lib/grid/cellMarks";
import { gridCol } from "@/lib/grid/colSpace";
import { matchDrop } from "@/lib/grid/matchDrop";
import type { NumberSettings } from "@/lib/grid/numberRules";
import { sheetGrid } from "@/lib/grid/sheetGrid";
import { makeFlowRound, makeFlowSheet, type CellMeta } from "@/lib/model/flow";

import { makePrng } from "../collab/random";

// An offcase page: the block answers the 2AC.
const AC2 = gridCol(1);
const BLOCK = gridCol(2);

const SETTINGS: NumberSettings = {
    argNumbering: "automatic",
    argMarker: "",
    number2acAnswers: true,
    numberBlockAnswers: true,
    label1arExtensions: false,
    labelBlockExtensions: false,
    extensionMarker: "",
};

type Cell = string | null | [text: string | null, marks: CellMeta];

/** A page a piece has just landed on, at these rows of the block's column. */
function landed(
    theirs: Cell[],
    mine: Cell[],
    rows: number[],
    { under = false, settings = SETTINGS }: { under?: boolean; settings?: NumberSettings } = {},
) {
    const round = makeFlowRound();
    const height = Math.max(theirs.length, mine.length);
    const meta: Record<string, CellMeta> = {};
    const text = (cells: Cell[], row: number, col: number) => {
        const cell = cells[row] ?? null;
        if (!Array.isArray(cell)) return cell;
        meta[`${row},${col}`] = cell[1];
        return cell[0];
    };
    const data = Array.from({ length: height }, (_, row) => [
        null,
        text(theirs, row, AC2),
        text(mine, row, BLOCK),
    ]);
    const sheet = { ...makeFlowSheet({ title: "DA", group: "neg", order: 0 }), data, meta };
    const grid = sheetGrid(sheet, 5);
    const cells = rows.map((row) => ({ row, col: BLOCK }));
    const changes = matchDrop(round, sheet, grid, cells, under, settings);
    const column = answerColumn(round, sheet, gridCells(grid, 0), SETTINGS)!;
    return {
        changes,
        /** The number each answer carries, a dot for none. */
        numbers: column.numbers
            .map((n) => (!n || n === "none" ? "." : spanText(n)))
            .slice(0, height)
            .join(" "),
        marks: (row: number, col = BLOCK) => readMarks(grid, row, col),
    };
}

/** Three cells beside the first argument, which run past it to the third. */
const LONG: Cell[] = [
    ["Link", { kind: "block", block: "b1" }],
    ["Smith", { block: "b1" }],
    ["Jones", { block: "b1" }],
];
const FOUR: Cell[] = ["No link", "Turn", "No impact", "Perm"];

describe("matchDrop", () => {
    it("links an answer to the argument it is beside where the count says another", () => {
        const page = landed(FOUR, [...LONG, "dropped"], [3]);
        const { id } = page.marks(3, AC2);
        expect(id).toBeTruthy();
        expect(page.marks(3)).toEqual({ replyTo: id });
        expect(page.numbers).toBe("1 1 1 4");
        expect(page.changes).toEqual([
            { row: 3, col: AC2, before: {}, after: { id } },
            { row: 3, col: BLOCK, before: {}, after: { replyTo: id } },
        ]);
    });

    it("changes nothing where the count already says it", () => {
        const page = landed(FOUR, ["a", null, null, "dropped"], [3]);
        expect(page.changes).toEqual([]);
        expect(page.numbers).toBe("1 . . 4");
    });

    it("leaves every other answer the number it had", () => {
        const theirs = [...FOUR, "Alt fails", "Condo"];
        const without = landed(theirs, [...LONG, null, "b", "c"], []).numbers;
        const page = landed(theirs, [...LONG, "dropped", "b", "c"], [3]);
        expect(without).toBe("1 1 1 . 3 4");
        expect(page.numbers).toBe("1 1 1 4 3 4");
    });

    it("uses the name an argument already has", () => {
        const theirs: Cell[] = [...FOUR.slice(0, 3), ["Perm", { id: "perm", starred: true }]];
        const page = landed(theirs, [...LONG, "dropped"], [3]);
        expect(page.changes).toEqual([
            { row: 3, col: BLOCK, before: {}, after: { replyTo: "perm" } },
        ]);
    });

    it("lets go of a link to the argument it was dragged from", () => {
        const theirs: Cell[] = [["No link", { id: "no-link" }], ...FOUR.slice(1)];
        const counted = landed(theirs, [null, null, ["dropped", { replyTo: "no-link" }]], [2]);
        expect(counted.marks(2)).toEqual({});
        expect(counted.numbers).toBe(". . 3 .");

        const pushed = landed(theirs, [...LONG, ["dropped", { replyTo: "no-link" }]], [3]);
        expect(pushed.marks(3).replyTo).toBe(pushed.marks(3, AC2).id);
        expect(pushed.numbers).toBe("1 1 1 4");
    });

    it("leaves a number set by hand or typed, and an overview without one", () => {
        for (const cell of [
            ["dropped", { num: "7" }],
            ["dropped", { num: "-" }],
            "2AC #2 dropped",
        ] satisfies Cell[]) {
            expect(landed(FOUR, [...LONG, cell], [3]).changes).toEqual([]);
        }
    });

    it("matches a block by its heading and leaves its cards alone", () => {
        const theirs = [...FOUR, null];
        const block: Cell[] = [
            ["Turn", { kind: "block", block: "b2" }],
            ["Lee", { card: true, block: "b2" }],
        ];
        const page = landed(theirs, [...LONG, ...block], [3, 4]);
        expect(page.numbers).toBe("1 1 1 4 4");
        expect(page.marks(3).replyTo).toBeTruthy();
        expect(page.marks(4)).toEqual({ card: true, block: "b2" });
    });

    it("matches each of several answers dropped at once", () => {
        const page = landed([...FOUR, null], [...LONG, "one", "two"], [3, 4]);
        expect(page.numbers).toBe("1 1 1 4 4");
    });

    it("gives what is put right under an answer that answer's number", () => {
        const theirs: Cell[] = [...FOUR.slice(0, 3), ["Perm", { id: "perm" }], null, null];
        const mine: Cell[] = [...LONG, ["linked", { replyTo: "perm" }], "dropped"];
        const page = landed(theirs, mine, [4], { under: true });
        expect(page.numbers.split(" ").slice(0, 5).join(" ")).toBe("1 1 1 4 4");

        // The answer above runs past its argument, so the row says another.
        const long = landed([...FOUR, "Alt"], [...LONG, "dropped"], [3], { under: true });
        expect(long.numbers).toBe("1 1 1 1 .");
    });

    it("does nothing above their first argument, or where no numbers are drawn", () => {
        expect(landed([null, "No link"], ["dropped"], [0]).changes).toEqual([]);
        const typed = { ...SETTINGS, argNumbering: "typed" as const };
        expect(landed(FOUR, [...LONG, "dropped"], [3], { settings: typed }).changes).toEqual([]);
    });

    it("matches on any page, and moves no other answer's number", () => {
        const rng = makePrng(41);
        const pick = <T>(from: readonly T[]) => from[Math.floor(rng() * from.length)];
        let linked = 0;
        for (let run = 0; run < 400; run++) {
            const height = 5 + Math.floor(rng() * 10);
            const theirs = Array.from({ length: height }, (_, r) => (rng() < 0.7 ? `t${r}` : null));
            const mine = Array.from({ length: height }, (_, r): Cell => {
                if (rng() < 0.3) return null;
                const marks = pick<CellMeta>([{}, {}, { num: "=" }, { num: "=" }, { group: true }]);
                return [`m${r}`, marks];
            });
            const row = Math.floor(rng() * height);
            mine[row] = "dropped";
            // Dropped beside an argument, it is not in the middle of an answer.
            const next = mine.findIndex((cell, r) => r > row && cell);
            if (next > 0) mine[next] = `m${next}`;
            const beside = theirs.slice(0, row + 1).filter(Boolean).length;

            const numbers = (cells: Cell[], rows: number[]) =>
                landed(theirs, cells, rows).numbers.split(" ");
            const matched = numbers(mine, [row]);
            if (beside > 0) expect(matched[row], `run ${run}`).toBe(`${beside}`);
            if (landed(theirs, mine, [row]).changes.length === 0) {
                expect(matched).toEqual(numbers(mine, []));
                continue;
            }
            // Every other answer has the number it had before the drop.
            linked += 1;
            const before = numbers(mine.with(row, null), []);
            expect(matched.with(row, "."), `run ${run}`).toEqual(before);
        }
        expect(linked).toBeGreaterThan(50);
    });
});
